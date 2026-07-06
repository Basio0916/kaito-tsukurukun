import { describe, it, expect } from "vitest";
import { importExtraction } from "../../src/model/importExtraction";
import case01 from "../../eval/case01/extraction.json";
import type { ExAnswerField, ExtractionResult } from "../../src/model/schema";
import type { QNode } from "../../src/model/types";

const case01Ex = case01 as unknown as ExtractionResult;
const doc = importExtraction(case01Ex);

describe("importExtraction(case01)", () => {
  it("大問数・タイトルを引き継ぐ", () => {
    expect(doc.sections.length).toBe(case01Ex.sections.length);
    expect(doc.title).toBe("令和八年度前期中間テスト（三年国語）");
    expect(doc.version).toBe(1);
  });
  it("kanji_reading/writing は box(n=4) に統合される", () => {
    const q1 = doc.sections[0].questions[0]; // 問一(親)
    expect(q1.children[0].block?.type).toBe("box");
    expect(q1.children[0].block?.n).toBe(4);
  });
  it("confidence<0.85 は low=true に投影される", () => {
    // case01 の ⑨ は confidence 0.7
    const q9 = doc.sections[0].questions[0].children.find((c) => c.label === "⑨");
    expect(q9?.block?.low).toBe(true);
  });
  it("kanten null はタイプでフォールバックされる", () => {
    const kanji = doc.sections[0].questions[0].children[0];
    expect(kanji.block?.kanten).toBe("knowledge");
  });
  it("全リーフに一意な id が振られる", () => {
    const ids: string[] = [];
    const walk = (qs: QNode[]) => qs.forEach((q) => { ids.push(q.id); walk(q.children); });
    doc.sections.forEach((s) => walk(s.questions));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("importExtraction(合成データ)", () => {
  const af = (over: object): ExAnswerField => ({
    type: "description", kanten: null, charLimit: null, extractionFormat: null,
    fixedParts: null, answerCount: 1, points: null, note: null, confidence: 1, ...over,
  } as unknown as ExAnswerField);
  const wrap = (answerField: ExAnswerField): ExtractionResult => ({
    meta: { title: null, grade: null, overallConfidence: null },
    sections: [{ label: "一", passageType: null, questions: [
      { label: "問一", children: [], answerField, confidence: 1 }] }],
  });
  const blockOf = (answerField: ExAnswerField) =>
    importExtraction(wrap(answerField)).sections[0].questions[0].block!;

  it("endpoints は nStart/nEnd に昇格(null は 3)", () => {
    const b = blockOf(af({ type: "extraction",
      extractionFormat: { style: "endpoints", endpointCharCount: { start: 5, end: null } } }));
    expect(b.type).toBe("endpoints");
    expect(b.nStart).toBe(5);
    expect(b.nEnd).toBe(3);
  });
  it("charLimit あり description は cells(fixedParts を prefix/suffix に写す)", () => {
    const b = blockOf(af({ charLimit: { min: null, max: 22, approximate: false, includesPunctuation: null },
      fixedParts: { prefix: null, suffix: "べからず。" } }));
    expect(b.type).toBe("cells");
    expect(b.suffix).toBe("べからず。");
    expect(b.n).toBe(22);
  });
  it("charLimit なし description は box(n=8)", () => {
    const b = blockOf(af({}));
    expect(b.type).toBe("box");
    expect(b.n).toBe(8);
  });
  it("charLimit なし extraction(全文)は box(n=8)", () => {
    const b = blockOf(af({ type: "extraction" }));
    expect(b.type).toBe("box");
    expect(b.n).toBe(8);
  });
  it("charLimit あり extraction(全文)は cells(n)", () => {
    const b = blockOf(af({ type: "extraction",
      charLimit: { min: null, max: 15, approximate: false, includesPunctuation: null } }));
    expect(b.type).toBe("cells");
    expect(b.n).toBe(15);
  });
  it("term/fill_in は cells(n 既定4)", () => {
    expect(blockOf(af({ type: "term" })).type).toBe("cells");
    expect(blockOf(af({ type: "term" })).n).toBe(4);
    expect(blockOf(af({ type: "fill_in" })).type).toBe("cells");
  });
  it("kanten 既定は抽出タイプ基準(term/kanji/choice → 知技, description → 思表)", () => {
    expect(blockOf(af({ type: "term" })).kanten).toBe("knowledge");
    expect(blockOf(af({ type: "kanji_writing" })).kanten).toBe("knowledge");
    expect(blockOf(af({ type: "ordering" })).kanten).toBe("knowledge");
    expect(blockOf(af({})).kanten).toBe("thinking"); // description
  });
  it("未対応の解答欄タイプは例外を投げる", () => {
    expect(() => blockOf(af({ type: "unknown_type" }))).toThrow("未対応の解答欄タイプ: unknown_type");
  });
});
