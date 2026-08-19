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
  it("配点は読み取れた値がそのまま入る(case01 は全問 null なので全て未設定)", () => {
    const pts: (number | null | undefined)[] = [];
    const walk = (qs: QNode[]) => qs.forEach((q) => {
      if (q.block) pts.push(q.block.points);
      walk(q.children);
    });
    doc.sections.forEach((s) => walk(s.questions));
    expect(pts.length).toBeGreaterThan(0);
    expect(pts.every((p) => p === null)).toBe(true);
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

  it("start/end が両方そろっている時だけ endpoints", () => {
    const b = blockOf(af({ type: "extraction",
      extractionFormat: { style: "endpoints", endpointCharCount: { start: 5, end: 3 } } }));
    expect(b.type).toBe("endpoints");
    expect(b.nStart).toBe(5);
    expect(b.nEnd).toBe(3);
  });
  it("end が null の endpoints は cells(start 字)に落とす", () => {
    const b = blockOf(af({ type: "extraction",
      extractionFormat: { style: "endpoints", endpointCharCount: { start: 5, end: null } } }));
    expect(b.type).toBe("cells");
    expect(b.n).toBe(5);
    expect(b.nStart).toBeUndefined();
    expect(b.nEnd).toBeUndefined();
  });
  it("start が null の endpoints は cells(end 字)に落とす", () => {
    const b = blockOf(af({ type: "extraction",
      extractionFormat: { style: "endpoints", endpointCharCount: { start: null, end: 4 } } }));
    expect(b.type).toBe("cells");
    expect(b.n).toBe(4);
  });
  it("字数が全くない endpoints は full と同じ扱い(charLimit なし → box(n=8))", () => {
    const b = blockOf(af({ type: "extraction",
      extractionFormat: { style: "endpoints", endpointCharCount: null } }));
    expect(b.type).toBe("box");
    expect(b.n).toBe(8);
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
  it("term は box(自由枠。高さ 既定4字分)", () => {
    expect(blockOf(af({ type: "term" })).type).toBe("box");
    expect(blockOf(af({ type: "term" })).n).toBe(4);
  });
  it("term に charLimit があれば box の高さがその字数", () => {
    const b = blockOf(af({ type: "term",
      charLimit: { min: null, max: 6, approximate: false, includesPunctuation: null } }));
    expect(b.type).toBe("box");
    expect(b.n).toBe(6);
  });
  it("fill_in は cells(n 既定1)", () => {
    expect(blockOf(af({ type: "fill_in" })).type).toBe("cells");
    expect(blockOf(af({ type: "fill_in" })).n).toBe(1);
  });
  it("fill_in でも charLimit があればその字数", () => {
    const b = blockOf(af({ type: "fill_in",
      charLimit: { min: null, max: 5, approximate: false, includesPunctuation: null } }));
    expect(b.n).toBe(5);
  });
  it("kanten 既定は抽出タイプ基準(term/kanji/choice → 知技, description → 思表)", () => {
    expect(blockOf(af({ type: "term" })).kanten).toBe("knowledge");
    expect(blockOf(af({ type: "kanji_writing" })).kanten).toBe("knowledge");
    expect(blockOf(af({ type: "ordering" })).kanten).toBe("knowledge");
    expect(blockOf(af({})).kanten).toBe("thinking"); // description
  });
  it("配点は points をそのまま写す(null は未設定、0 は 0)", () => {
    expect(blockOf(af({ points: 4 })).points).toBe(4);
    expect(blockOf(af({ points: null })).points).toBeNull();
    expect(blockOf(af({ points: 0 })).points).toBe(0);
  });
  it("未対応の解答欄タイプは例外を投げる", () => {
    expect(() => blockOf(af({ type: "unknown_type" }))).toThrow("未対応の解答欄タイプ: unknown_type");
  });
});

describe("importExtraction answerCount 展開の安全網", () => {
  const af = (over: object): ExAnswerField => ({
    type: "description", kanten: null, charLimit: null, extractionFormat: null,
    fixedParts: null, answerCount: 1, points: null, note: null, confidence: 1, ...over,
  } as unknown as ExAnswerField);
  const wrap = (q: object): ExtractionResult => ({
    meta: { title: null, grade: null, overallConfidence: null },
    sections: [{ label: "一", passageType: null, questions: [q] }],
  } as unknown as ExtractionResult);
  const qOf = (ex: ExtractionResult) => importExtraction(ex).sections[0].questions[0];

  it("(a) kanji_reading + answerCount:9 → 親1 + 子9(①〜⑨、全子が box n=4)に展開", () => {
    const q = qOf(wrap({
      label: "問一", children: [],
      answerField: af({ type: "kanji_reading", answerCount: 9 }), confidence: 1,
    }));
    expect(q.block).toBeUndefined(); // 親はブロックを持たない
    expect(q.children).toHaveLength(9);
    expect(q.children.map((c) => c.label)).toEqual(
      ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨"],
    );
    for (const c of q.children) {
      expect(c.block?.type).toBe("box");
      expect(c.block?.n).toBe(4);
    }
  });

  it("(a') ⑳を超える answerCount は数字ラベルにフォールバックする", () => {
    const q = qOf(wrap({
      label: "問一", children: [],
      answerField: af({ type: "kanji_writing", answerCount: 21 }), confidence: 1,
    }));
    expect(q.children).toHaveLength(21);
    expect(q.children[19].label).toBe("⑳");
    expect(q.children[20].label).toBe("21");
  });

  it("(a'') 低 confidence は各子ブロックに投影される", () => {
    const q = qOf(wrap({
      label: "問一", children: [],
      answerField: af({ type: "kanji_reading", answerCount: 3, confidence: 0.7 }), confidence: 1,
    }));
    for (const c of q.children) expect(c.block?.low).toBe(true);
  });

  it("(b) choice + answerCount:2 → 従来通り count=2 の choice 1ブロック(展開しない)", () => {
    const q = qOf(wrap({
      label: "問一", children: [],
      answerField: af({ type: "choice", answerCount: 2 }), confidence: 1,
    }));
    expect(q.children).toHaveLength(0);
    expect(q.block?.type).toBe("choice");
    expect(q.block?.count).toBe(2);
  });

  it("(b') ordering + answerCount:2 も展開しない(count に入る)", () => {
    const q = qOf(wrap({
      label: "問一", children: [],
      answerField: af({ type: "ordering", answerCount: 2 }), confidence: 1,
    }));
    expect(q.children).toHaveLength(0);
    expect(q.block?.type).toBe("choice");
    expect(q.block?.count).toBe(2);
  });

  it("(c) answerCount:1 は展開しない", () => {
    const q = qOf(wrap({
      label: "問一", children: [],
      answerField: af({ type: "kanji_reading", answerCount: 1 }), confidence: 1,
    }));
    expect(q.children).toHaveLength(0);
    expect(q.block?.type).toBe("box");
  });

  it("(d) children を既に持つ設問は展開しない(モデルが列挙済み=正常系)", () => {
    const q = qOf(wrap({
      label: "問一",
      children: [
        { label: "①", children: [], answerField: af({ type: "kanji_reading" }), confidence: 1 },
      ],
      answerField: af({ type: "kanji_reading", answerCount: 9 }), confidence: 1,
    }));
    expect(q.children).toHaveLength(1);
    expect(q.children[0].label).toBe("①");
  });
});
