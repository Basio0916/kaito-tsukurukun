import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import type { PDFPage } from "pdf-lib";
import { buildPdf } from "../../src/render/pdf/document";
import { layoutSheet } from "../../src/engine/layout";
import { printScale } from "../../src/engine/scale";
import { importExtraction } from "../../src/model/importExtraction";
import type { EditorDoc, LayoutConfig } from "../../src/model/types";
import case01 from "../../eval/case01/extraction.json";

// 書き出した PDF を pdf-lib で読み戻し、ページ・用紙寸法・印刷倍率の設定と、
// 罫線の描き方(原則6: 実線と網掛けはそれぞれ 1 回の塗り)を見る。

let fontBytes: Uint8Array;
beforeAll(() => {
  fontBytes = new Uint8Array(fs.readFileSync("public/fonts/NotoSerifJP-Regular.subset.woff2"));
});

const config: LayoutConfig = {
  paperSize: "B4", cellSizeMm: 10, showRubricBoxes: true, rubricCategories: ["知・技", "思・判・表"],
};
const doc = (): EditorDoc => importExtraction(case01 as never);
const pt = (mm: number) => (mm * 72) / 25.4;

// ページの内容ストリームを復号して演算子の並びにする。
function contentOps(page: PDFPage): string[] {
  const c = page.node.Contents();
  const streams = c instanceof PDFArray ? c.asArray().map((r) => page.doc.context.lookup(r)) : [c];
  const text = streams
    .map((s) => new TextDecoder("latin1").decode(decodePDFRawStream(s as PDFRawStream).decode()))
    .join("\n");
  return text.split(/\s+/).filter(Boolean);
}

describe("buildPdf", () => {
  it("用紙の JIS 実寸・横向きの 1 ページで、印刷倍率は実際のサイズ", async () => {
    for (const [paper, w, h] of [["A4", 297, 210], ["B4", 364, 257], ["A3", 420, 297]] as const) {
      const { bytes } = await buildPdf(doc(), { ...config, paperSize: paper }, { showAnswers: false, fontBytes });
      const pdf = await PDFDocument.load(bytes);
      expect(pdf.getPageCount()).toBe(1);
      const size = pdf.getPage(0).getSize();
      expect(size.width).toBeCloseTo(pt(w), 3);
      expect(size.height).toBeCloseTo(pt(h), 3);
      expect(pdf.catalog.getViewerPreferences()?.getPrintScaling()).toBe("None");
    }
  });

  it("タイトルを文書情報に入れ、case01 に欠け字は無い", async () => {
    const d = doc();
    const { bytes, missing } = await buildPdf(d, config, { showAnswers: false, fontBytes });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getTitle()).toBe(d.title);
    expect(missing).toEqual([]);
  });

  it("網掛けと実線はそれぞれ全矩形を 1 つのパスにして 1 回で塗る", async () => {
    const d = doc();
    const layout = layoutSheet(d, config, printScale(config.cellSizeMm));
    const solids = layout.segments.filter((s) => s.style === "solid").length;
    const { bytes } = await buildPdf(d, config, { showAnswers: false, fontBytes });
    const ops = contentOps((await PDFDocument.load(bytes)).getPage(0));
    // 文字(字形ごとの cm)より前が罫線の描画。
    const ink = ops.slice(0, ops.indexOf("cm"));
    expect(ink.filter((o) => o === "re").length).toBe(1 + layout.shades.length + solids); // 1 = シートの切り取り
    expect(ink.filter((o) => o === "f").length).toBe(2); // 網掛け 1 回 + 実線 1 回
  });

  it("模範解答入りは生徒用より字形が多い", async () => {
    const withAnswer: EditorDoc = structuredClone(doc());
    const q = withAnswer.sections[0].questions.find((x) => x.block?.type === "cells") ??
      withAnswer.sections.flatMap((s) => s.questions).flatMap((x) => [x, ...x.children]).find((x) => x.block?.type === "cells")!;
    q.block!.answer = { text: "こたえ", start: "", end: "", marks: [] };
    const count = async (showAnswers: boolean) => {
      const { bytes } = await buildPdf(withAnswer, config, { showAnswers, fontBytes });
      return contentOps((await PDFDocument.load(bytes)).getPage(0)).filter((o) => o === "cm").length;
    };
    expect(await count(true)).toBe((await count(false)) + 3);
  });
});
