import { describe, it, expect } from "vitest";
import { layoutSheet } from "../../src/engine/layout";
import { importExtraction } from "../../src/model/importExtraction";
import type { ExtractionResult } from "../../src/model/schema";
import case01 from "../../eval/case01/extraction.json";

const S = { cell: 10, line: 1, label: 6, sectionGap: 10, rubricH: 7, titleW: 12, nameW: 16 };
const cfg = (rubric: boolean) => ({
  paperSize: "B4" as const, cellSizeMm: 10, showRubricBoxes: rubric,
  rubricCategories: ["知・技", "思・表"],
});
const doc = importExtraction(case01 as unknown as ExtractionResult);

describe("周辺部", () => {
  const L = layoutSheet(doc, cfg(true), S);
  it("タイトル・氏名欄・計・観点ラベルが所定数出る", () => {
    const kinds = L.texts.map((t) => t.kind);
    expect(kinds.filter((k) => k === "title").length).toBe(1);
    // 氏名欄はラベル4つ(三年/組/号/氏名)を高さ比例の位置に分散配置(記入スペース確保)
    expect(kinds.filter((k) => k === "nameBox").length).toBe(4);
    expect(kinds.filter((k) => k === "total").length).toBe(1);
    expect(kinds.filter((k) => k === "rubricLabel").length).toBe(2);
  });
  it("大問ヘッダが section 数ぶん出る", () => {
    expect(L.texts.filter((t) => t.kind === "sectionHead").length).toBe(doc.sections.length);
  });
  it("観点表の行の y は全 section で揃う", () => {
    // 観点表の横線(2行分+共有下線=3水準)の y 値の種類は3つ以下
    const rubricH = L.segments.filter((s) => s.kind === "h" && s.y > S.label + 2 + 21 * S.cell);
    const ys = new Set(rubricH.map((s) => s.y));
    expect(ys.size).toBeLessThanOrEqual(3);
  });
  it("観点欄オフなら観点系の出力が消え、Hが増える", () => {
    const off = layoutSheet(doc, cfg(false), S);
    expect(off.texts.filter((t) => t.kind === "rubricLabel").length).toBe(0);
    expect(off.meta.H).toBeGreaterThan(L.meta.H);
    // 計ボックスは観点欄オフでも残る(1個)
    expect(off.texts.filter((t) => t.kind === "total").length).toBe(1);
    // オフ時は計ボックスの底辺をタイトル列域下端(contentH)に合わせる。
    // contentH = sectionHeadH + line + H*cell(= 解答列域の実インク下端)。
    const sectionHeadH = 2 * S.line + S.label;
    const contentH = sectionHeadH + S.line + off.meta.H * S.cell;
    const totH = Math.round(S.cell * 1.8);
    // 底枠 h 線(計ボックス下辺): y = totY + totH - line = contentH に一致する。
    const total = off.texts.find((t) => t.kind === "total")!;
    const totY = total.y - S.line; // 「計」ラベルは totY + line に置かれる
    expect(totY + totH - S.line).toBe(contentH);
  });
  it("線分の重複なし(周辺部込みで再確認)", () => {
    const keys = L.segments.map((s) => `${s.kind}:${s.x}:${s.y}:${s.len}:${s.style}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("gradeLabel を指定すると nameBox の先頭ラベルがそれになる", () => {
    const g = layoutSheet({ ...doc, gradeLabel: "一年" }, cfg(true), S);
    const nameBoxes = g.texts.filter((t) => t.kind === "nameBox");
    expect(nameBoxes[0].content).toBe("一年");
  });

  it("3文字の gradeLabel は先頭ラベル高さが 3c 相当になる", () => {
    const g = layoutSheet({ ...doc, gradeLabel: "特進三" }, cfg(false), S);
    const nameBoxes = g.texts.filter((t) => t.kind === "nameBox");
    // 2文字既定「三年」= 2c、3文字 = 3c(縦書きは1文字=1.0c=S.cell)
    expect(nameBoxes[0].h).toBe(3 * S.cell);
  });
});
