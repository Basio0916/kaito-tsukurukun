import { describe, it, expect, beforeAll } from "vitest";
import ExcelJS from "exceljs";
import { buildXlsx } from "../../src/render/xlsx/workbook";
import { importExtraction } from "../../src/model/importExtraction";
import type { EditorDoc, LayoutConfig, QNode } from "../../src/model/types";
import type { ExtractionResult } from "../../src/model/schema";
import case01 from "../../eval/case01/extraction.json";

// 書き出した xlsx を ExcelJS で読み戻し、紙面の寸法・罫線・縦書き・印刷設定が入っていることを見る。

const config: LayoutConfig = {
  paperSize: "B4", cellSizeMm: 10, showRubricBoxes: true,
  rubricCategories: ["知・技", "思・判・表"], showPoints: true,
};

function withAnswer(doc: EditorDoc, text: string): EditorDoc {
  const walk = (nodes: QNode[]): boolean => {
    for (const n of nodes) {
      if (n.block?.type === "cells") { n.block.answer = { text, start: "", end: "", marks: [] }; return true; }
      if (walk(n.children)) return true;
    }
    return false;
  };
  const copy = structuredClone(doc);
  if (!copy.sections.some((sec) => walk(sec.questions))) throw new Error("マス目ブロックが無い");
  return copy;
}

async function load(buf: ExcelJS.Buffer): Promise<ExcelJS.Worksheet> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as never);
  return wb.worksheets[0];
}

type Found = { cell: ExcelJS.Cell; value: string };
function cellsWithText(ws: ExcelJS.Worksheet): Found[] {
  const out: Found[] = [];
  ws.eachRow((row) => row.eachCell((cell) => {
    if (typeof cell.value === "string") out.push({ cell, value: cell.value });
  }));
  return out;
}

