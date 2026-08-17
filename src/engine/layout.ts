import type { EditorDoc, LayoutConfig, Block, Kanten } from "../model/types";
import { PAPERS } from "../model/types";
import { packSection } from "./pack";
import type { Unit, Piece } from "./pack";
import type { Scale } from "./scale";
import { deriveH, DIMS } from "./scale";

export interface Seg { kind: "h" | "v"; x: number; y: number; len: number; style: "solid" | "dashed"; }
export interface TextItem {
  x: number; y: number; w: number; h: number;
  content: string; vertical: boolean;
  kind: "label" | "marker" | "printed" | "sectionHead" | "title" | "nameBox" | "rubricLabel" | "total";
  low?: boolean; blockId?: string;
}
export interface Rect { x: number; y: number; w: number; h: number; }
export interface HitRegion { blockId: string; rects: Rect[]; }
export interface SheetLayout {
  segments: Seg[]; texts: TextItem[]; shades: Rect[]; regions: HitRegion[];
  meta: { H: number; totalColumns: number; sheetW: number; sheetH: number;
          overflow: { exceeded: boolean; byUnits: number } };
}

const colW = (s: Scale) => 2 * s.line + s.cell;
const spanW = (s: Scale, n: number) => colW(s) + (n - 1) * (s.line + s.cell);
const unitW = (u: Unit, s: Scale) => (u.kind === "col" ? colW(s) : spanW(s, u.chunks.length));

// ---- F7 Step3: 内側矩形の単一ソース(interior 系ヘルパ) ----
// 「線の内縁から線の内縁まで」の内寸を1か所で導出する。網掛け(ラベル網掛け・観点マス
// 網掛け)・セル/テキスト矩形の水平内寸はすべてここから取る。融合で共有 v 線になった
// 箇所でも網掛けが線に密着する(白帯根絶=欠陥④)。X=外形右辺(右 v 線の右外縁)、
// outerW=両 v 線込みの外形幅。左右の v 線(各 line)を内側へ控除した内寸を返す。
// 網掛けは上下 h 線の下へ潜り込む(縦は控除しない)ため、水平内寸のみを提供する。
const innerX = (X: number, s: Scale) => X + s.line;
const innerW = (outerW: number, s: Scale) => outerW - 2 * s.line;

// ---- F7: ジャンクション解決パス(線分正規化層) ----
// emitter が「近傍を知って端点を手調整」していた責務を吸収する純関数。
// 原則6の再定義: 所有者1つ=「正規化後の出力に同一線分は1本」。emitter の重複・端点
// 誤差はこの層が畳む(design-decisions §3)。決定的・整数座標維持・O(n log n)。
//
// 座標系: x は右端からの距離(左向きに増加)。h は [x, x+len](x=右端, x+len=左端)を
// 占める。v は cross座標 x・y区間 [y, y+len]。v の外縁は 右外縁=v.x、左外縁=v.x+line。
//
// 手順:
//   1. 同方向マージ: solid の同 kind・同クロス座標で区間が重複/隣接する線分を union で1本化。
//   2. h端点スナップ: 各 solid h の右端(x)/左端(x+len)近傍(±line)に、その h の y を跨ぐ
//      solid v があれば、端点を v の外縁へスナップ(右端→v.x、左端→v.x+line)。
//   3. dashed はどちらの対象でもない(そのまま通す)。v は emit されたまま(全高所有維持)。
export function normalizeSegments(segments: Seg[], line: number): Seg[] {
  const solids = segments.filter((s) => s.style === "solid");
  const dashed = segments.filter((s) => s.style !== "solid");
  const solidV = solids.filter((s) => s.kind === "v");
  const solidH = solids.filter((s) => s.kind === "h");

  // --- 手順2: h端点スナップ(マージ前に行う。同じ v 外縁に揃えることで手順1の
  //     union が効くようにする)。solid v のみをスナップ先に使う。 ---
  const snappedH = solidH.map((h) => {
    let rightEnd = h.x;          // 右端(小さい x)
    let leftEnd = h.x + h.len;   // 左端(大きい x)
    // このhの y を跨ぐ solid v(y区間が h.y を内包)。端一致(v.y+v.len === h.y 等)も
    // crosser 扱いにするのは角(h と v が端で突き合う箇所)を閉じるための意図的仕様。
    // 将来「同一 x で縦に分離した枠が並ぶ」レイアウトが来た場合は過剰スナップに注意。
    const crossers = solidV.filter((v) => v.y <= h.y && v.y + v.len >= h.y);
    // 右端近傍(±line)の v の右外縁 = v.x にスナップ。
    let bestR: number | null = null;
    for (const v of crossers) {
      if (Math.abs(v.x - rightEnd) <= line) {
        if (bestR === null || Math.abs(v.x - rightEnd) < Math.abs(bestR - rightEnd)) bestR = v.x;
      }
    }
    if (bestR !== null) rightEnd = bestR;
    // 左端近傍(±line)の v の左外縁 = v.x+line にスナップ。
    let bestL: number | null = null;
    for (const v of crossers) {
      const outer = v.x + line;
      if (Math.abs(outer - leftEnd) <= line) {
        if (bestL === null || Math.abs(outer - leftEnd) < Math.abs(bestL - leftEnd)) bestL = outer;
      }
    }
    if (bestL !== null) leftEnd = bestL;
    return { ...h, x: rightEnd, len: leftEnd - rightEnd };
  }).filter((h) => h.len > 0);

  // --- 手順1: 同方向マージ(union)。
  //     h は cross=y・区間=[x, x+len](x軸)。v は cross=x・区間=[y, y+len](y軸)。
  //     どちらも「グループキー」「区間始点(along)」を抽出して同じロジックで畳む。 ---
  const merge = (
    segs: Seg[],
    keyOf: (s: Seg) => number,      // グループキー(交差座標)
    alongOf: (s: Seg) => number,    // 区間始点(伸びる方向の座標)
    rebuild: (base: Seg, start: number, len: number) => Seg,
  ): Seg[] => {
    const byKey = new Map<number, Seg[]>();
    for (const s of segs) {
      const k = keyOf(s);
      let arr = byKey.get(k);
      if (!arr) { arr = []; byKey.set(k, arr); }
      arr.push(s);
    }
    const out: Seg[] = [];
    for (const group of byKey.values()) {
      const ivals = group
        .map((s) => ({ start: alongOf(s), end: alongOf(s) + s.len, s }))
        .sort((a, b) => a.start - b.start);
      let cur = { start: ivals[0].start, end: ivals[0].end, s: ivals[0].s };
      for (let i = 1; i < ivals.length; i++) {
        const nx = ivals[i];
        if (nx.start <= cur.end) {
          cur.end = Math.max(cur.end, nx.end);
        } else {
          out.push(rebuild(cur.s, cur.start, cur.end - cur.start));
          cur = { start: nx.start, end: nx.end, s: nx.s };
        }
      }
      out.push(rebuild(cur.s, cur.start, cur.end - cur.start));
    }
    return out;
  };
  const mergedH = merge(
    snappedH, (s) => s.y, (s) => s.x,
    (base, start, len) => ({ ...base, x: start, len }),
  );
  const mergedV = merge(
    solidV, (s) => s.x, (s) => s.y,
    (base, start, len) => ({ ...base, y: start, len }),
  );

  return [...mergedH, ...mergedV, ...dashed];
}

