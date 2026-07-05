import { describe, it, expect } from "vitest";
import { normalizeExtraction, normalizeSection } from "../../src/server/normalize";
import type { ExtractionResult } from "../../src/model/schema";

describe("normalizeSection", () => {
  it("省略された answerField フィールドを既定値で補完する", () => {
    const raw = {
      label: "一",
      questions: [
        { label: "問一", answerField: { type: "kanji_reading" } },
      ],
    };
    const s = normalizeSection(raw);
    expect(s.passageType).toBeNull();
    const q = s.questions[0];
    expect(q.confidence).toBe(1); // 既定 confidence
    expect(q.children).toEqual([]);
    const af = q.answerField!;
    expect(af.type).toBe("kanji_reading");
    expect(af.kanten).toBeNull();
    expect(af.charLimit).toBeNull();
    expect(af.extractionFormat).toBeNull();
    expect(af.fixedParts).toBeNull();
    expect(af.answerCount).toBe(1); // 既定 answerCount
    expect(af.points).toBeNull();
    expect(af.note).toBeNull();
    expect(af.confidence).toBe(1); // 既定 confidence
  });

  it("入れ子の children を再帰的に補完する", () => {
    const raw = {
      label: "二",
      passageType: "評論・説明文",
      questions: [
        {
          label: "問一",
          children: [
            { label: "①", answerField: { type: "choice" } },
            { label: "②", answerField: { type: "choice", confidence: 0.6 } },
          ],
        },
      ],
    };
    const s = normalizeSection(raw);
    expect(s.passageType).toBe("評論・説明文");
    const parent = s.questions[0];
    expect(parent.answerField).toBeNull(); // children を持つので null
    expect(parent.children).toHaveLength(2);
    expect(parent.children[1].answerField!.confidence).toBe(0.6);
  });

  it("charLimit の省略サブフィールドを補完する", () => {
    const raw = {
      label: "三",
      questions: [
        {
          label: "問一",
          answerField: {
            type: "description",
            charLimit: { max: 30 },
          },
        },
      ],
    };
    const af = normalizeSection(raw).questions[0].answerField!;
    expect(af.charLimit).toEqual({
      min: null,
      max: 30,
      approximate: false,
      includesPunctuation: null,
    });
  });

  it("extractionFormat の endpoints を補完する", () => {
    const raw = {
      label: "四",
      questions: [
        {
          label: "問一",
          answerField: {
            type: "extraction",
            extractionFormat: { style: "endpoints", endpointCharCount: { start: 5 } },
          },
        },
      ],
    };
    const af = normalizeSection(raw).questions[0].answerField!;
    expect(af.extractionFormat).toEqual({
      style: "endpoints",
      endpointCharCount: { start: 5, end: null },
    });
  });

  it("fixedParts の suffix のみ指定を補完する", () => {
    const raw = {
      label: "五",
      questions: [
        {
          label: "問一",
          answerField: { type: "description", fixedParts: { suffix: "こと。" } },
        },
      ],
    };
    const af = normalizeSection(raw).questions[0].answerField!;
    expect(af.fixedParts).toEqual({ prefix: null, suffix: "こと。" });
  });
});

describe("normalizeExtraction", () => {
  it("meta の省略を補完しフェーズ2セクションを結合する", () => {
    const raw = {
      meta: { title: "期末テスト" },
      sections: [
        { label: "一", questions: [] },
        { label: "二", questions: [] },
      ],
    };
    const ex: ExtractionResult = normalizeExtraction(raw);
    expect(ex.meta.title).toBe("期末テスト");
    expect(ex.meta.grade).toBeNull();
    expect(ex.meta.overallConfidence).toBeNull();
    expect(ex.sections.map((s) => s.label)).toEqual(["一", "二"]);
  });

  it("大問ラベル重複はそのまま通す(補正しない)", () => {
    const raw = {
      meta: {},
      sections: [
        { label: "五", questions: [] },
        { label: "五", questions: [] },
      ],
    };
    const ex = normalizeExtraction(raw);
    expect(ex.sections.map((s) => s.label)).toEqual(["五", "五"]);
  });
});
