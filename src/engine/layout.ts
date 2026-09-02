import type { EditorDoc, LayoutConfig, Block, Kanten } from "../model/types";
import { PAPERS } from "../model/types";
import { pointsByKanten, sectionKantenTotals, totalPoints } from "../model/points";
import { packSection } from "./pack";
import { answerSlots, blockWidthFactor, boxItemCells, fitBoxEm, PRINTED_EM_CELLS, printedCells, printedEmCells } from "./blocks";
import { answerOf } from "../model/answers";
import type { Unit, Piece } from "./pack";
import type { Scale } from "./scale";
import { applyTextSizes, deriveH, DIMS } from "./scale";

export interface Seg { kind: "h" | "v"; x: number; y: number; len: number; style: "solid" | "dashed"; }
export interface TextItem {
  x: number; y: number; w: number; h: number;
  content: string; vertical: boolean;
  kind:
    | "label" | "marker" | "printed" | "sectionHead" | "title" | "nameBox" | "rubricLabel" | "total"
    // 配点まわり: ラベルセル右下の配点、下帯(大問ごと)の分母、計・観点別合計欄の分母、
    // 観点別合計欄の観点名。
    | "points" | "rubricDenominator" | "denominator" | "kantenTotal"
    // 模範解答: answer=空マスに 1 文字ずつ(printed と同じ置き方)、answerFree=自由枠の
    // 生徒記入部分に 1 つのテキストを縦書きで折り返して置く(em は枠に収まる大きさ)。
    | "answer" | "answerFree";
  // 矩形の中での横の寄せ方。省略時は中央(従来どおり)。枠内に添える文字は、文字数で
  // 位置が動かないよう端に寄せる(ラベル=左・分母=右)。
  align?: "start" | "end";
  // 字の高さ(engine 単位)。印字は矩形の高さではなくこれで字サイズを決める
  // (小は矩形を 0.5 マスに詰めるため、矩形基準だと字まで縮んでしまう)。
  em?: number;
  low?: boolean; blockId?: string;
}

// ラベルセルに重ねる配点の数字。ブロック自身のラベル(= 最小の区切り)にだけ出し、
// 祖先ラベル・未設定には出さない。矩形はラベルセルと同じで、描画層が右下へ小さく寄せる。
function emitPoints(b: Block, rect: Rect, s: Scale, out: SheetLayout): void {
  if (b.points == null) return;
  // 右端の罫線にくっつかないよう、わずかに内側へ寄せる。
  const pad = Math.round(s.cell * 0.1);
  out.texts.push({
    ...rect, x: rect.x + pad, w: rect.w - pad,
    content: String(b.points), vertical: false, kind: "points", align: "end",
  });
}
export interface Rect { x: number; y: number; w: number; h: number; }
export interface HitRegion { blockId: string; rects: Rect[]; }
export interface SheetLayout {
  segments: Seg[]; texts: TextItem[]; shades: Rect[]; regions: HitRegion[];
  meta: { H: number; totalColumns: number; sheetW: number; sheetH: number;
          overflow: { exceeded: boolean; byUnits: number } };
}

// unit のマス幅(横)。自由枠の幅倍率を掛ける。列内は同じ幅(pack が保証)なので
// 先頭ブロックの倍率を列全体に使う。縦方向(マス高)は常に s.cell のまま。
const unitCellW = (u: Unit, s: Scale): number => {
  const b = u.kind === "col" ? u.pieces[0].q.block! : u.leaf.q.block!;
  return Math.round(s.cell * blockWidthFactor(b));
};
const colW = (s: Scale, cw: number) => 2 * s.line + cw;
const spanW = (s: Scale, n: number, cw: number) => colW(s, cw) + (n - 1) * (s.line + cw);
const unitW = (u: Unit, s: Scale) => {
  const cw = unitCellW(u, s);
  return u.kind === "col" ? colW(s, cw) : spanW(s, u.chunks.length, cw);
};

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
// chars は固定印字の構造(prefix 文字 / 生徒記入の空マス=null / suffix 文字)で、高さと
// 区切りはこれだけで決まる。answers は chars と同じ長さで、空マスの位置にだけ模範解答の
// 文字が入る(出さないときは全 null)。模範解答は構造に触れないので紙面は変わらない。
type Run =
  | { kind: "cells"; chars: (string | null)[]; answers: (string | null)[] }
  | { kind: "marker"; text: "始" | "終" };