// ---- 解答欄の run 分解(layout_engine_v2.py answer_columns と同仕様) ----
type Run =
  | { kind: "cells"; chars: (string | null)[] }
  | { kind: "marker"; text: "始" | "終" };

function cellRuns(b: Block): Run[] {
  if (b.type === "endpoints") {
    const ns = b.nStart ?? 3;
    const ne = b.nEnd ?? 3;
    return [
      { kind: "marker", text: "始" },
      { kind: "cells", chars: Array(ns).fill(null) },
      { kind: "marker", text: "終" },
      { kind: "cells", chars: Array(ne).fill(null) },
    ];
  }
  if (b.type === "box") {
    // 自由枠: 内部区切りなしの1run。上端に prefix・下端に suffix を固定印字する
    // (F14-4)。生徒記入部分は n(既定8)マス。印字は emitRun が isFree で区切り線を
    // 引かないまま printed テキストとして出す。
    const chars: (string | null)[] = [
      ...[...b.prefix],
      ...Array(b.n || 8).fill(null),
      ...[...b.suffix],
    ];
    return [{ kind: "cells", chars }];
  }
  if (b.type === "choice") {
    return [{ kind: "cells", chars: Array(b.count).fill(null) }];
  }
  // その他(cells): prefix文字 + 空n個 + suffix文字
  const chars: (string | null)[] = [
    ...[...b.prefix],
    ...Array(b.n || 0).fill(null),
    ...[...b.suffix],
  ];
  return [{ kind: "cells", chars }];
}

// run の高さ(マス単位): marker は label帯1つ分、cells は文字数分
function runH(run: Run, s: Scale): number {
  return run.kind === "marker" ? s.label : run.chars.length * s.cell;
}

// 1本の縦列(右辺 X)に run を上から y に配置する。
// 縦線・上枠・底線は emitCol/emitSpan 側が所有するので、ここでは内部の点線区切り・
// マーカーテキスト/実線下線・印字文字のみを出す。box は内部区切りを描かない。
// hLen: マーカー実線h線の角重ね長。呼び出し元(emitCol)の実線h線と揃える
// (section 最左 unit では左角も覆うため +line される)。
function emitRun(
  run: Run, b: Block, X: number, y: number, s: Scale, out: SheetLayout,
  isFirst = false, hLen = s.cell + s.line,
): void {
  const xInner = innerX(X, s); // テキスト矩形の水平内寸(左右 v 線の内縁)
  if (run.kind === "marker") {
    out.texts.push({
      x: xInner, y, w: s.cell, h: s.label, content: run.text,
      vertical: false, kind: "marker",
    });
    // マーカー帯の上線(要件§5.3: 始・終マーカーの境界線は上線をマーカー側が所有)。
    // 終 は始セル群に続くので上線を自分で出す。始 は piece 先頭で、上枠が上線を
    // 受けるため重複させない(isFirst のとき描かない)。cell run は run 端で線を
    // 描かないので、マーカー上線の所有者はマーカー1つに保たれる。
    // 実線の横線は角重ね(Item A)。marker は col 内でのみ出る。
    if (!isFirst) {
      out.segments.push({ kind: "h", x: X, y, len: hLen, style: "solid" });
    }
    // マーカー帯の下は実線(始/終 の境界を明示)。marker は必ず後続 run を持つため常に下線を出す。
    out.segments.push({ kind: "h", x: X, y: y + s.label, len: hLen, style: "solid" });
    return;
  }
  const n = run.chars.length;
  const isFree = b.type === "box";
  let cy = y;
  for (let i = 0; i < n; i++) {
    const ch = run.chars[i];
    if (ch != null) {
      out.texts.push({
        x: xInner, y: cy, w: s.cell, h: s.cell, content: ch,
        vertical: false, kind: "printed",
      });
    }
    cy += s.cell;
    // セル区切り(点線)。最後のセルの下は描かない(底線が受ける)。box は区切りなし。
    // dashed は正規化対象外なので縦線間精度(innerX〜innerX+cell)を維持する。
    if (!isFree && i < n - 1) {
      out.segments.push({ kind: "h", x: xInner, y: cy, len: s.cell, style: "dashed" });
    }
  }
}

