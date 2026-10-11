import type { LayoutConfig } from "../../model/types";
import { PAPERS } from "../../model/types";
import { DIMS } from "../../engine/scale";

// printScale の 1unit(mm)。PDF は印刷と同じ座標系で組む。
export const UNIT_MM = 0.05;
export const PT_PER_MM = 72 / 25.4;

/** PDF の矩形(pt、原点は用紙の左下、y は上向き)。 */
export interface PdfRect { x: number; y: number; w: number; h: number; }

/** 用紙の JIS 実寸(横向き)を pt で返す。 */
export function pageSizePt(paper: LayoutConfig["paperSize"]): { w: number; h: number } {
  const { w, h } = PAPERS[paper];
  return { w: w * PT_PER_MM, h: h * PT_PER_MM };
}

/**
 * シート座標(unit、原点はシート内側の左上、y は下向き)→ PDF 座標(pt)。
 * シート内側は用紙から上下左右 DIMS.marginMm を除いた領域で、印刷の
 * `.print-sheet { padding: 8mm }` と同じ置き方になる。
 */
export function makeSheetToPdf(paper: LayoutConfig["paperSize"]) {
  const paperH = PAPERS[paper].h;
  const m = DIMS.marginMm;
  return {
    x: (leftUnits: number) => (m + leftUnits * UNIT_MM) * PT_PER_MM,
    y: (downUnits: number) => (paperH - m - downUnits * UNIT_MM) * PT_PER_MM,
    len: (units: number) => units * UNIT_MM * PT_PER_MM,
  };
}

/**
 * エンジンの矩形(unit、x は右端からの距離 = 矩形の右辺がシート右端から x)→ PDF の矩形。
 * sheetW はシート内側の幅(layout.meta.sheetW)。SheetView の SVG と同じく
 * 左端 = sheetW − x − w で左基準に直してから PDF へ写す。
 */
export function engineRectToPdf(
  r: { x: number; y: number; w: number; h: number },
  sheetW: number,
  paper: LayoutConfig["paperSize"],
): PdfRect {
  const t = makeSheetToPdf(paper);
  const left = sheetW - r.x - r.w;
  return { x: t.x(left), y: t.y(r.y + r.h), w: t.len(r.w), h: t.len(r.h) };
}
