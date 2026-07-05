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
// 縦線・上枠・底線は emitPiece 側が所有するので、ここでは内部の点線区切り・
// マーカーテキスト/実線下線・印字文字のみを出す。kanji は内部区切りを描かない。
function emitRun(run: Run, b: Block, X: number, y: number, s: Scale, out: SheetLayout, isFirst = false): void {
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
    if (!isFirst) {
      out.segments.push({ kind: "h", x: X + s.line, y, len: s.cell, style: "solid" });
    }
    // マーカー帯の下は実線(始/終 の境界を明示)。marker は必ず後続 run を持つため常に下線を出す。
    out.segments.push({ kind: "h", x: X + s.line, y: y + s.label, len: s.cell, style: "solid" });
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

// piece 1個を X(右辺), y に配置。戻り値は外形高さ。
function emitPiece(p: Piece, X: number, y: number, s: Scale, out: SheetLayout): number {
  const b = p.q.block!;
  const labels = [...p.pre, p.q.label];
  const runs = cellRuns(b);
  const innerH = labels.length * s.label + runs.reduce((a, r) => a + runH(r, s), 0);
  const outerH = innerH + 2 * s.line;

  // 縦線2本(角を含む全高を所有)
  out.segments.push({ kind: "v", x: X, y, len: outerH, style: "solid" });
  out.segments.push({ kind: "v", x: X + s.line + s.cell, y, len: outerH, style: "solid" });
  // 上枠
  out.segments.push({ kind: "h", x: X + s.line, y, len: s.cell, style: "solid" });

  // ラベル帯
  let cy = y + s.line;
  labels.forEach((text, i) => {
    out.texts.push({
      x: X + s.line, y: cy, w: s.cell, h: s.label, content: text,
      vertical: false, kind: "label", low: b.low, blockId: p.q.id,
    });
    if (b.kanten === "knowledge" && i === labels.length - 1) {
      out.shades.push({ x: X + s.line, y: cy, w: s.cell, h: s.label });
    }
    cy += s.label;
    // ラベル下線
    out.segments.push({ kind: "h", x: X + s.line, y: cy, len: s.cell, style: "solid" });
  });

  // セル run(点線区切り・マーカー・印字)
  runs.forEach((run, i) => {
    emitRun(run, b, X, cy, s, out, i === 0);
    cy += runH(run, s);
  });

  // 底線
  out.segments.push({ kind: "h", x: X + s.line, y: y + s.line + innerH, len: s.cell, style: "solid" });

  // HitRegion
  out.regions.push({ blockId: p.q.id, rects: [{ x: X, y, w: colW(s), h: outerH }] });
  return outerH;
}

// span unit(カラムまたぎ)。editor-mock.jsx:236-268 の式を線分化する。
function emitSpan(u: Extract<Unit, { kind: "span" }>, X: number, y: number, s: Scale, out: SheetLayout): void {
  const { leaf, chunks } = u;
  const b = leaf.q.block!;
  const w = spanW(s, chunks.length);
  const bandText = [...leaf.pre, leaf.q.label].join(" ");
  const step = s.line + s.cell;

  // ラベル帯(横結合): 上枠+帯下線+左右縦線は帯部分だけを独立に所有
  out.segments.push({ kind: "v", x: X, y, len: 2 * s.line + s.label, style: "solid" });
  out.segments.push({ kind: "v", x: X + w - s.line, y, len: 2 * s.line + s.label, style: "solid" });
  out.segments.push({ kind: "h", x: X + s.line, y, len: w - 2 * s.line, style: "solid" });
  out.texts.push({
    x: X + s.line, y: y + s.line, w: w - 2 * s.line, h: s.label, content: bandText,
    vertical: false, kind: "label", low: b.low, blockId: leaf.q.id,
  });
  const bandBottom = y + s.line + s.label;
  out.segments.push({ kind: "h", x: X + s.line, y: bandBottom, len: w - 2 * s.line, style: "solid" });

  // 本体: 縦線 k=0..n を x = X + k*(line+cell)、高さ=隣接チャンクの高い方
  const bodyY = y + 2 * s.line + s.label; // 帯の下から
  const hOf = (k: number) =>
    k === 0 ? chunks[0] : k === chunks.length ? chunks[k - 1] : Math.max(chunks[k - 1], chunks[k]);
  for (let k = 0; k <= chunks.length; k++) {
    out.segments.push({
      kind: "v", x: X + k * step, y: bodyY,
      len: hOf(k) * s.cell + 2 * s.line, style: "solid",
    });
  }
  // 各列: 上枠・底線・セル run
  const rects: Rect[] = [{ x: X, y, w, h: 2 * s.line + s.label }];
  chunks.forEach((nCells, ci) => {
    const colX = X + ci * step; // この列の右辺
    // 上枠(帯とは別に本体側の上枠)
    out.segments.push({ kind: "h", x: colX + s.line, y: bodyY, len: s.cell, style: "solid" });
    // セル run(点線区切り・印字)。最終列だけ suffix を含める。
    const chunkRun: Run = {
      kind: "cells",
      chars: chunkChars(b, chunks, ci, nCells),
    };
    emitRun(chunkRun, b, colX, bodyY + s.line, s, out);
    // 底線: 各列が自分の高さで打ち切る
    out.segments.push({
      kind: "h", x: colX + s.line, y: bodyY + s.line + nCells * s.cell, len: s.cell, style: "solid",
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
    out.segments.push({ kind: "v", x: X, y, len: h, style: "solid" });
    out.segments.push({ kind: "v", x: X + w - s.line, y, len: h, style: "solid" });
    out.segments.push({ kind: "h", x: X + s.line, y, len: w - 2 * s.line, style: "solid" });
    out.segments.push({ kind: "h", x: X + s.line, y: y + h - s.line, len: w - 2 * s.line, style: "solid" });
  }
  out.texts.push({
    x: X + (framed ? s.line : 0), y: y + (framed ? s.line : 0),
    w: framed ? w - 2 * s.line : w, h: framed ? h - 2 * s.line : h,
    content, vertical: true, kind,
  });
}

// section の全 units 幅ぶんの大問ヘッダ(枠付き横書きラベル)。X は帯の右辺。
function emitSectionHead(X: number, y: number, w: number, label: string, s: Scale, out: SheetLayout): number {
  const h = 2 * s.line + s.label;
  out.segments.push({ kind: "v", x: X, y, len: h, style: "solid" });
  out.segments.push({ kind: "v", x: X + w - s.line, y, len: h, style: "solid" });
  out.segments.push({ kind: "h", x: X + s.line, y, len: w - 2 * s.line, style: "solid" });
  out.segments.push({ kind: "h", x: X + s.line, y: y + h - s.line, len: w - 2 * s.line, style: "solid" });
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
// 所有者ルール(下部枠切れ対策 = マスが疎になり従来の「row1底線を共有」方式が破綻するため):
//   各マスは自分の4辺を所有する。ただし同一 unit が両 row にマスを持つとき、
//   境界線(row0 の下辺 = row1 の上辺)は row0 のマスが所有し1本だけ描く。
//   横方向は unit 間に unitGap があり隣接マスは別 unit なので水平共有は発生しない
//   (各マスの左右 v 線は自分のもの)。全座標は整数。
function emitRubric(projs: UnitProj[], rubricY: number, s: Scale, out: SheetLayout): void {
  const rh = s.rubricH;
  for (const p of projs) {
    const hasK = p.kanten.has("knowledge");
    const hasT = p.kanten.has("thinking");
    const bodyX = p.x + s.line;
    const bodyW = p.w - 2 * s.line;
    const vRight = p.x;            // マス右辺(unit の右辺)
    const vLeft = p.x + p.w - s.line; // マス左辺
    const emitCell = (row: 0 | 1, shade: boolean) => {
      const top = rubricY + row * rh;
      const bottom = top + rh;
      // 上辺: row1 で同 unit が row0 も持つ場合は境界線を row0 が所有済みなので描かない
      if (!(row === 1 && hasK)) {
        out.segments.push({ kind: "h", x: bodyX, y: top, len: bodyW, style: "solid" });
      }
      // 下辺(常に自分で所有)
      out.segments.push({ kind: "h", x: bodyX, y: bottom, len: bodyW, style: "solid" });
      // 左右の縦線(この row の範囲だけ)
      out.segments.push({ kind: "v", x: vRight, y: top, len: rh, style: "solid" });
      out.segments.push({ kind: "v", x: vLeft, y: top, len: rh, style: "solid" });
      if (shade) out.shades.push({ x: bodyX, y: top, w: bodyW, h: rh });
    };
    if (hasK) emitCell(0, true);
    if (hasT) emitCell(1, false);
  }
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
    out.segments.push({ kind: "v", x: totX, y: totY, len: totH, style: "solid" });
    out.segments.push({ kind: "v", x: totX + totW - s.line, y: totY, len: totH, style: "solid" });
    out.segments.push({ kind: "h", x: totX + s.line, y: totY, len: totW - 2 * s.line, style: "solid" });
    out.segments.push({ kind: "h", x: totX + s.line, y: totY + totH - s.line, len: totW - 2 * s.line, style: "solid" });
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
  const y0 = sectionHeadH;
  let x = scale.titleW + scale.nameW; // 右端からの内側オフセット

  // 観点表射影(section ごとに units の {x,w,n,kanten} を溜める)。
  const projections: UnitProj[][] = [];

  let totalColumns = 0;
  doc.sections.forEach((sec, si) => {
    if (si > 0) x += scale.sectionGap;
    const units = packSection(sec.questions, H);
    const secStartX = x; // この section の右辺(ヘッダ幅計算用)
    const secProjs: UnitProj[] = [];
    units.forEach((u, ui) => {
      if (ui > 0) x += scale.unitGap;
      const w = unitW(u, scale);
      if (u.kind === "col") {
        let cy = y0;
        u.pieces.forEach((p, pi) => {
          if (pi > 0) cy += scale.pieceGap;
          const h = emitPiece(p, x, cy, scale, out);
          cy += h;
        });
      } else {
        emitSpan(u, x, y0, scale, out);
      }
      secProjs.push({ x, w, kanten: unitKanten(u) });
      x += w;
      totalColumns += u.kind === "col" ? 1 : u.chunks.length;
    });
    // 大問ヘッダ(section の全 units 幅ぶん)。x は最後の unit の左辺 = 帯の左辺。
    const secW = x > secStartX ? x - secStartX : scale.cell + 2 * scale.line;
    emitSectionHead(secStartX, 0, secW, sec.label, scale, out);
    projections.push(secProjs);
  });

  // 解答列域の縦の高さ(ヘッダ帯下端〜列域下端)。タイトルはこの高さを1行で占める。
  const contentH = sectionHeadH + scale.pieceGap + H * scale.cell + 2 * scale.line;

  // 観点表(config.showRubricBoxes 時)。y は全 section 共通。
  if (config.showRubricBoxes) {
    const rubricY = contentH + scale.pieceGap;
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
