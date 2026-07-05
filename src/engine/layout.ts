import type { EditorDoc, LayoutConfig, Block } from "../model/types";
import { PAPERS } from "../model/types";
import { packSection } from "./pack";
import type { Unit, Piece } from "./pack";
import type { Scale } from "./scale";
import { deriveH } from "./scale";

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
function emitRun(run: Run, b: Block, X: number, y: number, s: Scale, out: SheetLayout): void {
  const xInner = X + s.line;
  if (run.kind === "marker") {
    out.texts.push({
      x: xInner, y, w: s.cell, h: s.label, content: run.text,
      vertical: false, kind: "marker",
    });
    // マーカー帯の下は実線(始/終 の境界を明示)。最終 run でない前提だが、
    // marker は必ず後続 run を持つため常に下線を出す。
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
  for (const run of runs) {
    emitRun(run, b, X, cy, s, out);
    cy += runH(run, s);
  }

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

export function layoutSheet(doc: EditorDoc, config: LayoutConfig, scale: Scale): SheetLayout {
  const H = deriveH(config);
  const out: SheetLayout = {
    segments: [], texts: [], shades: [], regions: [],
    meta: { H, totalColumns: 0, sheetW: 0, sheetH: 0, overflow: { exceeded: false, byUnits: 0 } },
  };

  // 座標系: 原点はシート内側の右上。x は右端からの距離(左向きに増加)。
  // Task 9 が担当する title/name 帯の幅は右端に確保する(ここでは描画しない)。
  const y0 = 0;
  let x = scale.titleW + scale.nameW; // 右端からの内側オフセット

  let totalColumns = 0;
  doc.sections.forEach((sec, si) => {
    if (si > 0) x += scale.sectionGap;
    const units = packSection(sec.questions, H);
    units.forEach((u, ui) => {
      if (ui > 0) x += scale.unitGap;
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
      x += unitW(u, scale);
      totalColumns += u.kind === "col" ? 1 : u.chunks.length;
    });
  });

  out.meta.totalColumns = totalColumns;

  // 紙面サイズ(mm→unit)。unit/mm 係数は scale.cell / config.cellSizeMm から導出。
  const paper = PAPERS[config.paperSize];
  const perMm = scale.cell / config.cellSizeMm;
  out.meta.sheetW = Math.round(paper.w * perMm);
  out.meta.sheetH = Math.round(paper.h * perMm);

  // overflow: 使用幅 x が紙内側幅(左右余白 8mm ずつ控除)を超えたか
  const marginPx = Math.round(8 * perMm);
  const innerW = out.meta.sheetW - 2 * marginPx;
  const usedW = Math.round(x);
  const overUnits = usedW > innerW ? Math.ceil((usedW - innerW) / (scale.cell + scale.line)) : 0;
  out.meta.overflow = { exceeded: usedW > innerW, byUnits: overUnits };

  return out;
}
