import type { LayoutConfig, SizeStep } from "../model/types";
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

// ラベル帯(「問一」「①」など)の高さ = マスの 0.5 個ぶん。描画の実寸と、パッキングが
// 列高から引く予約量はこの 1 つの値から導く(ずれると予約と実寸が食い違う)。
export const LABEL_CELLS = 0.5;

// F6(枠融合)で piece 間・unit 間の隙間を撤廃したため pieceGap/unitGap は廃止。
// sectionHead 帯と解答列域の間、および観点表との間の「呼吸」だけは残す。
// 大問(section)は依然独立させるので sectionGap は維持する。
const make = (u: number, cellSizeMm: number, line: number): Scale => {
  const cell = Math.round(cellSizeMm * u);
  return {
    cell, line,
    label: Math.round(cell * LABEL_CELLS),
    sectionGap: Math.round(u * 7),
    rubricH: Math.round(cell * DIMS.rubricRowFactor),
    titleW: Math.round(cell * 1.2),
    nameW: Math.round(cell * 1.6),
  };
};

// F10: レイアウトは印刷・画面とも printScale(1unit=0.05mm)の単一座標系に統一。
// 画面は SheetView の SVG インク層をこの単位でラスタライズし、外形に px 幅を与える
// (SheetView の toUnit)。旧 screenScale(1unit=1px)は退役した。
export const printScale = (cellSizeMm: number): Scale => make(20, cellSizeMm, 8);   // 1unit=0.05mm, 罫線0.4mm

// CSS リファレンスピクセル(96px/inch)。zoom=1.0 で標準ディスプレイの実寸表示になる。
export const PX_PER_MM = 96 / 25.4;

// タイトル・氏名欄の文字サイズ(大中小)の倍率。描画層はフォントサイズを帯の幅
// (t.w)から決めるので、帯幅を掛けるだけで文字も一緒に大きくなる。
export const SIZE_FACTOR: Record<SizeStep, number> = { s: 0.8, m: 1.0, l: 1.25 };

/** タイトル帯・氏名欄帯の幅に文字サイズの倍率を掛けた Scale を返す。 */
export function applyTextSizes(s: Scale, config: LayoutConfig): Scale {
  const t = SIZE_FACTOR[config.titleSize ?? "m"];
  const n = SIZE_FACTOR[config.nameSize ?? "m"];
  if (t === 1 && n === 1) return s;
  return { ...s, titleW: Math.round(s.titleW * t), nameW: Math.round(s.nameW * n) };
}

export function deriveH(config: LayoutConfig): number {
  const paper = PAPERS[config.paperSize];
  const rubricMm = config.showRubricBoxes
    ? config.cellSizeMm * DIMS.rubricRowFactor * 2 + DIMS.rubricGapMm
    : 0;
  const avail = paper.h - DIMS.marginMm * 2 - DIMS.headerBandMm - rubricMm;
  return Math.max(4, Math.floor(avail / config.cellSizeMm));
}
