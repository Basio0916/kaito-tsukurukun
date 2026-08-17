import { describe, it, expect, vi } from "vitest";
import { extractHandler, phase2Instruction, PHASE1_INSTRUCTION, SHARED_SYSTEM } from "../../src/server/extractHandler";
import { ExtractError } from "../../src/server/extractError";
import type { Extractor, ExtractOutcome } from "../../src/server/extractHandler";

// 有効な最小PDF(base64)。デコード可能でサイズが小さいもの。
const TINY_PDF_BASE64 = Buffer.from("%PDF-1.4\n%%EOF\n").toString("base64");

/** 固定の結果を返すモック Extractor */
function makeExtractorMock(outcome: ExtractOutcome): Extractor & { extract: ReturnType<typeof vi.fn> } {
  return { provider: "gemini", model: "gemini-3.6-flash", extract: vi.fn(async () => outcome) };
}

const okOutcome: ExtractOutcome = {
  meta: { title: "テスト", grade: "中3" },
  sections: [
    { label: "一", questions: [{ label: "問一", answerField: { type: "kanji_reading" } }] },
    { label: "二", questions: [{ label: "問一", answerField: { type: "choice", confidence: 0.6 } }] },
  ],
  usage: [
    { stage: "phase1", input_tokens: 100, cache_creation_input_tokens: 90, cache_read_input_tokens: 0, output_tokens: 20 },
    { stage: "phase2(大問一)", input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 90, output_tokens: 30 },
  ],
};

describe("extractHandler バリデーション", () => {
  it("body が object でない → 400", async () => {
    const extractor = makeExtractorMock(okOutcome);
    const res = await extractHandler("not-an-object", { extractor });
    expect(res.status).toBe(400);
    expect(extractor.extract).not.toHaveBeenCalled();
  });

  it("pdf 欠落 → 400", async () => {
    const extractor = makeExtractorMock(okOutcome);
    const res = await extractHandler({ filename: "a.pdf" }, { extractor });
    expect(res.status).toBe(400);
    expect(extractor.extract).not.toHaveBeenCalled();
  });

  it("base64 不正 → 400", async () => {
    const extractor = makeExtractorMock(okOutcome);
    const res = await extractHandler({ pdf: "@@@not base64@@@" }, { extractor });
    expect(res.status).toBe(400);
    expect(extractor.extract).not.toHaveBeenCalled();
  });

  it("デコード後 3MB 超 → 413", async () => {
    const big = Buffer.alloc(3 * 1024 * 1024 + 1, 0x41).toString("base64");
    const extractor = makeExtractorMock(okOutcome);
    const res = await extractHandler({ pdf: big }, { extractor });
    expect(res.status).toBe(413);
    expect(extractor.extract).not.toHaveBeenCalled();
  });
});

describe("extractHandler 委譲と正規化", () => {
  it("Extractor の結果を normalize して 200(usage は素通し)", async () => {
    const extractor = makeExtractorMock(okOutcome);
    const res = await extractHandler({ pdf: TINY_PDF_BASE64 }, { extractor });
    expect(res.status).toBe(200);
    expect(extractor.extract).toHaveBeenCalledWith(TINY_PDF_BASE64);
    const json = res.json as {
      extraction: import("../../src/model/schema").ExtractionResult;
      usage: typeof okOutcome.usage;
      provider: string;
      model: string;
    };
    expect(json.extraction.meta.title).toBe("テスト");
    expect(json.extraction.sections.map((s) => s.label)).toEqual(["一", "二"]);
    // 省略フィールドが正規化されている
    const af = json.extraction.sections[0].questions[0].answerField!;
    expect(af.answerCount).toBe(1);
    expect(af.kanten).toBeNull();
    expect(json.extraction.sections[1].questions[0].answerField!.confidence).toBe(0.6);
    // usage は Extractor の返した配列がそのまま載る
    expect(json.usage).toEqual(okOutcome.usage);
    // どのモデルで何トークン使ったかを後から読めるよう、Extractor が名乗る
    // provider / model も載せる(クライアント側の計測がそのまま記録する)
    expect(json.provider).toBe("gemini");
    expect(json.model).toBe("gemini-3.6-flash");
  });

  it("Extractor が例外を投げる → 500 + サーバーログに例外を記録(汎用メッセージのみ返す)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const extractor: Extractor = {
        provider: "gemini",
        model: "gemini-3.6-flash",
        extract: vi.fn(async () => {
          throw new Error("upstream boom");
        }),
      };
      const res = await extractHandler({ pdf: TINY_PDF_BASE64 }, { extractor });
      expect(res.status).toBe(500);
      // 種別は返すが、内部メッセージは返さない
      expect(res.json).toEqual({ error: "抽出に失敗しました", reason: "upstream" });
      const logged = errorSpy.mock.calls.flat().map(String).join(" ");
      expect(logged).toContain("upstream boom");
    } finally {
      errorSpy.mockRestore();
    }
  });

  // 失敗の種別ごとに、先生に伝えるべきこと(再試行が効くのか、手動へ進むのか)が
  // 違う。クライアントがそれを出し分けられるよう reason を返す。
  it.each([
    ["config", "GEMINI_API_KEY が未設定です"],
    ["upstream", "Gemini API error: HTTP 503"],
    ["parse", "single: finishReason=MAX_TOKENS"],
  ] as const)("ExtractError(%s) は同じ種別を返す", async (reason, message) => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const extractor: Extractor = {
        provider: "gemini",
        model: "gemini-3.6-flash",
        extract: vi.fn(async () => {
          throw new ExtractError(reason, message);
        }),
      };
      const res = await extractHandler({ pdf: TINY_PDF_BASE64 }, { extractor });

      expect(res.status).toBe(500);
      expect(res.json).toEqual({ error: "抽出に失敗しました", reason });
      // 内部メッセージがクライアントへ漏れない
      expect(JSON.stringify(res.json)).not.toContain(message);
      // ログには残す(原因追跡のため)
      expect(errorSpy.mock.calls.flat().map(String).join(" ")).toContain(message);
    } finally {
      errorSpy.mockRestore();
    }
  });
});

describe("プロンプト文言(F17)", () => {
  it("PHASE1_INSTRUCTION は大問を紙面の出現順で列挙する旨を明記する", () => {
    expect(PHASE1_INSTRUCTION).toContain("出現順");
  });

  it("SHARED_SYSTEM は番号付き小問を children として個別列挙する旨を明記する", () => {
    expect(SHARED_SYSTEM).toContain("children");
    expect(SHARED_SYSTEM).toContain("answerCount");
  });
});

describe("phase2Instruction 単体", () => {
  it("重複時に全ラベルを出現順で列挙し、対象を出現順N番目で一意指定する", () => {
    const labels = ["一", "五", "五"];
    const t = phase2Instruction({ label: "五", passageType: "評論・説明文", index: 1, labels });
    // 全大問を出現順で列挙(重複も原文のまま)
    expect(t).toContain("1番目「一」");
    expect(t).toContain("2番目「五」");
    expect(t).toContain("3番目「五」");
    // 対象は出現順2番目
    expect(t).toContain("2 番目");
    expect(t).toContain("「五」");
    expect(t).toContain("評論・説明文");
    // 断り書きを出さない旨を明記
    expect(t).toContain("説明や断り書き");
  });

  it("passageType が null でも壊れない(passageType の記載を省く)", () => {
    const t = phase2Instruction({ label: "一", passageType: null, index: 0, labels: ["一", "二"] });
    expect(t).toContain("1 番目");
    expect(t).toContain("「一」");
    // null の場合 passageType の語を含めない
    expect(t).not.toContain("passageType");
  });
});
