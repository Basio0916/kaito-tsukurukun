import ExcelJS from "exceljs";
import type { EditorDoc, LayoutConfig } from "../../model/types";
import { layoutSheet } from "../../engine/layout";
import type { TextItem } from "../../engine/layout";
import { xlsxScale } from "../../engine/scale";
import { DIMS } from "../../engine/scale";
import { fontSizeUnits } from "../textSize";
import { buildGrid, type BorderStyle, type CellStyle } from "./grid";

// グリッド(render/xlsx/grid.ts)を ExcelJS のワークブックに組む。
// ExcelJS のブラウザビルドは約 1MB あるので、呼び出し側は import() で遅延読込すること。

export interface XlsxOptions { showAnswers?: boolean }

const UNIT_MM = 0.05;
const PX_PER_MM = 96 / 25.4;
// 列幅の文字数単位: 既定フォント(Calibri 11)の 1 文字が 7px、セルの左右パディングが 5px。
const CHAR_PX = 7, PAD_PX = 5;
// 縦書きは Windows の Excel の「@フォント」(字を 90 度倒したフォント)+ 90 度回転で
// 本物の縦書きになる。游明朝は Windows 8.1 以降に標準。
const V_FONT = "@游明朝";
const H_FONT = "游明朝";
const INK = "FF000000";
const ANSWER_INK = "FF1F4E9C";   // 画面の模範解答と同じ色(Excel は編集対象なので区別を残す)
const SHADE = "FFE6E6E6";
// OOXML の用紙コード(A4=9 / B4=12 / A3=8)。ExcelJS の PaperSize enum は A3・B4 を
// 持たないため数値で持ち、pageSetup に渡すときだけ型を合わせる。
const PAPER_CODE = { A4: 9, B4: 12, A3: 8 } as const;
const paperSizeOf = (p: LayoutConfig["paperSize"]) => PAPER_CODE[p] as unknown as ExcelJS.PaperSize;

const borderOf = (st?: BorderStyle): Partial<ExcelJS.Border> | undefined =>
  st ? { style: st === "solid" ? "thin" : "dashed", color: { argb: INK } } : undefined;
const bordersOf = (m: CellStyle): Partial<ExcelJS.Borders> => ({
  top: borderOf(m.top), bottom: borderOf(m.bottom), left: borderOf(m.left), right: borderOf(m.right),
});
const FILL: ExcelJS.FillPattern = { type: "pattern", pattern: "solid", fgColor: { argb: SHADE } };

const isAnswer = (t: TextItem) => t.kind === "answer" || t.kind === "answerFree";

function alignmentOf(t: TextItem): Partial<ExcelJS.Alignment> {
  if (t.vertical) {
    return {
      textRotation: -90,
      horizontal: "center",
      vertical: t.kind === "printed" || t.kind === "answer" ? "middle" : "top",
      wrapText: t.kind === "answerFree" || t.kind === "nameBox",
    };
  }
  return {
    horizontal: t.kind === "points" ? "right" : t.align === "start" ? "left" : t.align === "end" ? "right" : "center",
    vertical: t.kind === "points" ? "bottom" : "middle",
    shrinkToFit: true,
  };
}

/** 解答用紙を xlsx にして、その内容(ExcelJS の Buffer。ブラウザでは ArrayBuffer)を返す。 */
export async function buildXlsx(
  doc: EditorDoc, config: LayoutConfig, opts: XlsxOptions = {},
): Promise<ExcelJS.Buffer> {
  const s = xlsxScale(config.cellSizeMm);
  const layout = layoutSheet(doc, config, s, { showAnswers: opts.showAnswers ?? false });
  const g = buildGrid(layout, s.cell);
  const nCols = g.xs.length - 1, nRows = g.ys.length - 1;
  const mm = (u: number) => u * UNIT_MM;
  const pt = (u: number) => (mm(u) * 72) / 25.4;

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("解答用紙", { views: [{ showGridLines: false }] });

  // 列幅: Excel は列幅を整数ピクセルに丸めるので、累積位置を丸めてから差分を各列に与える
  // (列ごとに丸めると誤差が蓄積して右端が 1mm 以上ずれる)。
  const cumPx = g.xs.map((x) => Math.round(mm(x - g.xs[0]) * PX_PER_MM));
  for (let i = 0; i < nCols; i++) {
    ws.getColumn(i + 1).width = Math.max(0.1, (cumPx[i + 1] - cumPx[i] - PAD_PX) / CHAR_PX);
  }
  // 行高はポイントで正確に指定できる。
  for (let j = 0; j < nRows; j++) ws.getRow(j + 1).height = pt(g.ys[j + 1] - g.ys[j]);

  // 罫線と塗りは全セルに個別に載せる。Excel は結合範囲の外周を各セル自身の罫線で描くので、
  // 結合の一辺に部分的にしか線が無い箇所(氏名欄の下を「計」ボックスの上辺が半分だけ通る等)
  // もそのまま写る。ExcelJS の mergeCells は結合範囲のスタイルを master と共有してしまう
  // ため、共有しない mergeCellsWithoutStyle を使う。
  for (let j = 0; j < nRows; j++) for (let i = 0; i < nCols; i++) {
    const cm = g.cells[j][i];
    if (!cm.top && !cm.bottom && !cm.left && !cm.right && !cm.fill) continue;
    const cell = ws.getCell(j + 1, i + 1);
    cell.border = bordersOf(cm);
    if (cm.fill) cell.fill = FILL;
  }
  // 結合セルと文字(値・フォント・寄せは master に)。
  for (const p of g.texts) {
    if (p.r2 > p.r1 || p.c2 > p.c1) {
      ws.mergeCellsWithoutStyle(
        `${ws.getColumn(p.c1 + 1).letter}${p.r1 + 1}:${ws.getColumn(p.c2 + 1).letter}${p.r2 + 1}`,
      );
    }
    const cell = ws.getCell(p.r1 + 1, p.c1 + 1);
    const t = p.item;
    cell.value = t.content;
    cell.font = {
      name: t.vertical ? V_FONT : H_FONT,
      size: Math.max(4, Math.round(pt(fontSizeUnits(t)) * 10) / 10),
      color: { argb: isAnswer(t) ? ANSWER_INK : INK },
    };
    cell.alignment = alignmentOf(t);
  }

  // 印刷設定: 紙面設定の用紙・横向き・余白 8mm・倍率 100%。開いてそのまま印刷できる。
  const marginIn = DIMS.marginMm / 25.4;
  ws.pageSetup = {
    paperSize: paperSizeOf(config.paperSize),
    orientation: "landscape",
    scale: 100,
    fitToPage: false,
    margins: { left: marginIn, right: marginIn, top: marginIn, bottom: marginIn, header: 0, footer: 0 },
    printArea: `A1:${ws.getColumn(nCols).letter}${nRows}`,
  };
  return wb.xlsx.writeBuffer();
}
