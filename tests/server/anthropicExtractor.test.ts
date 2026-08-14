import { describe, it, expect, vi } from "vitest";
import { AnthropicExtractor } from "../../src/server/extractors";
import type { AnthropicLike, CreateParams } from "../../src/server/extractors";

// 旧 extractHandler テストから移設した AnthropicExtractor(Sonnet 4.6 × 2フェーズ)の挙動ピン留め。
// コール構成・prompt caching のプレフィックス共有構造・大問ラベル重複の一意指定を固定する。

const TINY_PDF_BASE64 = Buffer.from("%PDF-1.4\n%%EOF\n").toString("base64");

/** フェーズ1/フェーズ2の応答を順に返すモッククライアントを作る */
function makeClient(responses: string[]): AnthropicLike & { calls: CreateParams[] } {
  const calls: CreateParams[] = [];
  let i = 0;
  return {
    calls,
    messages: {
      create: vi.fn(async (params: CreateParams) => {
        calls.push(params);
        const text = responses[Math.min(i, responses.length - 1)];
        i += 1;
        return { content: [{ type: "text", text }] };
      }),
    },
  };
}

/** usage を返すモッククライアント(コール毎に固定の usage を付与) */
function makeClientWithUsage(
  responses: string[],
  usages: Array<Record<string, number>>,
): AnthropicLike & { calls: CreateParams[] } {
  const calls: CreateParams[] = [];
  let i = 0;
  return {
    calls,
    messages: {
      create: vi.fn(async (params: CreateParams) => {
        calls.push(params);
        const idx = Math.min(i, responses.length - 1);
        const text = responses[idx];
        const usage = usages[Math.min(i, usages.length - 1)];
        i += 1;
        return { content: [{ type: "text", text }], usage };
      }),
    },
  };
}

const outline = JSON.stringify({
  meta: { title: "テスト", grade: "中3" },
  sections: [
    { label: "一", passageType: "言語知識" },
    { label: "二", passageType: "評論・説明文" },
  ],
});
const section1 = JSON.stringify({
  label: "一",
  questions: [{ label: "問一", answerField: { type: "kanji_reading" } }],
});
const section2 = JSON.stringify({
  label: "二",
  questions: [{ label: "問一", answerField: { type: "choice", confidence: 0.6 } }],
});

describe("AnthropicExtractor 2フェーズフロー", () => {
  it("phase1 → N並列 phase2 → meta/sections/usage を返す", async () => {
    const client = makeClient([outline, section1, section2]);
    const outcome = await new AnthropicExtractor(client).extract(TINY_PDF_BASE64);
    // フェーズ1(1回) + 大問2つ(2回) = 3回
    expect(client.messages.create).toHaveBeenCalledTimes(3);
    expect((outcome.meta as { title: string }).title).toBe("テスト");
    expect(outcome.sections.map((s) => (s as { label: string }).label)).toEqual(["一", "二"]);
    expect(outcome.usage.map((u) => u.stage)).toEqual(["phase1", "phase2(大問一)", "phase2(大問二)"]);
  });

  it("PDF document ブロックとシステムプロンプトに cache_control が付く / モデルID が Sonnet 4.6", async () => {
    const client = makeClient([outline, section1, section2]);
    await new AnthropicExtractor(client).extract(TINY_PDF_BASE64);
    const p1 = client.calls[0];
    expect(p1.model).toBe("claude-sonnet-4-6");
    // システムプロンプトに cache_control
    expect(Array.isArray(p1.system)).toBe(true);
    const sysBlocks = p1.system as Array<{ cache_control?: unknown }>;
    expect(sysBlocks.some((b) => b.cache_control)).toBe(true);
    // PDF document ブロックに cache_control
    const content = p1.messages[0].content as Array<{
      type: string;
      source?: { type: string; media_type: string; data: string };
      cache_control?: unknown;
    }>;
    const doc = content.find((b) => b.type === "document")!;
    expect(doc.source!.type).toBe("base64");
    expect(doc.source!.media_type).toBe("application/pdf");
    expect(doc.cache_control).toBeTruthy();
  });

  it("usage は phase1 → phase2(大問順) で集約され、欠損は 0 埋め", async () => {
    const usages = [
      { input_tokens: 100, cache_creation_input_tokens: 90, cache_read_input_tokens: 0, output_tokens: 20 },
      { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 90, output_tokens: 30 },
      { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 90, output_tokens: 40 },
    ];
    const client = makeClientWithUsage([outline, section1, section2], usages);
    const outcome = await new AnthropicExtractor(client).extract(TINY_PDF_BASE64);
    expect(outcome.usage).toHaveLength(3);
    const totalCacheRead = outcome.usage.reduce((a, u) => a + u.cache_read_input_tokens, 0);
    expect(totalCacheRead).toBe(180);
    expect(outcome.usage[0].output_tokens).toBe(20);

    // usage 無し応答は 0 埋め
    const noUsage = makeClient([outline, section1, section2]);
    const outcome2 = await new AnthropicExtractor(noUsage).extract(TINY_PDF_BASE64);
    for (const u of outcome2.usage) {
      expect(u.input_tokens).toBe(0);
      expect(u.cache_read_input_tokens).toBe(0);
    }
  });
});