// piece の内部高(ラベル帯 + セル run。枠線 2*line は含まない)。
function pieceInnerH(p: Piece, s: Scale): number {
  const labels = [...p.pre, p.q.label];
  const runs = cellRuns(p.q.block!);
  return labels.length * s.label + runs.reduce((a, r) => a + runH(r, s), 0);
}

// col unit 1個を X(外形右辺), y0(外形上端)に配置。戻り値は融合後の外形高さ。
// F6 Item B: 列内 piece を隙間なく融合する。上枠・縦線2本は col 全体で1組だけ所有し、
// piece 境界は「上の piece の底線」1本を共有する(下の piece は上線を出さない)。
// F7: 実線 h 線は「だいたいの端点」= 右辺 X から縦線間ぶん(len=cell+line)で出すだけ。
// 右端は右縦線 X に、左端は左縦線の外縁に、正規化層が端点をスナップして角を閉じる
// (F6 の最左 +line 延長・過伸長=欠陥②は正規化のクリップ/延長で吸収)。
// Item C 対応: 左縦線(継ぎ目)は leftNeighborH まで、右縦線は最右 unit のときだけ出す。
function emitCol(
  u: Extract<Unit, { kind: "col" }>, X: number, y0: number, s: Scale, out: SheetLayout,
  leftNeighborH: number, isRightmost: boolean,
): number {
  const HW = s.cell + s.line;
  const innerHs = u.pieces.map((p) => pieceInnerH(p, s));
  // 融合外形高: 上枠 line + 各 piece(innerH + 下線 line)。
  const fusedH = s.line + innerHs.reduce((a, ih) => a + ih + s.line, 0);

  // 上枠(角重ね)
  out.segments.push({ kind: "h", x: X, y: y0, len: HW, style: "solid" });
  // 左縦線(継ぎ目 or 左端境界): 高い方の隣接高さまで伸ばす(Item C 所有者=右 unit)。
  out.segments.push({ kind: "v", x: X + s.line + s.cell, y: y0, len: Math.max(fusedH, leftNeighborH), style: "solid" });
  // 右縦線: 最右 unit のみ自分で出す(それ以外は右隣 unit の左縦線が兼ねる)。
  if (isRightmost) {
    out.segments.push({ kind: "v", x: X, y: y0, len: fusedH, style: "solid" });
  }

  emitPieces(u.pieces, X, y0 + s.line, s, out);

  return fusedH;
}

// 1本の列(右辺 X・幅 colW)に piece を上から隙間なく縦積みする。
// cyTop0 = 先頭 piece の内容開始 y(上の境界線の直下)。上枠・縦線は呼び出し元が
// 所有し、ここではラベル帯・セル run・piece 境界の底線・HitRegion だけを出す。
// col unit の本体と、span 最終列の tail(またぎの下に続く piece)で共用する。
function emitPieces(
  pieces: Piece[], X: number, cyTop0: number, s: Scale, out: SheetLayout,
): void {
  const W = colW(s);
  const HW = s.cell + s.line;
  let cyTop = cyTop0;
  pieces.forEach((p) => {
    const b = p.q.block!;
    const labels = [...p.pre, p.q.label];
    const runs = cellRuns(b);
    const innerH = pieceInnerH(p, s);

    // ラベル帯。テキスト矩形・網掛けは innerX/innerW(左右 v 線の内縁)から導出する。
    let cy = cyTop;
    labels.forEach((text, i) => {
      out.texts.push({
        x: innerX(X, s), y: cy, w: innerW(W, s), h: s.label, content: text,
        vertical: false, kind: "label", low: b.low, blockId: p.q.id,
      });
      if (b.kanten === "knowledge" && i === labels.length - 1) {
        out.shades.push({ x: innerX(X, s), y: cy, w: innerW(W, s), h: s.label });
      }
      cy += s.label;
      // ラベル下線(実線・角重ね)
      out.segments.push({ kind: "h", x: X, y: cy, len: HW, style: "solid" });
    });

    // セル run(点線区切り・マーカー・印字)。マーカー実線h線は枠のh線と同じ長さ。
    runs.forEach((run, i) => {
      emitRun(run, b, X, cy, s, out, i === 0, HW);
      cy += runH(run, s);
    });

    // 底線(= 下の piece との共有境界、または列の底)。角重ね。
    const bottomY = cyTop + innerH;
    out.segments.push({ kind: "h", x: X, y: bottomY, len: HW, style: "solid" });

    // HitRegion(各 piece の y レンジ。上境界線から次境界線の手前まで=隣接可)。
    out.regions.push({ blockId: p.q.id, rects: [{ x: X, y: cyTop - s.line, w: W, h: innerH + s.line }] });
    cyTop = bottomY + s.line; // 次 piece は共有境界線の直下から
  });
}

// span の本体列 ci の高さ(帯底線=本体上枠の外縁から列の底線の外縁まで)。
// = 上枠line + chunk*cell + 底枠line。最終列は tail(またぎの下に続く piece)を含む。
function spanColH(u: Extract<Unit, { kind: "span" }>, s: Scale, ci: number): number {
  const tail = ci === u.chunks.length - 1
    ? u.tail.reduce((a, p) => a + pieceInnerH(p, s) + s.line, 0)
    : 0;
  return 2 * s.line + u.chunks[ci] * s.cell + tail;
}

