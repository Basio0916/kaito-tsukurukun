import { describe, it, expect, vi } from "vitest";
import { handleExtractRequest } from "../../src/server/vercelAdapter";
import { extractHandler } from "../../src/server/extractHandler";
import type { AnthropicLike } from "../../src/server/extractHandler";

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
    const res = await handleExtractRequest({
      method: "GET",
      body: {},
      apiKey: "sk-dummy",
      makeClient: () => dummyClient,
      extractHandler: spy,
    });
    expect(res.status).toBe(405);
    expect(spy).not.toHaveBeenCalled();
  });

  it("POST+キーありなら extractHandler に body を委譲する(遅延クライアント経由)", async () => {
    const spy = vi.fn().mockResolvedValue({ status: 200, json: { extraction: { ok: true } } });
    const res = await handleExtractRequest({
      method: "POST",
      body: { pdf: TINY_PDF_BASE64 },
      apiKey: "sk-live",
      makeClient: () => dummyClient,
      extractHandler: spy,
    });
    expect(spy).toHaveBeenCalledTimes(1);
    // 第1引数はbodyそのまま、第2引数は client を含む
    expect(spy.mock.calls[0][0]).toEqual({ pdf: TINY_PDF_BASE64 });
    expect(res).toEqual({ status: 200, json: { extraction: { ok: true } } });
  });

  // ── 実 extractHandler と結線した順序保証(バリデーションがキー有無より先)──
  it("キー未設定でも不正リクエストは400が優先(バリデーションが先)", async () => {
    const res = await handleExtractRequest({
      method: "POST",
      body: {},
      apiKey: undefined,
      makeClient: () => dummyClient,
      extractHandler,
    });
    expect(res.status).toBe(400);
  });

  it("キー未設定+正当リクエストはモデル到達時に500(キー値は応答に含まない)", async () => {
    const makeClient = vi.fn(() => dummyClient);
    const res = await handleExtractRequest({
      method: "POST",
      body: { pdf: TINY_PDF_BASE64 },
      apiKey: undefined,
      makeClient,
      extractHandler,
    });
    expect(res.status).toBe(500);
    // キー未設定ではクライアントを生成しない(値の漏洩経路が存在しない)
    expect(makeClient).not.toHaveBeenCalled();
    // 汎用500メッセージのみ。キーらしき文字列は含まない
    expect(JSON.stringify(res.json)).not.toContain("sk-");
  });

  it("キーあり+正当リクエストは200(makeClient が実際に呼ばれる)", async () => {
    const client = okClient();
    const makeClient = vi.fn(() => client);
    const res = await handleExtractRequest({
      method: "POST",
      body: { pdf: TINY_PDF_BASE64 },
      apiKey: "sk-live",
      makeClient,
      extractHandler,
    });
    expect(res.status).toBe(200);
    expect(makeClient).toHaveBeenCalledWith("sk-live");
  });
});
