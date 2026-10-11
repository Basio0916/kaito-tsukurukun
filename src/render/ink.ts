// インク(罫線・網掛け・文字)の色と点線の刻み。画面・印刷(SheetView)と PDF 出力が
// 同じ規則で描くための正本。Excel は編集対象なので独自の色を持つ(render/xlsx)。

export const INK = "#1f1d1a";
export const SHADE = "#d0d0d0";
// 点線(セル区切り): 灰・太さ line。刻みは目視で点線に見える程度に line × 1.5。
export const DASH_INK = "#999";
export const dashLength = (line: number): number => line * 1.5;