// またぎのラベル帯に描く行(col と同じく祖先ラベルから1行ずつ縦積み)。
const spanBand = (u: Extract<Unit, { kind: "span" }>) => [...u.leaf.pre, u.leaf.q.label];
// ラベル帯の高さ(上枠の外縁から帯底線の外縁の手前まで)= 上枠line + 行数 * label。
const spanBandH = (u: Extract<Unit, { kind: "span" }>, s: Scale) =>
  s.line + spanBand(u).length * s.label;

// span の外形高(帯 + 端列の本体)。edge=0 は右端列(k=0)、edge=1 は左端列(最終列)。
// F7 Step1: 帯底線と本体 top 枠を1本に融合したため、帯高(2line+label)と本体高
// (c*cell + 2line)が境界 line を共有し、外形高は従来より line ぶん低い。
// = 上枠line + label + 共有境界line + c*cell + 底枠line = 3line + label + c*cell。
function spanEdgeH(u: Extract<Unit, { kind: "span" }>, s: Scale, edge: 0 | 1): number {
  return spanBandH(u, s) + spanColH(u, s, edge === 0 ? 0 : u.chunks.length - 1);
}

// span unit(カラムまたぎ)。editor-mock.jsx:236-268 の式を線分化する。
// F6 Item A: 実線の横線は列幅 W(colW)全幅で角重ね。Item C: 外側縦線(右端 k=0・左端 k=n)は
// 帯〜端列本体を貫く全高1本に融合し、右縦線は最右 unit のみ、左縦線は leftNeighborH まで伸ばす。
function emitSpan(
  u: Extract<Unit, { kind: "span" }>, X: number, y: number, s: Scale, out: SheetLayout,
  leftNeighborH: number, isRightmost: boolean,
): void {
  const { leaf, chunks } = u;
  const b = leaf.q.block!;
  const w = spanW(s, chunks.length);
  const step = s.line + s.cell;
  const HW = s.cell + s.line; // Item A: 本体列の横線長(角重ね・平行重ねなし)

  // ラベル帯(横結合): 上枠+各行の下線(全幅・角重ね)。左右の帯縦線は本体外側縦線に融合する。
  // 祖先ラベルは col と同じく1行ずつ縦積み(帯幅は狭いので1行にマージしない)。
  out.segments.push({ kind: "h", x: X, y, len: w, style: "solid" });
  let bandBottom = y + s.line;
  spanBand(u).forEach((text) => {
    out.texts.push({
      x: innerX(X, s), y: bandBottom, w: innerW(w, s), h: s.label, content: text,
      vertical: false, kind: "label", low: b.low, blockId: leaf.q.id,
    });
    bandBottom += s.label;
    out.segments.push({ kind: "h", x: X, y: bandBottom, len: w, style: "solid" });
  });

  // 本体縦線 k=0..n。外側(k=0 右端 / k=n 左端)は帯を貫く全高に融合、内側は本体のみ。
  // F7 Step1: またぎ帯の底線と本体 top 線を1本に融合する。bodyY を帯底線に一致させ、
  // 本体の top 枠を境界線と共有する(帯↔本体の平行二重線=欠陥③の解消)。本体内容の
  // 開始は bodyY+line = y+2line+label で従来と同じ。境界 h 線は正規化層で1本に畳まれる。
  const bodyY = bandBottom; // = y + spanBandH(帯底線と共有)
  // 内側縦線の高さ: 両隣の本体列の高い方(最終列は tail ぶん伸びる)。
  const innerVH = (k: number) => Math.max(spanColH(u, s, k - 1), spanColH(u, s, k));
  for (let k = 0; k <= chunks.length; k++) {
    const vx = X + k * step;
    if (k === 0) {
      // 右端外側縦線: 最右 unit のときだけ(それ以外は右隣 unit の左縦線が兼ねる)。
      if (isRightmost) {
        out.segments.push({ kind: "v", x: vx, y, len: spanEdgeH(u, s, 0), style: "solid" });
      }
    } else if (k === chunks.length) {
      // 左端外側縦線(継ぎ目 or 左端境界): 帯を貫き、leftNeighborH まで伸ばす。
      out.segments.push({ kind: "v", x: vx, y, len: Math.max(spanEdgeH(u, s, 1), leftNeighborH), style: "solid" });
    } else {
      // 内側縦線: 本体のみ(帯下から)。
      out.segments.push({ kind: "v", x: vx, y: bodyY, len: innerVH(k), style: "solid" });
    }
  }
  // 各列: 上枠・底線・セル run
  const rects: Rect[] = [{ x: X, y, w, h: spanBandH(u, s) + s.line }];
  chunks.forEach((nCells, ci) => {
    const colX = X + ci * step; // この列の右辺
    // F7: 実線 h 線は縦線間ぶん(len=cell+line)で出すだけ。左端の外側左縦線への
    // スナップ(最左延長)・過伸長クリップ(欠陥②)は正規化層が吸収する。
    const hw = HW;
    // 上枠(帯とは別に本体側の上枠。角重ね)
    out.segments.push({ kind: "h", x: colX, y: bodyY, len: hw, style: "solid" });
    // セル run(点線区切り・印字)。最終列だけ suffix を含める。
    const chunkRun: Run = {
      kind: "cells",
      chars: chunkChars(b, chunks, ci, nCells),
    };
    emitRun(chunkRun, b, colX, bodyY + s.line, s, out);
    // 底線: 各列が自分の高さで打ち切る(角重ね)
    const bodyBottom = bodyY + s.line + nCells * s.cell;
    out.segments.push({ kind: "h", x: colX, y: bodyBottom, len: hw, style: "solid" });
    rects.push({ x: colX, y: bodyY, w: colW(s), h: nCells * s.cell + 2 * s.line });
    // tail: 最終列(左端)の底線の下に後続 piece を続けて積む。境界線は本体の底線を共有。
    if (ci === chunks.length - 1 && u.tail.length) {
      emitPieces(u.tail, colX, bodyBottom + s.line, s, out);
    }
  });
  out.regions.push({ blockId: leaf.q.id, rects });
}

