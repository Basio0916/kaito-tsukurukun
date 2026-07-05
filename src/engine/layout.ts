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
  if (b.type === "kanji") {
    // 自由記述枠: 内部区切りなしの1run
    return [{ kind: "cells", chars: Array(b.n || 4).fill(null) }];
  }
  if (b.type === "choice") {
    return [{ kind: "cells", chars: Array(b.count).fill(null) }];
  }
  // その他(extraction/description/term): prefix文字 + 空n個 + suffix文字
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
// マーカーテキスト/実線下線・印字文字のみを出す。kanji は内部区切りを描かない。
// hLen: マーカー実線h線の角重ね長。呼び出し元(emitCol)の実線h線と揃える
// (section 最左 unit では左角も覆うため +line される)。
function emitRun(
  run: Run, b: Block, X: number, y: number, s: Scale, out: SheetLayout,
  isFirst = false, hLen = s.cell + s.line,
): void {
  const xInner = X + s.line;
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
  const isFree = b.type === "kanji";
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
    // セル区切り(点線)。最後のセルの下は描かない(底線が受ける)。kanji は区切りなし。
    if (!isFree && i < n - 1) {
      out.segments.push({ kind: "h", x: X + s.line, y: cy, len: s.cell, style: "dashed" });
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
// F6 Item A: 実線の横線は角重ね(len=cell+line)で右縦線と直交重ねする(継ぎ目消し)。
// Item C 対応: 左縦線(継ぎ目)は leftNeighborH まで、右縦線は最右 unit のときだけ出す。
function emitCol(
  u: Extract<Unit, { kind: "col" }>, X: number, y0: number, s: Scale, out: SheetLayout,
  leftNeighborH: number, isRightmost: boolean, isLeftmost: boolean,
): number {
  const W = colW(s);
  // Item A の角重ね: 実線の横線は右辺 X から左隣の縦線位置まで(len=cell+line)張り、
  // 自分の右縦線と直交重ねする。左縦線は左隣 unit の横線が overlap して閉じるため
  // ここでは overlap させない(同向き平行重ね=太りを避ける。原則6の再解釈)。
  // ただし section 最左 unit は左隣が無く左角が突き合わせのまま残るため、
  // 実線h線を line ぶん左へ延長して自分の左縦線も覆う(平行重ねは発生しない)。
  const HW = s.cell + s.line + (isLeftmost ? s.line : 0);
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

  let cyTop = y0 + s.line; // 現在の piece の内容開始 y(上の境界線の直下)
  u.pieces.forEach((p, pi) => {
    const b = p.q.block!;
    const labels = [...p.pre, p.q.label];
    const runs = cellRuns(b);
    const innerH = innerHs[pi];

    // ラベル帯
    let cy = cyTop;
    labels.forEach((text, i) => {
      out.texts.push({
        x: X + s.line, y: cy, w: s.cell, h: s.label, content: text,
        vertical: false, kind: "label", low: b.low, blockId: p.q.id,
      });
      if (b.kanten === "knowledge" && i === labels.length - 1) {
        out.shades.push({ x: X + s.line, y: cy, w: s.cell, h: s.label });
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

    // 底線(= 下の piece との共有境界、または col の底)。角重ね。
    const bottomY = cyTop + innerH;
    out.segments.push({ kind: "h", x: X, y: bottomY, len: HW, style: "solid" });

    // HitRegion(各 piece の y レンジ。上境界線から次境界線の手前まで=隣接可)。
    out.regions.push({ blockId: p.q.id, rects: [{ x: X, y: cyTop - s.line, w: W, h: innerH + s.line }] });
    cyTop = bottomY + s.line; // 次 piece は共有境界線の直下から
  });

  return fusedH;
}

// span の外形高(帯 + 端列の本体)。edge=0 は右端列(k=0)、edge=1 は左端列(最終列)。
function spanEdgeH(u: Extract<Unit, { kind: "span" }>, s: Scale, edge: 0 | 1): number {
  const c = edge === 0 ? u.chunks[0] : u.chunks[u.chunks.length - 1];
  return 2 * s.line + s.label + c * s.cell + 2 * s.line;
}

// span unit(カラムまたぎ)。editor-mock.jsx:236-268 の式を線分化する。
// F6 Item A: 実線の横線は列幅 W(colW)全幅で角重ね。Item C: 外側縦線(右端 k=0・左端 k=n)は
// 帯〜端列本体を貫く全高1本に融合し、右縦線は最右 unit のみ、左縦線は leftNeighborH まで伸ばす。
function emitSpan(
  u: Extract<Unit, { kind: "span" }>, X: number, y: number, s: Scale, out: SheetLayout,
  leftNeighborH: number, isRightmost: boolean, isLeftmost: boolean,
): void {
  const { leaf, chunks } = u;
  const b = leaf.q.block!;
  const w = spanW(s, chunks.length);
  const bandText = [...leaf.pre, leaf.q.label].join(" ");
  const step = s.line + s.cell;
  const HW = s.cell + s.line; // Item A: 本体列の横線長(角重ね・平行重ねなし)

  // ラベル帯(横結合): 上枠+帯下線(全幅・角重ね)。左右の帯縦線は本体外側縦線に融合する。
  out.segments.push({ kind: "h", x: X, y, len: w, style: "solid" });
  out.texts.push({
    x: X + s.line, y: y + s.line, w: w - 2 * s.line, h: s.label, content: bandText,
    vertical: false, kind: "label", low: b.low, blockId: leaf.q.id,
  });
  const bandBottom = y + s.line + s.label;
  out.segments.push({ kind: "h", x: X, y: bandBottom, len: w, style: "solid" });

  // 本体縦線 k=0..n。外側(k=0 右端 / k=n 左端)は帯を貫く全高に融合、内側は本体のみ。
  const bodyY = y + 2 * s.line + s.label; // 帯の下から
  const hOf = (k: number) =>
    k === 0 ? chunks[0] : k === chunks.length ? chunks[k - 1] : Math.max(chunks[k - 1], chunks[k]);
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
      out.segments.push({ kind: "v", x: vx, y: bodyY, len: hOf(k) * s.cell + 2 * s.line, style: "solid" });
    }
  }
  // 各列: 上枠・底線・セル run
  const rects: Rect[] = [{ x: X, y, w, h: 2 * s.line + s.label }];
  chunks.forEach((nCells, ci) => {
    const colX = X + ci * step; // この列の右辺
    // section 最左 unit の最終列(=最左列)は左隣が無く左角が突き合わせのまま残るため、
    // 実線h線を line ぶん左へ延長して外側左縦線も覆う(emitCol の最左延長と同ルール)。
    const hw = HW + (isLeftmost && ci === chunks.length - 1 ? s.line : 0);
    // 上枠(帯とは別に本体側の上枠。角重ね)
    out.segments.push({ kind: "h", x: colX, y: bodyY, len: hw, style: "solid" });
    // セル run(点線区切り・印字)。最終列だけ suffix を含める。
    const chunkRun: Run = {
      kind: "cells",
      chars: chunkChars(b, chunks, ci, nCells),
    };
    emitRun(chunkRun, b, colX, bodyY + s.line, s, out);
    // 底線: 各列が自分の高さで打ち切る(角重ね)
    out.segments.push({
      kind: "h", x: colX, y: bodyY + s.line + nCells * s.cell, len: hw, style: "solid",
    });
    rects.push({ x: colX, y: bodyY, w: colW(s), h: nCells * s.cell + 2 * s.line });
  });
  out.regions.push({ blockId: leaf.q.id, rects });
}

// span の各チャンクのセル内容(印字文字を最終列 suffix / 先頭列 prefix に割り当てる)
function chunkChars(b: Block, chunks: number[], ci: number, nCells: number): (string | null)[] {
  // またぎになる型は主に composition / description / extraction。
  // prefix は全体先頭に、suffix は全体末尾に付く。チャンク境界で通し番号を割る。
  if (b.type === "kanji" || b.type === "choice" || b.type === "endpoints") {
    return Array(nCells).fill(null);
  }
  const full: (string | null)[] = [
    ...[...b.prefix],
    ...Array(b.n || 0).fill(null),
    ...[...b.suffix],
  ];
  const start = chunks.slice(0, ci).reduce((a, c) => a + c, 0);
  return full.slice(start, start + nCells);
}

// 観点表用に記録する各 unit の射影(解答列レイアウト結果を観点マスへ投影する)。
// kanten は単一代表ではなく、その列に含まれる観点の集合(混在列は両方入る)。
interface UnitProj { x: number; w: number; kanten: Set<Kanten>; }

// unit に含まれる観点の集合。col は全 piece のブロックの和、span は leaf のブロック。
function unitKanten(u: Unit): Set<Kanten> {
  const set = new Set<Kanten>();
  if (u.kind === "col") {
    for (const p of u.pieces) if (p.q.block) set.add(p.q.block.kanten);
  } else if (u.leaf.q.block) {
    set.add(u.leaf.q.block.kanten);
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
    x: X + (framed ? s.line : 0), y: y + (framed ? s.line : 0),
    w: framed ? w - 2 * s.line : w, h: framed ? h - 2 * s.line : h,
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
    x: X + s.line, y: y + s.line, w: w - 2 * s.line, h: s.label,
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
//   横線は角重ね(x=右辺、len=p.w-line)で右角を直交重ねし、左隣マスと隙間なく連結する。
//   全座標は整数。
function emitRubric(projs: UnitProj[], rubricY: number, s: Scale, out: SheetLayout): void {
  const rh = s.rubricH;
  const covers = (i: number, k: Kanten) => i >= 0 && i < projs.length && projs[i].kanten.has(k);
  projs.forEach((p, j) => {
    const hasK = p.kanten.has("knowledge");
    const hasT = p.kanten.has("thinking");
    const bodyX = p.x + s.line;
    const bodyW = p.w - 2 * s.line;
    const hLen = p.w - s.line;         // 角重ね横線長(右 v を含み左 v 直前まで)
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
      if (shade) out.shades.push({ x: bodyX, y: top, w: bodyW, h: rh });
    };
    if (hasK) emitCell(0, "knowledge", true);
    if (hasT) emitCell(1, "thinking", false);
  });
}

// 右端の什器: タイトル(縦書き)・氏名欄(枠付き縦書き)・計ボックス・観点ラベル。
// rubricY は観点表の上端 y(showRubricBoxes 時のみ >0)。ボックス類はここに揃える。
function emitFurnitureRight(
  title: string, config: LayoutConfig, rubricY: number, contentH: number, s: Scale, out: SheetLayout,
): void {
  // タイトル: 最右の titleW 幅、枠なしの縦書きテキスト(mock:431)。
  const titleX = 0;
  const nameX = s.titleW;
  // タイトルは解答列域と同じ縦の高さ(ヘッダ帯下端〜列域下端)を1行で占める。
  // s.cell*6 では実タイトル(十数文字)が縦書きで2列目に折り返してクリップしていた。
  emitVBox(titleX, 0, s.titleW, contentH, title, "title", s, out, false);

  // 氏名欄: 枠付き縦書き「三年 組 号 氏名」(全角空白区切り)。高さは H*cell の62%(mock:440)。
  const nameH = Math.round(deriveH(config) * s.cell * 0.62);
  const nameText = "三年　組　号　氏名";
  emitVBox(nameX, 0, s.nameW, nameH, nameText, "nameBox", s, out, true);

  if (config.showRubricBoxes) {
    // 計ボックス: タイトル列の下端(観点表上端に接する)、幅 cell*2.4・高さ cell*1.8
    // (整数丸め)、枠付き。底枠線を rubricY に一致させ、観点表の上線と y を共有する
    // (観点表の band に余計な y 水準を持ち込まない = 所有者1つの精神)。
    const totW = Math.round(s.cell * 2.4);
    const totH = Math.round(s.cell * 1.8);
    const totX = titleX;
    const totY = rubricY - totH + s.line;
    // 独立ボックス。上下枠は全幅で両角を直交重ねする(Item A)。
    out.segments.push({ kind: "v", x: totX, y: totY, len: totH, style: "solid" });
    out.segments.push({ kind: "v", x: totX + totW - s.line, y: totY, len: totH, style: "solid" });
    out.segments.push({ kind: "h", x: totX, y: totY, len: totW, style: "solid" });
    out.segments.push({ kind: "h", x: totX, y: totY + totH - s.line, len: totW, style: "solid" });
    // 「計」はボックス中央だと採点者が数字を書き込めない。枠内の左上角に小さく置く
    // (レンダラは rect 中央にテキストを描くので、小 rect を左上に置けば視覚的に左上へ寄る)。
    // x は「矩形右辺のシート右端からの距離」(左向きに増加)なので、視覚的な左上に
    // 置くには右辺を箱の左枠線の内側 totX + totW - line - totLabel まで送る。
    const totLabel = Math.round(s.cell * 0.55);
    out.texts.push({
      x: totX + totW - s.line - totLabel, y: totY + s.line, w: totLabel, h: totLabel,
      content: "計", vertical: false, kind: "total",
    });

    // 観点ラベル: 右端に1回だけ(氏名欄の下、観点表の各行に対応)。
    config.rubricCategories.forEach((cat, i) => {
      out.texts.push({
        x: nameX + s.line, y: rubricY + i * s.rubricH, w: s.nameW - 2 * s.line, h: s.rubricH,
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
  // sectionHead 帯下端〜列域・観点表の間の呼吸(旧 pieceGap 相当)。piece 間・unit 間の
  // 隙間は F6 で 0 に融合したが、帯・観点表との境だけは視認性のため僅かに空ける。
  const gap = Math.round(scale.cell * 0.15);
  const y0 = sectionHeadH;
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
      const isLeftmost = ui === units.length - 1;
      if (u.kind === "col") {
        emitCol(u, x, y0, scale, out, leftNeighborH, isRightmost, isLeftmost);
      } else {
        emitSpan(u, x, y0, scale, out, leftNeighborH, isRightmost, isLeftmost);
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

  // 解答列域の縦の高さ(ヘッダ帯下端〜列域下端)。タイトルはこの高さを1行で占める。
  const contentH = sectionHeadH + gap + H * scale.cell + 2 * scale.line;

  // 観点表(config.showRubricBoxes 時)。y は全 section 共通。
  if (config.showRubricBoxes) {
    const rubricY = contentH + gap;
    projections.forEach((secProjs) => emitRubric(secProjs, rubricY, scale, out));

    // 右端: title / nameBox / 計ボックス / 観点ラベル
    emitFurnitureRight(doc.title, config, rubricY, contentH, scale, out);
  } else {
    emitFurnitureRight(doc.title, config, 0, contentH, scale, out);
  }

  out.meta.totalColumns = totalColumns;

  // 紙面サイズ(mm→unit)。unit/mm 係数は scale.cell / config.cellSizeMm から導出。
  // 座標系の原点はシート内側の右上(上下左右 marginMm を控除した印刷可能域)なので、
  // sheetW/H も内側寸法にする。@page margin と二重に余白を持たせるとシート div が
  // 印刷可能域より広くなり、必ず横/縦にはみ出して2ページに割れる(Item A の根本原因)。
  const paper = PAPERS[config.paperSize];
  const perMm = scale.cell / config.cellSizeMm;
  out.meta.sheetW = Math.round((paper.w - 2 * DIMS.marginMm) * perMm);
  out.meta.sheetH = Math.round((paper.h - 2 * DIMS.marginMm) * perMm);

  // overflow: 使用幅 x が紙内側幅を超えたか。sheetW は既に内側寸法なので二重控除しない。
  const innerW = out.meta.sheetW;
  const usedW = Math.round(x);
  const overUnits = usedW > innerW ? Math.ceil((usedW - innerW) / (scale.cell + scale.line)) : 0;
  out.meta.overflow = { exceeded: usedW > innerW, byUnits: overUnits };

  return out;
}