describe("AnthropicExtractor prompt caching のプレフィックス共有構造", () => {
  // キャッシュはレンダリング順 tools→system→messages の左から右のプレフィックス一致。
  // 全コールで system がバイト同一 + 固定PDFが user content 先頭 + 可変指示が末尾でないと
  // キャッシュは一度も読まれない。「cache_controlが存在する」だけでは構造の逆転を
  // 捕まえられないため、プレフィックス共有の構造自体をここでピン留めする。
  type ContentBlock = {
    type: string;
    text?: string;
    source?: { type: string; media_type: string };
    cache_control?: unknown;
  };

  async function captureCalls() {
    const client = makeClient([outline, section1, section2]);
    await new AnthropicExtractor(client).extract(TINY_PDF_BASE64);
    expect(client.calls).toHaveLength(3);
    return client.calls;
  }

  it("system は全コール(phase1 + 全phase2)で深い等価", async () => {
    const calls = await captureCalls();
    for (const call of calls.slice(1)) {
      expect(call.system).toEqual(calls[0].system);
    }
  });

  it("user content の先頭ブロックが document で cache_control 付き", async () => {
    const calls = await captureCalls();
    for (const call of calls) {
      const content = call.messages[0].content as ContentBlock[];
      expect(content[0].type).toBe("document");
      expect(content[0].source!.media_type).toBe("application/pdf");
      expect(content[0].cache_control).toBeTruthy();
    }
  });

  it("コール毎に変わる指示は末尾の text ブロック(キャッシュ境界の後ろ・cache_control 無し)", async () => {
    const calls = await captureCalls();
    const tails = calls.map((call) => {
      const content = call.messages[0].content as ContentBlock[];
      const tail = content[content.length - 1];
      expect(tail.type).toBe("text");
      expect(tail.cache_control).toBeUndefined();
      return tail.text!;
    });
    // phase1 と phase2 で指示が異なり、phase2 は対象の大問ラベルと出現順を含む
    expect(tails[0]).not.toBe(tails[1]);
    expect(tails[1]).toContain("「一」");
    expect(tails[1]).toContain("1 番目");
    expect(tails[2]).toContain("「二」");
    expect(tails[2]).toContain("2 番目");
  });
});