const nulls = (n: number): null[] => Array(n).fill(null);

// prefix / 生徒記入 / suffix の並びに沿った chars と answers の組。
function bodyRun(b: Block, body: (string | null)[]): Extract<Run, { kind: "cells" }> {
  const pre = [...b.prefix];
  const suf = [...b.suffix];
  return {
    kind: "cells",
    chars: [...pre, ...nulls(body.length), ...suf],
    answers: [...nulls(pre.length), ...body, ...nulls(suf.length)],
  };
}

function cellRuns(b: Block, showAnswers = false): Run[] {
  const slots = answerSlots(b, showAnswers);
  if (b.type === "endpoints") {
    const ns = b.nStart ?? 3;
    const ne = b.nEnd ?? 3;
    return [
      { kind: "marker", text: "始" },
      { kind: "cells", chars: nulls(ns), answers: slots.slice(0, ns) },
      { kind: "marker", text: "終" },
      { kind: "cells", chars: nulls(ne), answers: slots.slice(ns, ns + ne) },
    ];
  }
  if (b.type === "choice") {
    return [{ kind: "cells", chars: nulls(b.count), answers: slots }];
  }
  // 自由枠: 内部区切りなしの1run。上端に prefix・下端に suffix を固定印字する
  // (F14-4)。生徒記入部分は n(既定8)マス。印字は emitRun が isFree で区切り線を
  // 引かないまま printed テキストとして出す。
  // その他(cells): prefix文字 + 空n個 + suffix文字
  return [bodyRun(b, slots)];
}

// セル 1 つの高さ。自由枠の印字は printedCells(小なら 0.5 マス)、それ以外は 1 マス。
function charH(ch: string | null, b: Block, s: Scale): number {
  return ch != null && b.type === "box" ? Math.round(s.cell * printedCells(b)) : s.cell;
}

// run の高さ: marker は label帯1つ分、cells は各セルの高さの合計
function runH(run: Run, b: Block, s: Scale): number {
  return run.kind === "marker"
    ? s.label
    : run.chars.reduce((a, ch) => a + charH(ch, b, s), 0);
}