// span の各チャンクのセル内容(印字文字を最終列 suffix / 先頭列 prefix に割り当てる)
function chunkChars(b: Block, chunks: number[], ci: number, nCells: number): (string | null)[] {
  // またぎになる型は主に composition / cells。
  // prefix は全体先頭に、suffix は全体末尾に付く。チャンク境界で通し番号を割る。
  if (b.type === "choice" || b.type === "endpoints") {
    return Array(nCells).fill(null);
  }
  // box は生徒記入部分の既定が8。cells 系は b.n(既定0)。prefix は全体先頭、
  // suffix は全体末尾に付き、チャンク境界で通し番号を割る(F14-4: box もまたぎ時に
  // prefix=先頭列先頭・suffix=最終列末尾)。
  const body = b.type === "box" ? (b.n || 8) : (b.n || 0);
  const full: (string | null)[] = [
    ...[...b.prefix],
    ...Array(body).fill(null),
    ...[...b.suffix],
  ];
  const start = chunks.slice(0, ci).reduce((a, c) => a + c, 0);
  return full.slice(start, start + nCells);
}

// 観点表用に記録する各 unit の射影(解答列レイアウト結果を観点マスへ投影する)。
// kanten は単一代表ではなく、その列に含まれる観点の集合(混在列は両方入る)。
interface UnitProj { x: number; w: number; kanten: Set<Kanten>; }

// unit に含まれる観点の集合。col は全 piece のブロックの和、span は leaf + tail のブロック。
function unitKanten(u: Unit): Set<Kanten> {
  const set = new Set<Kanten>();
  if (u.kind === "col") {
    for (const p of u.pieces) if (p.q.block) set.add(p.q.block.kanten);
  } else {
    if (u.leaf.q.block) set.add(u.leaf.q.block.kanten);
    for (const p of u.tail) if (p.q.block) set.add(p.q.block.kanten);
  }
  if (set.size === 0) set.add("knowledge");
  return set;
}

// 枠付き縦書きテキストボックス(タイトル・氏名欄で共用)。X は右辺、幅 w、高さ h。
// 縦線2本が角含む全高を所有、上枠・底線は縦線間のみ。
function emitVBox(
  X: number, y: number, w: number, h: number, content: string,
  kind: "title" | "nameBox", s: Scale, out: SheetLayout, framed: boolean,
): void {
  if (framed) {
    // 独立ボックス(氏名欄)。上下枠は全幅で両角を直交重ねする(Item A)。
    out.segments.push({ kind: "v", x: X, y, len: h, style: "solid" });
    out.segments.push({ kind: "v", x: X + w - s.line, y, len: h, style: "solid" });
    out.segments.push({ kind: "h", x: X, y, len: w, style: "solid" });
    out.segments.push({ kind: "h", x: X, y: y + h - s.line, len: w, style: "solid" });
  }
  out.texts.push({
    x: framed ? innerX(X, s) : X, y: y + (framed ? s.line : 0),
    w: framed ? innerW(w, s) : w, h: framed ? h - 2 * s.line : h,
    content, vertical: true, kind,
  });
}

// section の全 units 幅ぶんの大問ヘッダ(枠付き横書きラベル)。X は帯の右辺。
// section は独立(sectionGap 維持)なので横隣接なし。上下枠は全幅で両角を直交重ねする(Item A)。
function emitSectionHead(X: number, y: number, w: number, label: string, s: Scale, out: SheetLayout): number {
  const h = 2 * s.line + s.label;
  out.segments.push({ kind: "v", x: X, y, len: h, style: "solid" });
  out.segments.push({ kind: "v", x: X + w - s.line, y, len: h, style: "solid" });
  out.segments.push({ kind: "h", x: X, y, len: w, style: "solid" });
  out.segments.push({ kind: "h", x: X, y: y + h - s.line, len: w, style: "solid" });
  out.texts.push({
    x: innerX(X, s), y: y + s.line, w: innerW(w, s), h: s.label,
    content: label, vertical: false, kind: "sectionHead",
  });
  return h;
}