describe("AnthropicExtractor 寛容パース", () => {
  it("コードフェンス付き応答を除去してパースする", async () => {
    const fenced = "```json\n" + outline + "\n```";
    const client = makeClient([fenced, section1, section2]);
    const outcome = await new AnthropicExtractor(client).extract(TINY_PDF_BASE64);
    expect(outcome.sections).toHaveLength(2);
  });

  it("前後の説明テキスト付き応答から JSON を抽出する", async () => {
    const noisy = "以下が結果です:\n" + section1 + "\n以上です。";
    const client = makeClient([outline, noisy, section2]);
    const outcome = await new AnthropicExtractor(client).extract(TINY_PDF_BASE64);
    expect((outcome.sections[0] as { questions: unknown[] }).questions).toHaveLength(1);
  });
});

describe("AnthropicExtractor パース失敗時のリトライ", () => {
  it("フェーズ1がJSONでない → 1回リトライして成功すれば結果を返す", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      let n = 0;
      const client: AnthropicLike = {
        messages: {
          create: vi.fn(async () => {
            n += 1;
            if (n === 1) return { content: [{ type: "text", text: "壊れています" }] };
            if (n === 2) return { content: [{ type: "text", text: outline }] };
            return { content: [{ type: "text", text: n === 3 ? section1 : section2 }] };
          }),
        },
      };
      const outcome = await new AnthropicExtractor(client).extract(TINY_PDF_BASE64);
      expect(outcome.sections).toHaveLength(2);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("リトライしても JSON でない → throw + ログに失敗理由(応答の先頭断片)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const client = makeClient(["これはJSONではありません"]);
      await expect(new AnthropicExtractor(client).extract(TINY_PDF_BASE64)).rejects.toThrow(
        /parseable JSON/,
      );
      const logged = errorSpy.mock.calls.flat().map(String).join(" ");
      expect(logged).toContain("これはJSONではありません");
    } finally {
      errorSpy.mockRestore();
    }
  });
});

describe("AnthropicExtractor 大問ラベル重複(作問側の番号被り)", () => {
  // 実例: 問題用紙に大問「五」が2つある(一,五,五)。ラベル単独では対象が曖昧になり
  // モデルが散文の断りを返す原因になっていた。出現順で一意に指定できることを固定する。
  it("フェーズ1が {一,五,五} → フェーズ2が3回・各指示に出現順とラベル・3 sections(順序保持)", async () => {
    const dupOutline = JSON.stringify({
      meta: { title: "重複テスト", grade: "中3" },
      sections: [
        { label: "一", passageType: "言語知識" },
        { label: "五", passageType: "評論・説明文" },
        { label: "五", passageType: "小説・随筆" },
      ],
    });
    const secA = JSON.stringify({ label: "一", questions: [] });
    const secB = JSON.stringify({ label: "五", questions: [] });
    const secC = JSON.stringify({ label: "五", questions: [] });
    const client = makeClient([dupOutline, secA, secB, secC]);
    const outcome = await new AnthropicExtractor(client).extract(TINY_PDF_BASE64);

    // フェーズ1(1回) + 大問3つ(3回) = 4回
    expect(client.messages.create).toHaveBeenCalledTimes(4);

    // 各フェーズ2コールの末尾指示に、出現順とラベルが一意に含まれる
    const tailOf = (call: CreateParams) => {
      const content = call.messages[0].content as Array<{ type: string; text?: string }>;
      return content[content.length - 1].text ?? "";
    };
    const t1 = tailOf(client.calls[1]);
    const t2 = tailOf(client.calls[2]);
    const t3 = tailOf(client.calls[3]);
    expect(t1).toContain("1 番目");
    expect(t1).toContain("「一」");
    expect(t2).toContain("2 番目");
    expect(t2).toContain("「五」");
    expect(t3).toContain("3 番目");
    expect(t3).toContain("「五」");
    // 対象の一意化なので、2番目と3番目で指示文が異なる(同じ「五」でも別コール)
    expect(t2).not.toBe(t3);

    // 最終結果は3 sections、五が2つ、出現順を保持
    expect(outcome.sections.map((s) => (s as { label: string }).label)).toEqual(["一", "五", "五"]);
  });
});
