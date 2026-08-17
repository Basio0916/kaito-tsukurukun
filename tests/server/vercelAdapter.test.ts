import { describe, it, expect, vi } from "vitest";
import { handleExtractRequest } from "../../src/server/vercelAdapter";
import { extractHandler } from "../../src/server/extractHandler";
import { makeExtractor } from "../../src/server/extractors";
import type { AnthropicLike, Extractor } from "../../src/server/extractors";

// 有効な最小PDF(base64)。extractHandler のbase64/サイズ検証を通す。
const TINY_PDF_BASE64 = Buffer.from("%PDF-1.4\n%%EOF\n").toString("base64");

const dummyClient: AnthropicLike = { messages: { create: vi.fn() } };

/** 常に有効なアウトライン/セクションを返すモック(正常系用) */
function okClient(): AnthropicLike {
  const outline = JSON.stringify({ meta: { title: "t" }, sections: [{ label: "一" }] });
  const section = JSON.stringify({ label: "一", questions: [] });
  const responses = [outline, section];
  let i = 0;
  return {
    messages: {
      create: vi.fn(async (): Promise<{ content: { type: string; text: string }[] }> => {
        const text = responses[Math.min(i, responses.length - 1)];
        i += 1;
        return { content: [{ type: "text", text }] };
      }),
    },
  };
}

describe("handleExtractRequest", () => {
  it("非POSTは405を返す(ハンドラに委譲しない)", async () => {
    const spy = vi.fn();
    const extractor: Extractor = { provider: "gemini", model: "gemini-3.6-flash", extract: vi.fn() };
    const res = await handleExtractRequest({
      method: "GET",
      body: {},
      extractor,
      extractHandler: spy,
    });
    expect(res.status).toBe(405);
    expect(spy).not.toHaveBeenCalled();
  });

  it("POST なら extractHandler に body と extractor を委譲する", async () => {
    const spy = vi.fn().mockResolvedValue({ status: 200, json: { extraction: { ok: true } } });
    const extractor: Extractor = { provider: "gemini", model: "gemini-3.6-flash", extract: vi.fn() };
    const res = await handleExtractRequest({
      method: "POST",
      body: { pdf: TINY_PDF_BASE64 },
      extractor,
      extractHandler: spy,
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toEqual({ pdf: TINY_PDF_BASE64 });
    expect(spy.mock.calls[0][1]).toEqual({ extractor });
    expect(res).toEqual({ status: 200, json: { extraction: { ok: true } } });
  });
});

// ── makeExtractor + 実 extractHandler の結線(バリデーションがキー有無より先)──
describe("makeExtractor 経由の結線", () => {
  it("キー未設定でも不正リクエストは400が優先(バリデーションが先)", async () => {
    const extractor = makeExtractor({}, { makeAnthropicClient: () => dummyClient });
    const res = await handleExtractRequest({
      method: "POST",
      body: {},
      extractor,
      extractHandler,
    });
    expect(res.status).toBe(400);
  });

  it("anthropic: キー未設定+正当リクエストはモデル到達時に500(キー値は応答に含まない)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const makeAnthropicClient = vi.fn(() => dummyClient);
      const extractor = makeExtractor({}, { makeAnthropicClient });
      const res = await handleExtractRequest({
        method: "POST",
        body: { pdf: TINY_PDF_BASE64 },
        extractor,
        extractHandler,
      });
      expect(res.status).toBe(500);
      // キー未設定ではクライアントを生成しない(値の漏洩経路が存在しない)
      expect(makeAnthropicClient).not.toHaveBeenCalled();
      // 汎用500メッセージのみ。キーらしき文字列は含まない
      expect(JSON.stringify(res.json)).not.toContain("sk-");
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("anthropic: キーあり+正当リクエストは200(makeAnthropicClient が実際に呼ばれる)", async () => {
    const client = okClient();
    const makeAnthropicClient = vi.fn(() => client);
    const extractor = makeExtractor(
      { ANTHROPIC_API_KEY: "sk-live" },
      { makeAnthropicClient },
    );
    const res = await handleExtractRequest({
      method: "POST",
      body: { pdf: TINY_PDF_BASE64 },
      extractor,
      extractHandler,
    });
    expect(res.status).toBe(200);
    expect(makeAnthropicClient).toHaveBeenCalledWith("sk-live");
  });

  it("EXTRACT_PROVIDER=gemini: キー未設定+正当リクエストは500(fetch には到達しない)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const fetchFn = vi.fn() as unknown as typeof fetch;
      const extractor = makeExtractor(
        { EXTRACT_PROVIDER: "gemini" },
        { makeAnthropicClient: () => dummyClient, fetchFn },
      );
      const res = await handleExtractRequest({
        method: "POST",
        body: { pdf: TINY_PDF_BASE64 },
        extractor,
        extractHandler,
      });
      expect(res.status).toBe(500);
      expect(fetchFn).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("EXTRACT_PROVIDER=gemini: キーありなら Gemini API を呼んで200", async () => {
    const okBody = JSON.stringify({ meta: { title: "t" }, sections: [{ label: "一", questions: [] }] });
    const fetchFn = vi.fn(async () =>
      new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: okBody }] } }] }),
        { status: 200 },
      ),
    ) as unknown as typeof fetch;
    const extractor = makeExtractor(
      { EXTRACT_PROVIDER: "gemini", GEMINI_API_KEY: "g-key" },
      { makeAnthropicClient: () => dummyClient, fetchFn },
    );
    const res = await handleExtractRequest({
      method: "POST",
      body: { pdf: TINY_PDF_BASE64 },
      extractor,
      extractHandler,
    });
    expect(res.status).toBe(200);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("EXTRACT_PROVIDER が不正: 正当リクエストで500(検証400は先に働く)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const extractor = makeExtractor(
        { EXTRACT_PROVIDER: "typo" },
        { makeAnthropicClient: () => dummyClient },
      );
      const invalid = await handleExtractRequest({ method: "POST", body: {}, extractor, extractHandler });
      expect(invalid.status).toBe(400);
      const valid = await handleExtractRequest({
        method: "POST",
        body: { pdf: TINY_PDF_BASE64 },
        extractor,
        extractHandler,
      });
      expect(valid.status).toBe(500);
    } finally {
      errorSpy.mockRestore();
    }
  });
});