// 観点表: 各 unit の射影から、その列に含まれる観点だけマスを描く(疎マス)。
// y は全 section 共通(rubricY)。row0=知技(網掛け), row1=思表(網掛けなし)。
//   - 知識を含む列 → row0 に閉じた網掛けマス
//   - 思考を含む列 → row1 に閉じた非網掛けマス
//   - 混在列 → 両 row にマス(中央境界線は1本だけ)
// 所有者ルール:
//   縦の境界(row0 下辺 = row1 上辺)は row0 のマスが所有し1本だけ描く(混在列)。
//   Item D(横の融合): unit 間 gap=0 で隣接マスは境界 v を共有する。共有 v の所有者は
//   右側マス。各マスは自分の左 v(継ぎ目 or 左端)を出し、右 v は「右隣 unit が同 row の
//   マスを持たない」ときだけ出す(持つ場合は右隣がその v を左 v として所有済み)。
//   F7: 横線は「だいたいの端点」= 右辺 X から全幅(len=p.w)で出すだけ。右端は右 v に、
//   左端は左 v の左外縁に正規化層がスナップし、左下角の白抜け(欠陥①)も閉じる。
//   全座標は整数。
function emitRubric(projs: UnitProj[], rubricY: number, s: Scale, out: SheetLayout): void {
  const rh = s.rubricH;
  const covers = (i: number, k: Kanten) => i >= 0 && i < projs.length && projs[i].kanten.has(k);
  projs.forEach((p, j) => {
    const hasK = p.kanten.has("knowledge");
    const hasT = p.kanten.has("thinking");
    const hLen = p.w;                  // 全幅(右 v 外縁〜左 v 左外縁)。端点は正規化で揃う
    const vRight = p.x;                // マス右辺(unit の右辺)
    const vLeft = p.x + p.w - s.line;  // マス左辺(継ぎ目)
    const emitCell = (row: 0 | 1, kanten: Kanten, shade: boolean) => {
      const top = rubricY + row * rh;
      const bottom = top + rh;
      // 上辺: row1 で同 unit が row0 も持つ場合は境界線を row0 が所有済みなので描かない。
      if (!(row === 1 && hasK)) {
        out.segments.push({ kind: "h", x: vRight, y: top, len: hLen, style: "solid" });
      }
      // 下辺(常に自分で所有・角重ね)
      out.segments.push({ kind: "h", x: vRight, y: bottom, len: hLen, style: "solid" });
      // 右 v(この row): 右隣 unit が同 row のマスを持つなら、そのマスが左 v として
      // 共有 seam を所有するので描かない(Item D 所有者=右側マス)。
      if (!covers(j - 1, kanten)) {
        out.segments.push({ kind: "v", x: vRight, y: top, len: rh, style: "solid" });
      }
      // 左 v(継ぎ目 or 左端): 常に自分で所有。
      out.segments.push({ kind: "v", x: vLeft, y: top, len: rh, style: "solid" });
      // 網掛けは innerX/innerW(左右 v 線の内縁)から導出。融合で共有 v になっても線に
      // 密着する(白帯根絶=欠陥④)。縦は cell 全高 rh(上下 h 線の下へ潜り込むのは可)。
      if (shade) out.shades.push({ x: innerX(p.x, s), y: top, w: innerW(p.w, s), h: rh });
    };
    if (hasK) emitCell(0, "knowledge", true);
    if (hasT) emitCell(1, "thinking", false);
  });
}

