import { describe, it, expect, vi } from "vitest";
import { GeminiExtractor, GEMINI_MODEL_ID } from "../../src/server/extractors";
import { SHARED_SYSTEM, SINGLE_CALL_INSTRUCTION } from "../../src/server/prompts";

// GeminiExtractor(gemini-3.6-flash × 1コール)のリクエスト形状・usage 変換・リトライのピン留め。
// 実APIは叩かず fetchFn を注入する。

const TINY_PDF_BASE64 = Buffer.from("%PDF-1.4\n%%EOF\n").toString("base64");

const okBody = JSON.stringify({
  meta: { title: "テスト" },
  sections: [{ label: "一", questions: [] }],
});

interface CapturedRequest {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
}

/** 応答テキストを順に返すモック fetch(リクエストを記録する) */
function makeFetch(
  responses: Array<{
    text?: string;
    usage?: Record<string, number>;
    status?: number;
    parts?: unknown[];
    finishReason?: string;
  }>,
): { fetchFn: typeof fetch; captured: CapturedRequest[] } {
  const captured: CapturedRequest[] = [];
  let i = 0;
  const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    captured.push({
      url: String(url),
      init: init ?? {},
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    const spec = responses[Math.min(i, responses.length - 1)];
    i += 1;
    if (spec.status && spec.status !== 200) {
      return new Response("upstream error detail", { status: spec.status });
    }
    const parts = spec.parts ?? [{ text: spec.text }];
    return new Response(
      JSON.stringify({
        candidates: [{ content: { parts }, finishReason: spec.finishReason ?? "STOP" }],
        usageMetadata: spec.usage,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }) as unknown as typeof fetch;
  return { fetchFn, captured };
}

describe("GeminiExtractor リクエスト形状", () => {
  it("モデルID入りURL・システム指示・PDF先頭+指示末尾・JSONモード・medium 既定", async () => {
    const { fetchFn, captured } = makeFetch([{ text: okBody }]);
    const ex = new GeminiExtractor({ apiKey: "test-key", fetchFn });
    await ex.extract(TINY_PDF_BASE64);

    expect(captured).toHaveLength(1);
    const req = captured[0];
    expect(req.url).toContain(`/models/${GEMINI_MODEL_ID}:generateContent`);
    // キーはヘッダで渡す(URLに載せない=ログ漏洩経路を作らない)
    expect((req.init.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-key");
    expect(req.url).not.toContain("test-key");

    const body = req.body as {
      systemInstruction: { parts: Array<{ text: string }> };
      contents: Array<{ parts: Array<Record<string, unknown>> }>;
      generationConfig: Record<string, unknown>;
    };
    expect(body.systemInstruction.parts[0].text).toBe(SHARED_SYSTEM);
    // PDF を先頭・可変指示を後ろ(implicit caching のプレフィックス安定化)
    const parts = body.contents[0].parts;
    expect(parts[0].inlineData).toEqual({ mimeType: "application/pdf", data: TINY_PDF_BASE64 });
    expect(parts[1].text).toBe(SINGLE_CALL_INSTRUCTION);
    // JSONモード必須(素の出力は構文エラー実績あり)・解像度は既定 medium
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.mediaResolution).toBe("MEDIA_RESOLUTION_MEDIUM");
    expect(body.generationConfig.maxOutputTokens).toBe(65536);
  });

  it("mediaResolution: low 指定と EXTRACT_MODEL 上書きが反映される", async () => {
    const { fetchFn, captured } = makeFetch([{ text: okBody }]);
    const ex = new GeminiExtractor({
      apiKey: "k",
      model: "gemini-3.7-flash",
      mediaResolution: "low",
      fetchFn,
    });
    await ex.extract(TINY_PDF_BASE64);
    expect(captured[0].url).toContain("/models/gemini-3.7-flash:");
    expect((captured[0].body.generationConfig as Record<string, unknown>).mediaResolution).toBe(
      "MEDIA_RESOLUTION_LOW",
    );
  });

  it("不正な mediaResolution はコンストラクタで throw", () => {
    expect(() => new GeminiExtractor({ apiKey: "k", mediaResolution: "ultra" })).toThrow(
      /EXTRACT_MEDIA_RESOLUTION/,
    );
  });
});

describe("GeminiExtractor 応答が正常終了しない場合", () => {
  it("finishReason が MAX_TOKENS なら再試行せず parse として失敗する", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      // 出力が途中で切れた状態(JSON として壊れている)
      const { fetchFn } = makeFetch([
        {
          text: `{"meta":{"title":"テ`,
          finishReason: "MAX_TOKENS",
          usage: { candidatesTokenCount: 65000, thoughtsTokenCount: 536 },
        },
      ]);
      const ex = new GeminiExtractor({ apiKey: "test-key", fetchFn });

      await expect(ex.extract(TINY_PDF_BASE64)).rejects.toMatchObject({ reason: "parse" });
      // 同じ長さで切れるだけなので再試行しない(1回20〜50秒 + 課金を無駄にしない)
      expect(fetchFn).toHaveBeenCalledTimes(1);
      // 「パースできなかった」ではなく「切れた」と分かる形でログに残す
      const logged = errorSpy.mock.calls.flat().map(String).join(" ");
      expect(logged).toContain("MAX_TOKENS");
      expect(logged).toContain("65536");
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("finishReason が STOP なら通常どおり処理する", async () => {
    const { fetchFn } = makeFetch([{ text: okBody, finishReason: "STOP" }]);
    const ex = new GeminiExtractor({ apiKey: "test-key", fetchFn });

    const out = await ex.extract(TINY_PDF_BASE64);
    expect(out.sections).toHaveLength(1);
  });
});

describe("GeminiExtractor usage 変換", () => {
  it("prompt→input / candidates+thoughts→output / cached→cache_read、stage は single", async () => {
    const { fetchFn } = makeFetch([
      {
        text: okBody,
        usage: {
          promptTokenCount: 5000,
          candidatesTokenCount: 2400,
          thoughtsTokenCount: 3100,
          cachedContentTokenCount: 1200,
        },
      },
    ]);
    const outcome = await new GeminiExtractor({ apiKey: "k", fetchFn }).extract(TINY_PDF_BASE64);
    expect(outcome.usage).toEqual([
      {
        stage: "single",
        input_tokens: 5000,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 1200,
        // 思考トークンは出力側課金なので output_tokens に合算
        output_tokens: 5500,
      },
    ]);
    expect(outcome.sections).toHaveLength(1);
  });

  it("thought パートは応答テキストから除外する", async () => {
    const { fetchFn } = makeFetch([
      { parts: [{ text: "思考中…", thought: true }, { text: okBody }] },
    ]);
    const outcome = await new GeminiExtractor({ apiKey: "k", fetchFn }).extract(TINY_PDF_BASE64);
    expect((outcome.meta as { title: string }).title).toBe("テスト");
  });
});

describe("GeminiExtractor 異常系", () => {
  it("キー未設定 → fetch せずに throw(検証 400/413 を先に働かせる遅延検証)", async () => {
    const { fetchFn } = makeFetch([{ text: okBody }]);
    const ex = new GeminiExtractor({ apiKey: undefined, fetchFn });
    await expect(ex.extract(TINY_PDF_BASE64)).rejects.toThrow(/GEMINI_API_KEY/);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("パース不能応答 → 1回リトライして成功すれば結果を返す", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { fetchFn } = makeFetch([{ text: "壊れています" }, { text: okBody }]);
      const outcome = await new GeminiExtractor({ apiKey: "k", fetchFn }).extract(TINY_PDF_BASE64);
      expect(outcome.sections).toHaveLength(1);
      expect(fetchFn).toHaveBeenCalledTimes(2);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("リトライしてもパース不能 → throw", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { fetchFn } = makeFetch([{ text: "壊れています" }]);
      await expect(new GeminiExtractor({ apiKey: "k", fetchFn }).extract(TINY_PDF_BASE64)).rejects.toThrow(
        /parseable JSON/,
      );
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("非200応答 → HTTPステータス入りで throw", async () => {
    const { fetchFn } = makeFetch([{ status: 429 }]);
    await expect(new GeminiExtractor({ apiKey: "k", fetchFn }).extract(TINY_PDF_BASE64)).rejects.toThrow(
      /HTTP 429/,
    );
  });
});
