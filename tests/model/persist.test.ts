import { describe, it, expect } from "vitest";
import { exportJson, parseJson, parseImported } from "../../src/model/persist";
import { defaultBlock } from "../../src/model/types";
import type { EditorDoc } from "../../src/model/types";

const doc: EditorDoc = { version: 1, title: "T", sections: [
  { id: "s1", label: "一", questions: [
    { id: "a", label: "問一", children: [], block: defaultBlock() }] }] };

describe("persist", () => {
  it("export → parse で往復同値", () => {
    expect(parseJson(exportJson(doc))).toEqual(doc);
  });
  it("version 不一致・壊れたJSONは例外", () => {
    expect(() => parseJson(`{"version":99}`)).toThrow();
    expect(() => parseJson("not json")).toThrow();
  });
});

describe("parseImported", () => {
  it("EditorDoc 形式(version===1)はそのまま読める", () => {
    expect(parseImported(exportJson(doc))).toEqual(doc);
  });
  it("ExtractionResult 形式(meta あり version なし)は importExtraction を通す", () => {
    const ex = {
      meta: { title: "抽出テスト", grade: null, overallConfidence: null },
      sections: [
        {
          label: "一",
          passageType: "言語知識",
          questions: [
            {
              label: "問一",
              children: [],
              answerField: {
                type: "choice",
                kanten: null,
                charLimit: null,
                extractionFormat: null,
                fixedParts: null,
                answerCount: 1,
                points: null,
                note: null,
                confidence: 1,
              },
              confidence: 1,
            },
          ],
        },
      ],
    };
    const imported = parseImported(JSON.stringify(ex));
    expect(imported.version).toBe(1);
    expect(imported.title).toBe("抽出テスト");
    expect(imported.sections[0].label).toBe("一");
    expect(imported.sections[0].questions[0].block?.type).toBe("choice");
  });
  it("いずれの形式でもない・壊れたJSONは例外", () => {
    expect(() => parseImported(`{"foo":1}`)).toThrow();
    expect(() => parseImported("not json")).toThrow();
  });
});