// 右端の什器: タイトル(縦書き)・氏名欄(枠付き縦書き)・計ボックス・観点ラベル。
// rubricY は観点表の上端 y(showRubricBoxes 時のみ >0)。ボックス類はここに揃える。
function emitFurnitureRight(
  title: string, gradeLabel: string, config: LayoutConfig, rubricY: number, contentH: number, s: Scale, out: SheetLayout,
): void {
  // タイトル: 最右の titleW 幅、枠なしの縦書きテキスト(mock:431)。
  const titleX = 0;
  const nameX = s.titleW;
  // タイトルは解答列域と同じ縦の高さ(ヘッダ帯下端〜列域下端)を1行で占める。
  // s.cell*6 では実タイトル(十数文字)が縦書きで2列目に折り返してクリップしていた。
  emitVBox(titleX, 0, s.titleW, contentH, title, "title", s, out, false);

  // 氏名欄: 枠付き縦書き。各記入スペースは文字数換算の固定幅(1文字分 = cell):
  //   三年 → [組:1文字] → 組 → [号:2文字] → 号 → 氏名 → [氏名:8文字(固定)]
  // 号を2文字ぶん取るのは「三十三」等2桁を書く生徒がいるため。氏名はフルネームが
  // 収まるよう8文字で固定。高さは各パーツの合計から自然に決まる(72%等の目標値は使わない)。
  const c = s.cell;
  const TOP_PAD = 0.2;
  const LABEL_2CHAR = 2.0; // ラベル高さはフォント実寸(w*0.38+字間0.4em)から: 2文字=2.0c/1文字=1.0c
  const LABEL_1CHAR = 1.0; // (不足すると縦書きが2列に折り返す)
  const GAP_KUMI = 1.0;    // 組: 記入1文字分
  const GAP_GOU = 2.0;     // 号: 記入2文字分
  const GAP_BEFORE_NAME = 0.5;
  const NAME_ENTRY = 8.0;  // 氏名: 記入8文字分(固定)
  // 学年ラベルの高さは文字数×1.0c(縦書きは1文字=1.0c)。空文字はラベルなし=高さ0。
  const GRADE_LABEL = gradeLabel.length * LABEL_1CHAR;
  const yThreeYear = TOP_PAD;
  const yKumi = yThreeYear + GRADE_LABEL + GAP_KUMI;
  const yGou = yKumi + LABEL_1CHAR + GAP_GOU;
  const yName = yGou + LABEL_1CHAR + GAP_BEFORE_NAME;
  const yNameEntryEnd = yName + LABEL_2CHAR + NAME_ENTRY;
  const totTop = rubricY - Math.round(c * 1.8) + s.line;
  const nameH = config.showRubricBoxes
    ? Math.min(Math.round(yNameEntryEnd * c), totTop + s.line)
    : Math.round(yNameEntryEnd * c);
  out.segments.push({ kind: "v", x: nameX, y: 0, len: nameH, style: "solid" });
  out.segments.push({ kind: "v", x: nameX + s.nameW - s.line, y: 0, len: nameH, style: "solid" });
  out.segments.push({ kind: "h", x: nameX, y: 0, len: s.nameW, style: "solid" });
  out.segments.push({ kind: "h", x: nameX, y: nameH - s.line, len: s.nameW, style: "solid" });
  // 上からの絶対配置(単位: cell)。[ラベル文字列, 開始y, ラベル高さ]
  const nameLabels: Array<[string, number, number]> = [
    ...(gradeLabel ? [[gradeLabel, yThreeYear, GRADE_LABEL] as [string, number, number]] : []),
    ["組", yKumi, LABEL_1CHAR],
    ["号", yGou, LABEL_1CHAR],
    ["氏名", yName, LABEL_2CHAR],
  ];
  for (const [text, at, span] of nameLabels) {
    out.texts.push({
      x: innerX(nameX, s), y: Math.round(c * at), w: innerW(s.nameW, s),
      h: Math.round(c * span), content: text, vertical: true, kind: "nameBox",
    });
  }

  // 計ボックス: 幅 cell*2.4・高さ cell*1.8(整数丸め)、枠付き。観点欄の有無に
  // かかわらず常に描く(F19)。底辺のアンカーだけ切り替える:
  //   - 観点ON: タイトル列の下端=観点表上端(rubricY)。底枠線を rubricY に一致させ、
  //     観点表の上線と y を共有する(観点表の band に余計な y 水準を持ち込まない)。
  //   - 観点OFF: 観点表が無いので、タイトル列(=解答列域)の下端 contentH に底辺を
  //     合わせる。底枠線を contentH に一致させる(お手本と同様に右下へ置く)。
  {
    const totW = Math.round(s.cell * 2.4);
    const totH = Math.round(s.cell * 1.8);
    const totX = titleX;
    // 底枠線 y = totY + totH - line を、ON は rubricY・OFF は contentH に合わせる。
    const totBottom = config.showRubricBoxes ? rubricY : contentH;
    const totY = totBottom - totH + s.line;
    // 独立ボックス。上下枠は全幅で両角を直交重ねする(Item A)。
    out.segments.push({ kind: "v", x: totX, y: totY, len: totH, style: "solid" });
    out.segments.push({ kind: "v", x: totX + totW - s.line, y: totY, len: totH, style: "solid" });
    out.segments.push({ kind: "h", x: totX, y: totY, len: totW, style: "solid" });
    out.segments.push({ kind: "h", x: totX, y: totY + totH - s.line, len: totW, style: "solid" });
    // 「計」はボックス中央だと採点者が数字を書き込めない。枠内の左上角に小さく置く
    // (レンダラは rect 中央にテキストを描くので、小 rect を左上に置けば視覚的に左上へ寄る)。
    // x は「矩形右辺のシート右端からの距離」(左向きに増加)なので、視覚的な左上に
    // 置くには右辺を箱の内寸左端(innerX + innerW)から totLabel 手前まで送る。
    const totLabel = Math.round(s.cell * 0.55);
    out.texts.push({
      x: innerX(totX, s) + innerW(totW, s) - totLabel, y: totY + s.line, w: totLabel, h: totLabel,
      content: "計", vertical: false, kind: "total",
    });
  }

  if (config.showRubricBoxes) {
    // 観点ラベル: 右端に1回だけ(氏名欄の下、観点表の各行に対応)。
    config.rubricCategories.forEach((cat, i) => {
      out.texts.push({
        x: innerX(nameX, s), y: rubricY + i * s.rubricH, w: innerW(s.nameW, s), h: s.rubricH,
        content: cat, vertical: false, kind: "rubricLabel",
      });
    });
  }
}

