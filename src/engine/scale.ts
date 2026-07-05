import type { LayoutConfig } from "../model/types";
import { PAPERS } from "../model/types";

// 紙面のmm定数。お手本(eval/case01/teacher-made.pdf)採寸タスクでここだけを更新する
export const DIMS = {
  marginMm: 8,        // 上下左右余白
  headerBandMm: 10,   // 上部ヘッダ帯(大問ラベル行)
  rubricGapMm: 5,     // 解答列と観点欄の間
  rubricRowFactor: 0.7, // 観点マス高さ = cell * factor
};

export interface Scale {
  cell: number; line: number; label: number;
  sectionGap: number;
  rubricH: number; titleW: number; nameW: number;
}

// F6(枠融合)で piece 間・unit 間の隙間を撤廃したため pieceGap/unitGap は廃止。
// sectionHead 帯と解答列域の間、および観点表との間の「呼吸」だけは残す。
// 大問(section)は依然独立させるので sectionGap は維持する。
const make = (u: number, cellSizeMm: number, line: number): Scale => {
  const cell = Math.round(cellSizeMm * u);
  return {
    cell, line,
    label: Math.round(cell * 0.6),
    sectionGap: Math.round(u * 7),
    rubricH: Math.round(cell * DIMS.rubricRowFactor),
    titleW: Math.round(cell * 1.2),
    nameW: Math.round(cell * 1.6),
  };
};

export const screenScale = (cellSizeMm: number): Scale => make(2, cellSizeMm, 2);   // 1unit=1px, 10mm→20px
export const printScale = (cellSizeMm: number): Scale => make(20, cellSizeMm, 8);   // 1unit=0.05mm, 罫線0.4mm

export function deriveH(config: LayoutConfig): number {
  const paper = PAPERS[config.paperSize];
  const rubricMm = config.showRubricBoxes
    ? config.cellSizeMm * DIMS.rubricRowFactor * 2 + DIMS.rubricGapMm
    : 0;
  const avail = paper.h - DIMS.marginMm * 2 - DIMS.headerBandMm - rubricMm;
  return Math.max(4, Math.floor(avail / config.cellSizeMm));
}
