import { describe, it, expect, vi } from "vitest";
import { extractHandler, phase2Instruction, PHASE1_INSTRUCTION, SHARED_SYSTEM } from "../../src/server/extractHandler";
import type { AnthropicLike, CreateParams } from "../../src/server/extractHandler";

// 有効な最小PDF(base64)。デコード可能でサイズが小さいもの。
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

describe("extractHandler バリデーション", () => {
  it("body が object でない → 400", async () => {
    const client = makeClient([]);
    const res = await extractHandler("not-an-object", { client });
    expect(res.status).toBe(400);
    expect(client.messages.create).not.toHaveBeenCalled();
  });

  it("pdf 欠落 → 400", async () => {
    const client = makeClient([]);
    const res = await extractHandler({ filename: "a.pdf" }, { client });
    expect(res.status).toBe(400);
    expect(client.messages.create).not.toHaveBeenCalled();
  });

  it("base64 不正 → 400", async () => {
    const client = makeClient([]);
    const res = await extractHandler({ pdf: "@@@not base64@@@" }, { client });
    expect(res.status).toBe(400);
    expect(client.messages.create).not.toHaveBeenCalled();
  });

  it("デコード後 3MB 超 → 413", async () => {
    const big = Buffer.alloc(3 * 1024 * 1024 + 1, 0x41).toString("base64");
    const client = makeClient([]);
    const res = await extractHandler({ pdf: big }, { client });
    expect(res.status).toBe(413);
    expect(client.messages.create).not.toHaveBeenCalled();
  });
});