export function layoutSheet(doc: EditorDoc, config: LayoutConfig, scale: Scale): SheetLayout {
  const H = deriveH(config);
  const out: SheetLayout = {
    segments: [], texts: [], shades: [], regions: [],
    meta: { H, totalColumns: 0, sheetW: 0, sheetH: 0, overflow: { exceeded: false, byUnits: 0 } },
  };

  // 座標系: 原点はシート内側の右上。x は右端からの距離(左向きに増加)。
  // 右端に title/name 帯を確保し、その下(y0)から各 section を配置する。
  const sectionHeadH = 2 * scale.line + scale.label;
  // 観点表との間の呼吸(旧 pieceGap 相当)。piece 間・unit 間の隙間は F6 で 0 に融合したが、
  // 観点表との境だけは視認性のため僅かに空ける。
  const gap = Math.round(scale.cell * 0.15);
  // F7 Step1: sectionHead 帯の底線と列群の top 線を1本に融合する。帯の底線は
  // [sectionHeadH-line, sectionHeadH] にある。列群の top 枠をこの底線に一致させる
  // ため y0 = sectionHeadH - line とし、境界 h 線は正規化層で1本に畳まれる
  // (帯↔列群の平行二重線=欠陥③の解消)。列内容の開始は y0+line = sectionHeadH で
  // 従来と同じだが、列スタック全体が line ぶん上へ詰まり呼吸ギャップは消える。
  const y0 = sectionHeadH - scale.line;
  let x = scale.titleW + scale.nameW; // 右端からの内側オフセット

  // 観点表射影(section ごとに units の {x,w,n,kanten} を溜める)。
  const projections: UnitProj[][] = [];

  // unit の外形高(col=融合全高、span=右端 edge=0 / 左端 edge=1 の端列を含む高さ)。
  const colFusedH = (u: Extract<Unit, { kind: "col" }>) =>
    scale.line + u.pieces.reduce((a, p) => a + pieceInnerH(p, scale) + scale.line, 0);
  const rightEdgeH = (u: Unit) => (u.kind === "col" ? colFusedH(u) : spanEdgeH(u, scale, 0));

  let totalColumns = 0;
  doc.sections.forEach((sec, si) => {
    if (si > 0) x += scale.sectionGap;
    const units = packSection(sec.questions, H);
    const secStartX = x; // この section の右辺(ヘッダ幅計算用)
    const secProjs: UnitProj[] = [];
    // Item C: unit 間 gap=0。継ぎ目の縦線は右側 unit(先に配置)が所有し、左隣の高さまで
    // 伸ばす。次 unit の右辺は現 unit の左縦線 x に一致させる(overlap=line ぶん詰める)。
    units.forEach((u, ui) => {
      const w = unitW(u, scale);
      // 左隣 unit(= 配置順で次)の右端 edge 高さ。継ぎ目縦線をここまで伸ばす。
      const leftNeighborH = ui < units.length - 1 ? rightEdgeH(units[ui + 1]) : 0;
      const isRightmost = ui === 0;
      if (u.kind === "col") {
        emitCol(u, x, y0, scale, out, leftNeighborH, isRightmost);
      } else {
        emitSpan(u, x, y0, scale, out, leftNeighborH, isRightmost);
      }
      secProjs.push({ x, w, kanten: unitKanten(u) });
      // 次 unit の右辺 = この unit の左縦線位置(継ぎ目共有)。最後の unit は
      // 左端境界まで(外側 line ぶん)進めて section 左端を確定する。
      x += ui < units.length - 1 ? w - scale.line : w;
      totalColumns += u.kind === "col" ? 1 : u.chunks.length;
    });
    // 大問ヘッダ(section の全 units 幅ぶん)。x は最後の unit の左辺 = 帯の左辺。
    const secW = x > secStartX ? x - secStartX : scale.cell + 2 * scale.line;
    emitSectionHead(secStartX, 0, secW, sec.label, scale, out);
    projections.push(secProjs);
  });

  // 解答列域の縦の高さ(シート上端〜列域下端の実インク位置)。タイトルはこの高さを
  // 1行で占める。F7 Step1 で列スタックが line ぶん上へ詰まったため、列底の実位置は
  // y0(=sectionHeadH-line) + 上枠 line + H*cell + 底枠 line = sectionHeadH + line + H*cell。
  // 従来の spurious な gap 加算(列ジオメトリに存在しない呼吸)も除去して実位置に一致させる。
  const contentH = sectionHeadH + scale.line + H * scale.cell;

  // 紙面サイズ(mm→unit)。unit/mm 係数は scale.cell / config.cellSizeMm から導出。
  // 座標系の原点はシート内側の右上(上下左右 marginMm を控除した印刷可能域)なので、
  // sheetW/H も内側寸法にする。@page margin と二重に余白を持たせるとシート div が
  // 印刷可能域より広くなり、必ず横/縦にはみ出して2ページに割れる(Item A の根本原因)。
  // 観点表は下端アンカー(下記)で sheetH を使うため、rubric emit 前に確定する。
  const paper = PAPERS[config.paperSize];
  const perMm = scale.cell / config.cellSizeMm;
  out.meta.sheetW = Math.round((paper.w - 2 * DIMS.marginMm) * perMm);
  out.meta.sheetH = Math.round((paper.h - 2 * DIMS.marginMm) * perMm);

  // 観点表(config.showRubricBoxes 時)。y は全 section 共通。
  if (config.showRubricBoxes) {
    // F10 Item 3: 観点表を紙面下端にアンカーする。rubric は2行(各 rubricH)で、
    // 最下段のインクは row1 下辺 h 線(y=rubricY+2*rubricH、太さ line)。その下外縁を
    // シート内側下端 sheetH に一致させる → rubricY = sheetH - 2*rubricH - line。
    // deriveH のスラック(列底〜下端の余り)は列底と観点表の間の空きへ回り、
    // 観点表の下に大きな空白帯が残らない(deriveH 自体は不変)。gap 未満に潰れない
    // よう、下端アンカー値と従来の contentH+gap の大きい方を採る(短い紙で列と重ならない保険)。
    const anchoredY = out.meta.sheetH - 2 * scale.rubricH - scale.line;
    const rubricY = Math.max(contentH + gap, anchoredY);
    projections.forEach((secProjs) => emitRubric(secProjs, rubricY, scale, out));

    // 右端: title / nameBox / 計ボックス / 観点ラベル
    emitFurnitureRight(doc.title, doc.gradeLabel ?? "三年", config, rubricY, contentH, scale, out);
  } else {
    emitFurnitureRight(doc.title, doc.gradeLabel ?? "三年", config, 0, contentH, scale, out);
  }

  out.meta.totalColumns = totalColumns;

  // overflow: 使用幅 x が紙内側幅を超えたか。sheetW は既に内側寸法なので二重控除しない。
  const innerW = out.meta.sheetW;
  const usedW = Math.round(x);
  const overUnits = usedW > innerW ? Math.ceil((usedW - innerW) / (scale.cell + scale.line)) : 0;
  out.meta.overflow = { exceeded: usedW > innerW, byUnits: overUnits };

  // F7: ジャンクション解決パス。全 emitter が「だいたいの端点」で出した segments を
  // 最終段で正規化する(重複の畳み込み・h端点の v外縁スナップ)。原則6の所有者1つは
  // ここで保証される(design-decisions §3)。
  out.segments = normalizeSegments(out.segments, scale.line);

  return out;
}