// 1本の縦列(右辺 X)に run を上から y に配置する。
// 縦線・上枠・底線は emitCol/emitSpan 側が所有するので、ここでは内部の点線区切り・
// マーカーテキスト/実線下線・印字文字のみを出す。box は内部区切りを描かない。
// hLen: マーカー実線h線の角重ね長。呼び出し元(emitCol)の実線h線と揃える
// (section 最左 unit では左角も覆うため +line される)。
// cw: この列のマス幅(自由枠の幅倍率込み)。hLen(横線長)もこれに合わせる。
// freeText: 自由枠(単一列)の模範解答。空でなければ生徒記入部分に 1 つの折り返しテキスト
// (answerFree)を置き、1 マス 1 文字の answers は使わない。
function emitRun(
  run: Run, b: Block, X: number, y: number, s: Scale, out: SheetLayout,
  cw: number, isFirst = false, freeText = "",
): void {
  const hLen = cw + s.line;
  const xInner = innerX(X, s); // テキスト矩形の水平内寸(左右 v 線の内縁)
  if (run.kind === "marker") {
    out.texts.push({
      x: xInner, y, w: cw, h: s.label, content: run.text,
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
  const em = Math.round(s.cell * printedEmCells(b));
  // 模範解答の字の高さは種類・固定印字のサイズによらず中サイズで揃える。
  const answerEm = Math.round(s.cell * PRINTED_EM_CELLS);
  if (isFree && freeText) {
    // 生徒記入部分(連続する空マス)の矩形に 1 つのテキストを置く。
    const first = run.chars.indexOf(null);
    const last = run.chars.lastIndexOf(null);
    if (first >= 0) {
      const top = y + run.chars.slice(0, first).reduce((a, ch) => a + charH(ch, b, s), 0);
      const bodyH = (last - first + 1) * s.cell;
      const pad = Math.round(s.cell * 0.1);
      const len = [...freeText].length;
      out.texts.push({
        x: xInner + pad, y: top + pad, w: cw - 2 * pad, h: bodyH - 2 * pad, content: freeText,
        vertical: true, kind: "answerFree",
        em: fitBoxEm(len, cw - 2 * pad, bodyH - 2 * pad, answerEm, Math.round(s.cell * 0.2)),
      });
    }
  }
  let cy = y;
  for (let i = 0; i < n; i++) {
    const ch = run.chars[i];
    const h = charH(ch, b, s);
    const ans = isFree && freeText ? null : run.answers[i];
    if (ch != null || ans != null) {
      // 1マス1文字でも縦書きで描く。横書きだと句読点・括弧が横書き字形
      // (、が左下、（ が横向き)になり、縦書きの解答用紙として位置がずれる。
      out.texts.push({
        x: xInner, y: cy, w: cw, h, content: ch ?? ans!,
        vertical: true, kind: ch != null ? "printed" : "answer", em: ch != null ? em : answerEm,
      });
    }
    cy += h;
    // セル区切り(点線)。最後のセルの下は描かない(底線が受ける)。box は区切りなし。
    // dashed は正規化対象外なので縦線間精度(innerX〜innerX+cell)を維持する。
    if (!isFree && i < n - 1) {
      out.segments.push({ kind: "h", x: xInner, y: cy, len: cw, style: "dashed" });
    }
  }
}

// piece の内部高(ラベル帯 + セル run。枠線 2*line は含まない)。
function pieceInnerH(p: Piece, s: Scale): number {
  const labels = [...p.pre, p.q.label];
  const runs = cellRuns(p.q.block!);
  return labels.length * s.label + runs.reduce((a, r) => a + runH(r, p.q.block!, s), 0);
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
  leftNeighborH: number, isRightmost: boolean, showPoints: boolean, showAnswers: boolean,
): number {
  const cw = unitCellW(u, s);
  const HW = cw + s.line;
  const innerHs = u.pieces.map((p) => pieceInnerH(p, s));
  // 融合外形高: 上枠 line + 各 piece(innerH + 下線 line)。
  const fusedH = s.line + innerHs.reduce((a, ih) => a + ih + s.line, 0);

  // 上枠(角重ね)
  out.segments.push({ kind: "h", x: X, y: y0, len: HW, style: "solid" });
  // 左縦線(継ぎ目 or 左端境界): 高い方の隣接高さまで伸ばす(Item C 所有者=右 unit)。
  out.segments.push({ kind: "v", x: X + s.line + cw, y: y0, len: Math.max(fusedH, leftNeighborH), style: "solid" });
  // 右縦線: 最右 unit のみ自分で出す(それ以外は右隣 unit の左縦線が兼ねる)。
  if (isRightmost) {
    out.segments.push({ kind: "v", x: X, y: y0, len: fusedH, style: "solid" });
  }

  emitPieces(u.pieces, X, y0 + s.line, s, out, cw, showPoints, showAnswers);

  return fusedH;
}

// 1本の列(右辺 X・幅 colW)に piece を上から隙間なく縦積みする。
// cyTop0 = 先頭 piece の内容開始 y(上の境界線の直下)。上枠・縦線は呼び出し元が
// 所有し、ここではラベル帯・セル run・piece 境界の底線・HitRegion だけを出す。
// col unit の本体と、span 最終列の tail(またぎの下に続く piece)で共用する。
function emitPieces(
  pieces: Piece[], X: number, cyTop0: number, s: Scale, out: SheetLayout,
  cw: number, showPoints: boolean, showAnswers: boolean,
): void {
  const W = colW(s, cw);
  const HW = cw + s.line;
  let cyTop = cyTop0;
  pieces.forEach((p) => {
    const b = p.q.block!;
    const labels = [...p.pre, p.q.label];
    const runs = cellRuns(b, showAnswers);
    const innerH = pieceInnerH(p, s);
    // 単一列の自由枠は模範解答を 1 つの折り返しテキストで置く(またぎは 1 マス 1 文字)。
    const freeText = showAnswers && b.type === "box" ? answerOf(b).text : "";

    // ラベル帯。テキスト矩形・網掛けは innerX/innerW(左右 v 線の内縁)から導出する。
    let cy = cyTop;
    labels.forEach((text, i) => {
      const rect: Rect = { x: innerX(X, s), y: cy, w: innerW(W, s), h: s.label };
      out.texts.push({
        ...rect, content: text,
        vertical: false, kind: "label", low: b.low, blockId: p.q.id,
      });
      if (i === labels.length - 1) {
        // 最深ラベル = このブロック自身のラベル。網掛けと配点はここにだけ付く。
        if (b.kanten === "knowledge") out.shades.push(rect);
        if (showPoints) emitPoints(b, rect, s, out);
      }
      cy += s.label;
      // ラベル下線(実線・角重ね)
      out.segments.push({ kind: "h", x: X, y: cy, len: HW, style: "solid" });
    });

    // セル run(点線区切り・マーカー・印字)。マーカー実線h線は枠のh線と同じ長さ。
    runs.forEach((run, i) => {
      emitRun(run, b, X, cy, s, out, cw, i === 0, freeText);
      cy += runH(run, b, s);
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
  return 2 * s.line + Math.round(u.chunks[ci] * s.cell) + tail;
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
  leftNeighborH: number, isRightmost: boolean, showPoints: boolean, showAnswers: boolean,
): void {
  const { leaf, chunks } = u;
  const b = leaf.q.block!;
  const cw = unitCellW(u, s);
  const w = spanW(s, chunks.length, cw);
  const step = s.line + cw;
  const HW = cw + s.line; // Item A: 本体列の横線長(角重ね・平行重ねなし)

  // ラベル帯(横結合): 上枠+各行の下線(全幅・角重ね)。左右の帯縦線は本体外側縦線に融合する。
  // 祖先ラベルは col と同じく1行ずつ縦積み(帯幅は狭いので1行にマージしない)。
  out.segments.push({ kind: "h", x: X, y, len: w, style: "solid" });
  let bandBottom = y + s.line;
  const band = spanBand(u);
  band.forEach((text, i) => {
    const rect: Rect = { x: innerX(X, s), y: bandBottom, w: innerW(w, s), h: s.label };
    out.texts.push({
      ...rect, content: text,
      vertical: false, kind: "label", low: b.low, blockId: leaf.q.id,
    });
    // 群ラベル(最深行)にだけ配点を出す。またぎでもラベルは 1 つなので数字も 1 つ。
    if (showPoints && i === band.length - 1) emitPoints(b, rect, s, out);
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
      answers: chunkAnswers(b, chunks, ci, nCells, showAnswers),
    };
    emitRun(chunkRun, b, colX, bodyY + s.line, s, out, cw);
    // 底線: 各列が自分の高さで打ち切る(角重ね)
    const bodyH = Math.round(nCells * s.cell);
    const bodyBottom = bodyY + s.line + bodyH;
    out.segments.push({ kind: "h", x: colX, y: bodyBottom, len: hw, style: "solid" });
    rects.push({ x: colX, y: bodyY, w: colW(s, cw), h: bodyH + 2 * s.line });
    // tail: 最終列(左端)の底線の下に後続 piece を続けて積む。境界線は本体の底線を共有。
    if (ci === chunks.length - 1 && u.tail.length) {
      emitPieces(u.tail, colX, bodyBottom + s.line, s, out, cw, showPoints, showAnswers);
    }
  });
  out.regions.push({ blockId: leaf.q.id, rects });
}

// span の各チャンクのセル内容(印字文字を最終列 suffix / 先頭列 prefix に割り当てる)
function chunkChars(b: Block, chunks: number[], ci: number, nCells: number): (string | null)[] {
  // またぎになる型は主に composition / cells。
  if (b.type === "choice" || b.type === "endpoints") {
    return Array(nCells).fill(null);
  }
  const body = b.type === "box" ? (b.n || 8) : (b.n || 0);
  return sliceChunk(b, [...[...b.prefix], ...nulls(body), ...[...b.suffix]], chunks, ci, nCells);
}

// span の各チャンクの模範解答(chunkChars と同じ切り方で、空マスの位置にだけ文字が入る)。
function chunkAnswers(
  b: Block, chunks: number[], ci: number, nCells: number, showAnswers: boolean,
): (string | null)[] {
  if (b.type === "choice" || b.type === "endpoints") {
    return Array(nCells).fill(null);
  }
  return sliceChunk(b, bodyRun(b, answerSlots(b, showAnswers)).answers, chunks, ci, nCells);
}

// prefix → 生徒記入 → suffix の並び(full)から、チャンク ci に入る要素を返す。
// prefix は全体先頭に、suffix は全体末尾に付き、チャンク境界で通し番号を割る(F14-4:
// box もまたぎ時に prefix=先頭列先頭・suffix=最終列末尾)。
function sliceChunk(
  b: Block, full: (string | null)[], chunks: number[], ci: number, nCells: number,
): (string | null)[] {
  const start = chunks.slice(0, ci).reduce((a, c) => a + c, 0);
  if (b.type === "box") {
    // 自由枠は要素の高さが 0.5/1 マスで混ざる(pack は要素境界で切っている)ので、
    // 要素を前から辿って、このチャンクの高さ範囲 [start, start+nCells) に入る要素を返す。
    const items = boxItemCells(b);
    const out: (string | null)[] = [];
    let acc = 0;
    items.forEach((h, i) => {
      if (acc >= start - 1e-9 && acc < start + nCells - 1e-9) out.push(full[i]);
      acc += h;
    });
    return out;
  }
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

// 独立ボックスの枠(氏名欄・計ボックス・観点別合計欄・大問ヘッダで共用)。X は右辺。
// 縦線2本が角含む全高を所有し、上下枠は全幅で両角を直交重ねする(Item A)。
// 縦に積んだ箱の共有境界(下の箱の上枠 = 上の箱の底線)は正規化層が1本に畳む。
function emitFrame(X: number, y: number, w: number, h: number, s: Scale, out: SheetLayout): void {
  out.segments.push({ kind: "v", x: X, y, len: h, style: "solid" });
  out.segments.push({ kind: "v", x: X + w - s.line, y, len: h, style: "solid" });
  out.segments.push({ kind: "h", x: X, y, len: w, style: "solid" });
  out.segments.push({ kind: "h", x: X, y: y + h - s.line, len: w, style: "solid" });
}

// 枠の中に添える文字。x は「矩形右辺のシート右端からの距離」(左向きに増加)なので、
// 視覚的な左端に置くには右辺を箱の内寸左端まで送る。
// w は文字が折り返さない幅を取り(レンダラは矩形に収まる字サイズを選ぶ)、h が字の大きさを
// 決める。文字数で位置が動かないよう、左上は左寄せ・右下は右寄せで描く。
// 右下は枠にくっつかないよう内側に余白(BOX_PAD)を取る。
const boxPad = (s: Scale) => Math.round(s.cell * 0.15);

function emitCornerText(
  boxX: number, boxY: number, boxW: number, boxH: number,
  content: string, kind: TextItem["kind"], corner: "topLeft" | "bottomRight",
  w: number, h: number, s: Scale, out: SheetLayout,
): void {
  const topLeft = corner === "topLeft";
  const x = topLeft
    ? innerX(boxX, s) + innerW(boxW, s) - w
    : innerX(boxX, s) + boxPad(s);
  const y = topLeft ? boxY + s.line : boxY + boxH - s.line - h;
  out.texts.push({
    x, y, w, h, content, vertical: false, kind, align: topLeft ? "start" : "end",
  });
}

// section の全 units 幅ぶんの大問ヘッダ(枠付き横書きラベル)。X は帯の右辺。
// section は独立(sectionGap 維持)なので横隣接なし。
function emitSectionHead(X: number, y: number, w: number, label: string, s: Scale, out: SheetLayout): number {
  const h = 2 * s.line + s.label;
  emitFrame(X, y, w, h, s, out);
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

// 観点表の行の並び(row0=知技・row1=思表)。rubricCategories の並びと対応する。
const KANTEN_ROWS: readonly Kanten[] = ["knowledge", "thinking"];

// 下帯の「大問ごと」モード: 大問ごとに 1 マスだけ、その大問の**一番左の列 1 列分**の
// 幅で描く(大問幅いっぱいの帯は紙面が間延びして見えたため)。その大問に存在する観点の
// 行だけ描く。マスの規則(行境界の所有者・網掛け)は列ごとモードと同じで、束ねた 1 マスを
// 渡すだけ(隣接 unit が無いので左右の v は自分で所有する)。
// 分母はその大問・その観点の配点合計。1 つも入力されていなければ空欄。
function emitRubricSection(
  projs: UnitProj[], totals: Record<Kanten, number | null> | undefined,
  rubricY: number, s: Scale, out: SheetLayout,
): void {
  if (!projs.length) return;
  // units は右から左へ並ぶので、末尾の左辺が大問の左端。そこから既定 2 列ぶん右へ
  // 戻した位置がマスの右辺(採点者が点を書く幅として 1 列では狭い)。大問が 1 列しか
  // 無ければその 1 列に収める。
  const left = Math.max(...projs.map((p) => p.x + p.w));
  const secW = left - projs[0].x;
  const w = Math.min(spanW(s, 2, s.cell), secW);
  const kanten = new Set<Kanten>();
  projs.forEach((p) => p.kanten.forEach((k) => kanten.add(k)));
  const bundled: UnitProj = { x: left - w, w, kanten };
  emitRubric([bundled], rubricY, s, out);

  // 分母(「/10」)はマスの右端寄せ(採点者は数字をその左に書く)。マスが低いので
  // 「計」まわりの分母より一回り小さくする。
  const pad = boxPad(s);
  const denH = Math.round(s.rubricH * 0.8);
  const denW = innerW(w, s) - pad;
  KANTEN_ROWS.forEach((k, row) => {
    if (!kanten.has(k)) return;
    const total = totals?.[k];
    if (total == null) return;
    out.texts.push({
      x: innerX(bundled.x, s) + pad,
      y: rubricY + row * s.rubricH + Math.round((s.rubricH - denH) / 2),
      w: denW, h: denH,
      content: `/${total}`, vertical: false, kind: "rubricDenominator", align: "end",
    });
  });
}

// 右端の什器: タイトル(縦書き)・氏名欄(枠付き縦書き)・計ボックス(+観点別合計欄)・観点ラベル。
// rubricY は観点表の上端 y(showRubricBoxes 時のみ >0)。ボックス類はここに揃える。
function emitFurnitureRight(
  doc: EditorDoc, config: LayoutConfig, rubricY: number, contentH: number, s: Scale, out: SheetLayout,
): void {
  const titleX = 0;
  const nameX = s.titleW;

  // --- 右下のボックス群(計 + 観点別合計欄)。氏名欄・タイトルの高さがこれに依存するので先に出す。
  // 計ボックス: 幅 cell*2.4・高さ cell*1.8(整数丸め)、枠付き。観点欄の有無に
  // かかわらず常に描く(F19)。底辺のアンカーだけ切り替える:
  //   - 観点ON: タイトル列の下端=観点表上端(rubricY)。底枠線を rubricY に一致させ、
  //     観点表の上線と y を共有する(観点表の band に余計な y 水準を持ち込まない)。
  //   - 観点OFF: 観点表が無いので、タイトル列(=解答列域)の下端 contentH に底辺を
  //     合わせる。底枠線を contentH に一致させる(お手本と同様に右下へ置く)。
  // 幅は基準寸の 2.4 倍。ただし帯(タイトル + 氏名欄)より広いと解答欄に食い込むので、
  // 帯の幅で頭打ちにする(文字サイズを小・小にすると帯が 2.24 倍まで縮むため)。
  const totW = Math.min(Math.round(s.furniture * 2.4), s.titleW + s.nameW);
  const totH = Math.round(s.furniture * 1.8);
  const totBottom = config.showRubricBoxes ? rubricY : contentH;
  const totY = totBottom - totH + s.line;
  emitFrame(titleX, totY, totW, totH, s, out);
  // 「計」はボックス中央だと採点者が数字を書き込めない。枠内の左上角に置く。
  const labelH = Math.round(s.furniture * 0.55);     // 「計」「知・技」の字の大きさ
  const labelW = Math.round(s.furniture * 1.7);      // 「思・判・表」5 文字が折り返さない幅
  const denH = s.rubricH;                            // 分母は下帯の分母と同じ大きさ
  const denW = Math.round(s.furniture * 1.4);        // 「/100」4 文字が折り返さない幅
  emitCornerText(titleX, totY, totW, totH, "計", "total", "topLeft", labelH, labelH, s, out);
  // 配点が 1 つでも入力されていれば、全体の合計を分母として右下に印字する。
  const total = totalPoints(doc);
  if (total > 0) {
    emitCornerText(titleX, totY, totW, totH, `/${total}`, "denominator", "bottomRight", denW, denH, s, out);
  }

  // 観点別合計欄: 「計」の上に観点ごとのボックス(高さ 1.4c)を縦に積む。高さは
  // 「観点名(0.55c)+ 分母(rubricH)+ 枠」が重ならない値。隣り合う箱の境界線は正規化層が
  // 1 本に畳む。分母は観点ごとの配点合計(その観点に配点が無ければ空欄)。
  let stackTop = totY;
  if (config.showKantenTotals) {
    const boxH = Math.round(s.furniture * 1.4);
    const byKanten = pointsByKanten(doc);
    // 下から積む(最後の観点が「計」のすぐ上)。上の箱の底線と下の箱の上枠を共有する。
    for (let i = config.rubricCategories.length - 1; i >= 0; i--) {
      const y = stackTop - boxH + s.line;
      emitFrame(titleX, y, totW, boxH, s, out);
      emitCornerText(titleX, y, totW, boxH, config.rubricCategories[i], "kantenTotal", "topLeft", labelW, labelH, s, out);
      const k = KANTEN_ROWS[i];
      if (k && byKanten[k] != null) {
        emitCornerText(titleX, y, totW, boxH, `/${byKanten[k]}`, "denominator", "bottomRight", denW, denH, s, out);
      }
      stackTop = y;
    }
  }

  // タイトル: 最右の titleW 幅、枠なしの縦書きテキスト(mock:431)。
  // 解答列域と同じ縦の高さ(ヘッダ帯下端〜列域下端)を1行で占める。観点別合計欄を
  // 出したときは、その箱群のぶんだけ縦の高さが縮む。
  const titleH = config.showKantenTotals ? Math.min(contentH, stackTop) : contentH;
  out.texts.push({
    x: titleX, y: 0, w: s.titleW, h: titleH,
    content: doc.title, vertical: true, kind: "title",
  });

  // 氏名欄: nameText を 1 本の縦書きテキストにして枠で囲う。全角スペースが記入
  // スペース(1 文字分)として空く。枠の高さは文字数(末尾のスペースを含む)から決め、
  // 項目間の区切り線は引かない(スペースが区切りの役目)。
  // 1 文字の高さ = フォント実寸(nameW × 0.38)× 行送り(字間 0.4em ぶん)。
  const nameText = doc.nameText ?? "";
  if (nameText.length) {
    const charH = Math.round(s.nameW * 0.38 * 1.4);
    // 先頭の文字が上枠に張り付かないよう、半角 1 文字ぶんの余白を空ける。
    const topPad = Math.round(charH * 0.5);
    // 長すぎる文字列は下の什器・列域下端でクリップする(文字も枠も)。
    const nameMax = Math.min(contentH, stackTop + s.line);
    const nameH = Math.min(2 * s.line + topPad + nameText.length * charH, nameMax);
    emitFrame(nameX, 0, s.nameW, nameH, s, out);
    out.texts.push({
      x: innerX(nameX, s), y: s.line + topPad, w: innerW(s.nameW, s),
      h: Math.max(0, nameH - 2 * s.line - topPad),
      content: nameText, vertical: true, kind: "nameBox",
    });
  }

  // 観点ラベル: 右端に1回だけ(氏名欄の下、観点表の各行に対応)。どちらのモードでも出す
  // (大問ごとモードでも、どの行がどの観点かはラベルが無いと分からない)。
  if (config.showRubricBoxes) {
    // 観点名の字の大きさは全行で揃える。氏名欄の幅に長い方(「思・判・表」)が入らない
    // ときは、その字の大きさで必要なぶんだけ帯を右(紙の右端側)へ広げる。観点表の高さ
    // では右端の titleW 帯は空いているので、はみ出しても他のインクと当たらない。
    const labelFont = Math.round(s.rubricH * 0.55);
    const maxLen = Math.max(1, ...config.rubricCategories.map((c) => c.length));
    const bandW = innerW(s.nameW, s);
    const w = Math.max(bandW, maxLen * labelFont);
    const x = Math.max(0, innerX(nameX, s) - (w - bandW));
    config.rubricCategories.forEach((cat, i) => {
      out.texts.push({
        x, y: rubricY + i * s.rubricH, w, h: s.rubricH,
        content: cat, vertical: false, kind: "rubricLabel",
      });
    });
  }
}

export interface LayoutOptions {
  showAnswers?: boolean; // 模範解答を空マスに印字する(紙面設定ではなく表示状態。線分・網掛けは変えない)
}

export function layoutSheet(
  doc: EditorDoc, config: LayoutConfig, rawScale: Scale, opts: LayoutOptions = {},
): SheetLayout {
  // 文字サイズ(大中小)はタイトル帯・氏名欄帯の幅の倍率として効く。実寸固定・容量可変の
  // 原則どおり、帯が広がったぶん解答域の列数が減る(マス寸は変えない)。
  const scale = applyTextSizes(rawScale, config);
  const H = deriveH(config);
  const showPoints = config.showPoints ?? false;
  const showAnswers = opts.showAnswers ?? false;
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
    const units = packSection(sec.questions, H, scale.line / scale.cell);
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
        emitCol(u, x, y0, scale, out, leftNeighborH, isRightmost, showPoints, showAnswers);
      } else {
        emitSpan(u, x, y0, scale, out, leftNeighborH, isRightmost, showPoints, showAnswers);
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
    if ((config.rubricBandMode ?? "columns") === "sections") {
      const totals = sectionKantenTotals(doc);
      projections.forEach((secProjs, si) =>
        emitRubricSection(secProjs, totals[doc.sections[si].id], rubricY, scale, out),
      );
    } else {
      projections.forEach((secProjs) => emitRubric(secProjs, rubricY, scale, out));
    }

    // 右端: title / nameBox / 計ボックス / 観点ラベル
    emitFurnitureRight(doc, config, rubricY, contentH, scale, out);
  } else {
    emitFurnitureRight(doc, config, 0, contentH, scale, out);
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