describe("extractHandler 2フェーズフロー", () => {
  it("phase1 → N並列 phase2 → 結合して 200", async () => {
    const client = makeClient([outline, section1, section2]);
    const res = await extractHandler({ pdf: TINY_PDF_BASE64 }, { client });
    expect(res.status).toBe(200);
    const json = res.json as { extraction: import("../../src/model/schema").ExtractionResult };
    const ex = json.extraction;
    expect(ex.meta.title).toBe("テスト");
    expect(ex.sections.map((s) => s.label)).toEqual(["一", "二"]);
    // フェーズ1(1回) + 大問2つ(2回) = 3回
    expect(client.messages.create).toHaveBeenCalledTimes(3);
    // 省略フィールドが正規化されている
    const af = ex.sections[0].questions[0].answerField!;
    expect(af.answerCount).toBe(1);
    expect(af.kanten).toBeNull();
    expect(ex.sections[1].questions[0].answerField!.confidence).toBe(0.6);
  });

  it("フェーズ2は sections の順序で結合される(並列でも順序保持)", async () => {
    // 応答順を入れ替えても、要求した大問の順序で結合されること
    const s1 = JSON.stringify({ label: "一", questions: [] });
    const s2 = JSON.stringify({ label: "二", questions: [] });
    const client = makeClient([outline, s1, s2]);
    const res = await extractHandler({ pdf: TINY_PDF_BASE64 }, { client });
    expect(res.status).toBe(200);
    const ex = (res.json as { extraction: import("../../src/model/schema").ExtractionResult }).extraction;
    expect(ex.sections.map((s) => s.label)).toEqual(["一", "二"]);
  });

  it("PDF document ブロックとシステムプロンプトに cache_control が付く / モデルID が Sonnet 4.6", async () => {
    const client = makeClient([outline, section1, section2]);
    await extractHandler({ pdf: TINY_PDF_BASE64 }, { client });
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
});

describe("extractHandler usage 集約", () => {
  it("200応答に コール毎の usage 配列が集約される(cache_read 実証用)", async () => {
    const usages = [
      { input_tokens: 100, cache_creation_input_tokens: 90, cache_read_input_tokens: 0, output_tokens: 20 },
      { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 90, output_tokens: 30 },
      { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 90, output_tokens: 40 },
    ];
    const client = makeClientWithUsage([outline, section1, section2], usages);
    const res = await extractHandler({ pdf: TINY_PDF_BASE64 }, { client });
    expect(res.status).toBe(200);
    const json = res.json as {
      extraction: import("../../src/model/schema").ExtractionResult;
      usage: Array<{
        stage: string;
        input_tokens: number;
        cache_creation_input_tokens: number;
        cache_read_input_tokens: number;
        output_tokens: number;
      }>;
    };
    expect(json.usage).toHaveLength(3);
    // stage が付与される(phase1 + phase2 大問一/二)
    expect(json.usage[0].stage).toBe("phase1");
    expect(json.usage.map((u) => u.stage)).toEqual(["phase1", "phase2(大問一)", "phase2(大問二)"]);
    // cache_read が phase2 で立っている(本番で caching が効く実証の型)
    const totalCacheRead = json.usage.reduce((a, u) => a + u.cache_read_input_tokens, 0);
    expect(totalCacheRead).toBe(180);
    expect(json.usage[0].output_tokens).toBe(20);
  });

  it("usage が応答に無い場合でも 0 で埋めて 200(欠損に強い)", async () => {
    const client = makeClient([outline, section1, section2]);
    const res = await extractHandler({ pdf: TINY_PDF_BASE64 }, { client });
    expect(res.status).toBe(200);
    const json = res.json as { usage: Array<{ input_tokens: number; cache_read_input_tokens: number }> };
    expect(json.usage).toHaveLength(3);
    for (const u of json.usage) {
      expect(u.input_tokens).toBe(0);
      expect(u.cache_read_input_tokens).toBe(0);
    }
  });
});

describe("extractHandler prompt caching のプレフィックス共有構造", () => {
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
    const res = await extractHandler({ pdf: TINY_PDF_BASE64 }, { client });
    expect(res.status).toBe(200);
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

describe("extractHandler 寛容パース", () => {
  it("コードフェンス付き応答を除去してパースする", async () => {
    const fenced = "```json\n" + outline + "\n```";
    const client = makeClient([fenced, section1, section2]);
    const res = await extractHandler({ pdf: TINY_PDF_BASE64 }, { client });
    expect(res.status).toBe(200);
  });

  it("前後の説明テキスト付き応答から JSON を抽出する", async () => {
    const noisy = "以下が結果です:\n" + section1 + "\n以上です。";
    const client = makeClient([outline, noisy, section2]);
    const res = await extractHandler({ pdf: TINY_PDF_BASE64 }, { client });
    expect(res.status).toBe(200);
    const ex = (res.json as { extraction: import("../../src/model/schema").ExtractionResult }).extraction;
    expect(ex.sections[0].questions).toHaveLength(1);
  });
});

describe("extractHandler パース失敗時のリトライ", () => {
  it("フェーズ1がJSONでない → 1回リトライして成功すれば 200", async () => {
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
    const res = await extractHandler({ pdf: TINY_PDF_BASE64 }, { client });
    expect(res.status).toBe(200);
  });

  it("リトライしても JSON でない → 500 + サーバーログに失敗理由(応答の先頭断片)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const client = makeClient(["これはJSONではありません"]);
      const res = await extractHandler({ pdf: TINY_PDF_BASE64 }, { client });
      expect(res.status).toBe(500);
      expect(res.json).toEqual({ error: "抽出に失敗しました" });
      // パース失敗の詳細(直近応答の断片)がログされている
      const logged = errorSpy.mock.calls.flat().map(String).join(" ");
      expect(logged).toContain("これはJSONではありません");
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("クライアントが例外を投げる → 500 + サーバーログに例外を記録", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const client: AnthropicLike = {
        messages: {
          create: vi.fn(async () => {
            throw new Error("upstream boom");
          }),
        },
      };
      const res = await extractHandler({ pdf: TINY_PDF_BASE64 }, { client });
      expect(res.status).toBe(500);
      const logged = errorSpy.mock.calls.flat().map(String).join(" ");
      expect(logged).toContain("upstream boom");
    } finally {
      errorSpy.mockRestore();
    }
  });
});

describe("extractHandler 大問ラベル重複(作問側の番号被り)", () => {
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
    const res = await extractHandler({ pdf: TINY_PDF_BASE64 }, { client });
    expect(res.status).toBe(200);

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
    const ex = (res.json as { extraction: import("../../src/model/schema").ExtractionResult }).extraction;
    expect(ex.sections.map((s) => s.label)).toEqual(["一", "五", "五"]);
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