describe("buildXlsx(case01・B4・模範解答入り)", () => {
  const doc = withAnswer(importExtraction(case01 as unknown as ExtractionResult), "春はあけぼの");
  let ws: ExcelJS.Worksheet;
  beforeAll(async () => {
    ws = await load(await buildXlsx(doc, config, { showAnswers: true }));
  });

  it("行高の合計は紙面の内側の高さ(257-16=241mm)に一致し、ラベル帯の行(5mm)が最頻", () => {
    const heights: number[] = [];
    for (let r = 1; r <= ws.rowCount; r++) heights.push(ws.getRow(r).height);
    const totalMm = heights.reduce((a, b) => a + b, 0) * 25.4 / 72;
    expect(totalMm).toBeCloseTo(241, 1);
    const count = new Map<number, number>();
    for (const h of heights) count.set(Math.round(h * 10), (count.get(Math.round(h * 10)) ?? 0) + 1);
    const modePt = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0] / 10;
    expect(modePt * 25.4 / 72).toBeCloseTo(5, 1);
  });

  it("列幅の合計(px 換算)は紙面の幅(はみ出し込み)に一致する", () => {
    let px = 0;
    for (let c = 1; c <= ws.columnCount; c++) px += ws.getColumn(c).width! * 7 + 5;
    // case01 は B4(348mm)から 5mm はみ出す → 353mm。整数 px 丸めの範囲で一致。
    expect(px * 25.4 / 96).toBeCloseTo(353, 0);
  });

  it("結合セルがあり、点線(原稿用紙)と実線の罫線、網掛けの塗りが入る", () => {
    expect(ws.model.merges.length).toBeGreaterThan(30);
    let dashed = 0, thin = 0, filled = 0;
    ws.eachRow((row) => row.eachCell({ includeEmpty: true }, (cell) => {
      if (cell.border?.bottom?.style === "dashed") dashed++;
      if (cell.border?.bottom?.style === "thin" || cell.border?.right?.style === "thin") thin++;
      if (cell.fill?.type === "pattern" && cell.fill.fgColor?.argb === "FFE6E6E6") filled++;
    }));
    expect(dashed).toBeGreaterThan(0);
    expect(thin).toBeGreaterThan(100);
    expect(filled).toBeGreaterThan(0);
  });

  it("結合範囲の各セルが自分の罫線を持ち、内部に罫線は無く、タイトルは「計」の上で止まる", () => {
    const merges = ws.model.merges.map((m) => ws.getCell(m.split(":")[0]).fullAddress).length;
    expect(merges).toBeGreaterThan(0);
    for (const m of ws.model.merges) {
      const [a, b] = m.split(":");
      const r1 = ws.getCell(a).fullAddress.row, c1 = ws.getCell(a).fullAddress.col;
      const r2 = ws.getCell(b).fullAddress.row, c2 = ws.getCell(b).fullAddress.col;
      for (let r = r1; r < r2; r++) for (let c = c1; c <= c2; c++)
        expect(ws.getCell(r, c).border?.bottom?.style, `${m} 行${r}`).toBeUndefined();
      for (let c = c1; c < c2; c++) for (let r = r1; r <= r2; r++)
        expect(ws.getCell(r, c).border?.right?.style, `${m} 列${c}`).toBeUndefined();
    }
    const found = cellsWithText(ws);
    const title = found.find((f) => f.value === doc.title)!.cell;
    const total = found.find((f) => f.value === "計")!.cell;
    const titleMerge = ws.model.merges.find((m) => m.startsWith(`${title.address}:`))!;
    const titleBottom = ws.getCell(titleMerge.split(":")[1]).fullAddress.row;
    expect(titleBottom).toBeLessThan(total.fullAddress.row);
    // 「計」ボックスの上辺は、タイトルの結合の最下行のセルが自分の bottom 罫線として持つ
    expect(ws.getCell(titleBottom, title.fullAddress.col).border?.bottom?.style).toBe("thin");
  });

  it("タイトルは縦書き(@フォント + 90 度回転)、大問ラベルは横書き", () => {
    const found = cellsWithText(ws);
    const title = found.find((f) => f.value === doc.title)!.cell;
    expect(title.font.name).toBe("@游明朝");
    expect([-90, 180]).toContain(title.alignment.textRotation);
    const head = found.find((f) => f.value === "一")!.cell;
    expect(head.font.name).toBe("游明朝");
    expect(head.alignment.textRotation ?? 0).toBe(0);
  });

  it("模範解答は 1 マス 1 セルで、区別できる色で入る", () => {
    const found = cellsWithText(ws);
    for (const ch of [..."春はあけぼの"]) {
      const c = found.find((f) => f.value === ch && f.cell.font.color?.argb === "FF1F4E9C");
      expect(c, ch).toBeTruthy();
    }
  });

  it("印刷設定は B4・横・余白 8mm・倍率 100%・印刷範囲は全セル、目盛線は非表示", () => {
    expect(ws.pageSetup.paperSize).toBe(12);
    expect(ws.pageSetup.orientation).toBe("landscape");
    expect(ws.pageSetup.scale).toBe(100);
    expect(ws.pageSetup.margins?.left).toBeCloseTo(8 / 25.4, 3);
    expect(ws.pageSetup.printArea).toBe(`A1:${ws.getColumn(ws.columnCount).letter}${ws.rowCount}`);
    expect(ws.views[0]?.showGridLines).toBe(false);
  });
});

describe("buildXlsx(生徒用)", () => {
  it("模範解答は入らない", async () => {
    const doc = withAnswer(importExtraction(case01 as unknown as ExtractionResult), "春はあけぼの");
    const ws = await load(await buildXlsx(doc, config));
    expect(cellsWithText(ws).some((f) => f.value === "春")).toBe(false);
  });

  it("A4 は用紙コード 9、A3 は 8", async () => {
    const doc = importExtraction(case01 as unknown as ExtractionResult);
    const a4 = await load(await buildXlsx(doc, { ...config, paperSize: "A4" }));
    const a3 = await load(await buildXlsx(doc, { ...config, paperSize: "A3" }));
    expect(a4.pageSetup.paperSize).toBe(9);
    expect(a3.pageSetup.paperSize).toBe(8);
  });
});
