// 抽出ストラテジ(案A: 粗粒度Strategy)。
// Extractor は「PDF(base64) → パース済み meta/sections + usage」の全体を請け負い、
// コール構成(2フェーズ/1コール)・プロンプトの物理配置(キャッシュ境界・ブロック順序)・
// リトライは各実装の責務とする。extractHandler は検証と normalize だけを行う。
//
// - AnthropicExtractor: Sonnet 4.6 × 2フェーズ(従来動作の移設。挙動不変)
// - GeminiExtractor   : gemini-3.6-flash × 1コール(2026-08 検証: case01 総合96%/再現率100%、
//   2フェーズはコール毎に思考トークンが乗り高コストかつ低精度だったため1コール固定)
// 相対importの .js 拡張子は Vercel の素のESM解決のため必須(api/extract.ts のコメント参照)
import { ExtractError } from "./extractError.js";
import {
  SHARED_SYSTEM,
  PHASE1_INSTRUCTION,
  SINGLE_CALL_INSTRUCTION,
  phase2Instruction,
  lenientParse,
} from "./prompts.js";

// ── 共通型 ──────────────────────────────────────────────
// 200応答に含めるコール毎の usage(caching が本番で効いている実証に使う)。
export interface CallUsage {
  stage: string;
  input_tokens: number;
  cache_creation_input_tokens: number;
  cache_read_input_tokens: number;
  output_tokens: number;
}

/** Extractor の戻り値。normalize 前の生パース結果と usage。 */
export interface ExtractOutcome {
  meta: unknown;
  sections: unknown[];
  usage: CallUsage[];
}

/** 抽出ストラテジ。実装がコール構成・リトライ・キー検証(呼出時)まで請け負う。 */
export interface Extractor {
  /** どのプロバイダ・どのモデルで抽出したかを名乗る(200応答に載せ、コストの実測に使う)。 */
  readonly provider: string;
  readonly model: string;
  extract(pdfBase64: string): Promise<ExtractOutcome>;
}

// ── Anthropic クライアントの最小注入インタフェース ──────────────────
// テストはこの形のモックで完結する(実 SDK は @anthropic-ai/sdk の
// client.messages.create がこの形に構造的に適合する)。
export interface CreateParams {
  model: string;
  max_tokens: number;
  system: Array<{ type: "text"; text: string; cache_control?: { type: "ephemeral" } }>;
  messages: Array<{ role: "user"; content: unknown }>;
}
export interface MessageResponse {
  content: Array<{ type: string; text?: string }>;
  // 実SDKの Usage(cache_read_input_tokens 等)に構造的適合。
  // 一部フィールドは null になりうるため寛容に受ける。
  usage?: {
    input_tokens?: number;
    cache_creation_input_tokens?: number | null;
    cache_read_input_tokens?: number | null;
    output_tokens?: number;
  };
}
export interface AnthropicLike {
  messages: { create(params: CreateParams): Promise<MessageResponse> };
}

// ── AnthropicExtractor(Sonnet 4.6 × 2フェーズ)─────────────────────
// claude-api リファレンス(node_modules の .d.ts)で確認した確定値:
//   モデルID     : "claude-sonnet-4-6"(検証機の Sonnet 4.6。日付サフィックス無し)
//   PDFブロック  : { type:"document", source:{ type:"base64", media_type:"application/pdf", data } }
//   caching      : cache_control:{ type:"ephemeral" } を document ブロックと system text に付与
//
// キャッシュはレンダリング順 tools→system→messages の左から右のプレフィックス一致。
// したがって全コール(phase1 + 全phase2)で
//   system(バイト同一・共通) → PDF document(user content 先頭) → 可変指示(末尾 text)
// の順に固定し、cache_control は system 末尾と document ブロックに置く。
// コール毎に変わる指示は必ずキャッシュ境界より後ろに置く。
const ANTHROPIC_MODEL_ID = "claude-sonnet-4-6";
const ANTHROPIC_MAX_TOKENS = 8000;

function pdfDocumentBlock(pdfBase64: string) {
  return {
    type: "document" as const,
    source: {
      type: "base64" as const,
      media_type: "application/pdf" as const,
      data: pdfBase64,
    },
    cache_control: { type: "ephemeral" as const },
  };
}

function textResponse(res: MessageResponse): string {
  return res.content
    .filter((b) => b.type === "text" && typeof b.text === "string")
    .map((b) => b.text as string)
    .join("");
}

/** 応答の usage を CallUsage に正規化(欠損・null は 0 で埋める)。 */
function toCallUsage(stage: string, res: MessageResponse): CallUsage {
  const u = res.usage ?? {};
  return {
    stage,
    input_tokens: u.input_tokens ?? 0,
    cache_creation_input_tokens: u.cache_creation_input_tokens ?? 0,
    cache_read_input_tokens: u.cache_read_input_tokens ?? 0,
    output_tokens: u.output_tokens ?? 0,
  };
}

interface OutlineSection {
  label: string;
  passageType: string | null;
}

export class AnthropicExtractor implements Extractor {
  readonly provider = "anthropic" as const;
  readonly model = ANTHROPIC_MODEL_ID;
  private readonly client: AnthropicLike;

  constructor(client: AnthropicLike) {
    this.client = client;
  }

  /**
   * 1コール実行し、寛容パース失敗なら1回だけリトライする。
   * プレフィックス共有のため system は常に SHARED_SYSTEM、
   * コール毎に変わる指示はキャッシュ境界(document ブロック)の後ろの text に置く。
   * パース済み結果とともに、そのコールの usage(最後の成功応答)を返す。
   */
  private async callParsed(
    stage: string,
    instruction: string,
    pdfBase64: string,
  ): Promise<{ parsed: unknown; usage: CallUsage }> {
    const params: CreateParams = {
      model: ANTHROPIC_MODEL_ID,
      max_tokens: ANTHROPIC_MAX_TOKENS,
      system: [
        { type: "text", text: SHARED_SYSTEM, cache_control: { type: "ephemeral" } },
      ],
      messages: [
        {
          role: "user",
          content: [
            pdfDocumentBlock(pdfBase64),
            { type: "text", text: instruction },
          ],
        },
      ],
    };
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const res = await this.client.messages.create(params);
      const text = textResponse(res);
      const parsed = lenientParse(text);
      if (parsed !== null) return { parsed, usage: toCallUsage(stage, res) };
      // PDF本体・APIキーはログに出さない。応答の先頭断片のみ。
      console.error(
        `extract: ${stage} のモデル応答がJSONとしてパース不能(attempt ${attempt}/2): ${text.slice(0, 200)}`,
      );
    }
    throw new ExtractError("parse", `${stage}: model response was not parseable JSON after retry`);
  }

  async extract(pdfBase64: string): Promise<ExtractOutcome> {
    // ── フェーズ1: アウトライン ──────────────────────
    const phase1 = await this.callParsed("phase1", PHASE1_INSTRUCTION, pdfBase64);
    const outlineRaw = phase1.parsed;
    const outline = outlineRaw as { sections?: unknown };
    const outlineSections = (Array.isArray(outline.sections) ? outline.sections : []).map(
      (s): OutlineSection => {
        const rec = s && typeof s === "object" ? (s as Record<string, unknown>) : {};
        return {
          label: typeof rec.label === "string" ? rec.label : "",
          passageType: typeof rec.passageType === "string" ? rec.passageType : null,
        };
      },
    );
    const outlineLabels = outlineSections.map((s) => s.label);

    // ── フェーズ2: 大問ごとに並列(Promise.all)────────
    // phase1 の応答完了後なのでキャッシュ(system + PDF)は書き込み済み。
    // 並列の phase2 群はプレフィックスを読み取りで再利用できる。
    // ラベル重複時も「出現順N番目」で一意に対象を指定する(phase2Instruction)。
    const phase2 = await Promise.all(
      outlineSections.map((s, index) =>
        this.callParsed(
          `phase2(大問${s.label})`,
          phase2Instruction({
            label: s.label,
            passageType: s.passageType,
            index,
            labels: outlineLabels,
          }),
          pdfBase64,
        ),
      ),
    );

    // meta はフェーズ1由来、sections はフェーズ2由来。
    // Promise.all は入力順を保つのでフェーズ1の大問順で結合される。
    return {
      meta: (outlineRaw as { meta?: unknown }).meta,
      sections: phase2.map((r) => r.parsed),
      usage: [phase1.usage, ...phase2.map((r) => r.usage)],
    };
  }
}

// ── GeminiExtractor(gemini-3.6-flash × 1コール)──────────────────────
// 2026-08 の検証(eval/experiments/case01-api-gemini-3.6-flash-*)より:
// - 1コール(全大問一括)が2フェーズより高精度かつ低コスト(思考トークンがコール毎に乗るため)
// - responseMimeType: "application/json" は必須(素の出力では区切りカンマ欠けの構文エラーが出た)
// - media_resolution は low でも case01 品質は落ちないが、スキャンPDF(埋め込みテキスト無し)への
//   頑健性を見て既定 medium。EXTRACT_MEDIA_RESOLUTION で上書き可
export const GEMINI_MODEL_ID = "gemini-3.6-flash";
const GEMINI_MAX_OUTPUT_TOKENS = 65536;
const MEDIA_RESOLUTION_ENUM: Record<string, string> = {
  low: "MEDIA_RESOLUTION_LOW",
  medium: "MEDIA_RESOLUTION_MEDIUM",
  high: "MEDIA_RESOLUTION_HIGH",
};

interface GeminiUsageMetadata {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  cachedContentTokenCount?: number;
}
interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    finishReason?: string;
  }>;
  usageMetadata?: GeminiUsageMetadata;
}

export interface GeminiExtractorOptions {
  apiKey: string | undefined;
  model?: string;
  mediaResolution?: string; // "low" | "medium" | "high"
  fetchFn?: typeof fetch; // テスト注入用
}

export class GeminiExtractor implements Extractor {
  readonly provider = "gemini" as const;
  readonly model: string;
  private readonly apiKey: string | undefined;
  private readonly mediaResolution: string;
  private readonly fetchFn: typeof fetch;

  constructor(opts: GeminiExtractorOptions) {
    this.apiKey = opts.apiKey;
    this.model = opts.model ?? GEMINI_MODEL_ID;
    const res = opts.mediaResolution ?? "medium";
    if (!MEDIA_RESOLUTION_ENUM[res]) {
      throw new ExtractError("config", `EXTRACT_MEDIA_RESOLUTION が不正です: ${res}(low|medium|high)`);
    }
    this.mediaResolution = MEDIA_RESOLUTION_ENUM[res];
    this.fetchFn = opts.fetchFn ?? fetch;
  }

  private async generate(
    instruction: string,
    pdfBase64: string,
  ): Promise<{ text: string; usage: GeminiUsageMetadata; finishReason: string | undefined }> {
    // キー検証は呼出時(リクエスト検証 400/413 がキー未設定 500 より先というAPI契約を保つ)
    if (!this.apiKey) throw new ExtractError("config", "GEMINI_API_KEY が未設定です");
    const body = {
      systemInstruction: { parts: [{ text: SHARED_SYSTEM }] },
      contents: [
        {
          role: "user",
          parts: [
            // PDF を先頭・可変指示を後ろに置く(implicit caching のプレフィックス安定化)
            { inlineData: { mimeType: "application/pdf", data: pdfBase64 } },
            { text: instruction },
          ],
        },
      ],
      generationConfig: {
        maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS,
        mediaResolution: this.mediaResolution,
        // JSONモード必須: 素の出力では長い一括JSONで構文エラー(カンマ欠け)が発生した
        responseMimeType: "application/json",
      },
    };
    const res = await this.fetchFn(
      `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": this.apiKey },
        body: JSON.stringify(body),
      },
    );
    if (!res.ok) {
      // 応答ボディにキーは含まれないが、念のため先頭断片のみログ対象にする(呼び出し側でログ)
      throw new ExtractError("upstream", `Gemini API error: HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    const data = (await res.json()) as GeminiResponse;
    const candidate = data.candidates?.[0];
    const parts = candidate?.content?.parts ?? [];
    const text = parts
      .filter((p) => !p.thought && typeof p.text === "string")
      .map((p) => p.text)
      .join("");
    return { text, usage: data.usageMetadata ?? {}, finishReason: candidate?.finishReason };
  }

  async extract(pdfBase64: string): Promise<ExtractOutcome> {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const { text, usage, finishReason } = await this.generate(SINGLE_CALL_INSTRUCTION, pdfBase64);
      // 出力が途中で切れた場合、JSON は必ず壊れている。再試行しても同じ長さで
      // 切れるだけなので、ここで打ち切る(1回 20〜50 秒 + 課金を無駄にしない)。
      // 「パースできなかった」と混ざると原因追跡が難しくなるため、切れは切れとして記録する。
      if (finishReason && finishReason !== "STOP") {
        const detail = `finishReason=${finishReason} 出力=${(usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0)}/${GEMINI_MAX_OUTPUT_TOKENS}トークン`;
        console.error(`extract: モデル応答が正常終了しませんでした(${detail})`);
        throw new ExtractError("parse", `single: ${detail}`);
      }
      const parsed = lenientParse(text) as { meta?: unknown; sections?: unknown } | null;
      if (parsed !== null) {
        // 思考トークンは出力側課金なので output_tokens に合算する。
        // cachedContentTokenCount は implicit caching のヒット量(コスト実証用)。
        const callUsage: CallUsage = {
          stage: "single",
          input_tokens: usage.promptTokenCount ?? 0,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: usage.cachedContentTokenCount ?? 0,
          output_tokens: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0),
        };
        return {
          meta: parsed.meta,
          sections: Array.isArray(parsed.sections) ? parsed.sections : [],
          usage: [callUsage],
        };
      }
      console.error(
        `extract: single のモデル応答がJSONとしてパース不能(attempt ${attempt}/2): ${text.slice(0, 200)}`,
      );
    }
    throw new ExtractError("parse", "single: model response was not parseable JSON after retry");
  }
}

// ── ファクトリ(環境変数でストラテジ選択)──────────────────────────
// EXTRACT_PROVIDER        : "anthropic"(既定) | "gemini"
// EXTRACT_MODEL           : モデルIDの上書き(任意)
// EXTRACT_MEDIA_RESOLUTION: gemini の解像度 "low"|"medium"|"high"(既定 medium)
// キーの有無はここでは検証しない(検証 400/413 を先に働かせるため、各実装が呼出時に検証)。
export interface MakeExtractorDeps {
  // Anthropic SDK の生成は呼び出し側(api/extract.ts, vite.config.ts)が注入する。
  // SDK への依存をこのモジュールに持ち込まないため。
  makeAnthropicClient: (apiKey: string) => AnthropicLike;
  fetchFn?: typeof fetch;
}

export function makeExtractor(
  env: Record<string, string | undefined>,
  deps: MakeExtractorDeps,
): Extractor {
  const provider = env.EXTRACT_PROVIDER ?? "anthropic";
  if (provider === "gemini") {
    return new GeminiExtractor({
      apiKey: env.GEMINI_API_KEY,
      model: env.EXTRACT_MODEL,
      mediaResolution: env.EXTRACT_MEDIA_RESOLUTION,
      fetchFn: deps.fetchFn,
    });
  }
  if (provider === "anthropic") {
    // キー未設定を「実際にモデル呼び出しへ到達したとき」だけ表面化させる遅延クライアント。
    // messages.create が呼ばれた時点でキーが無ければ throw し、
    // extractHandler の try/catch が汎用500へ落とす(キー名も値もクライアントには出さない)。
    let real: AnthropicLike | null = null;
    const apiKey = env.ANTHROPIC_API_KEY;
    const lazy: AnthropicLike = {
      messages: {
        create(params) {
          if (!apiKey) {
            // サーバーログにはキー名のみ。値は保持していないため漏洩の余地は無い。
            throw new ExtractError("config", "ANTHROPIC_API_KEY が未設定です");
          }
          if (!real) real = deps.makeAnthropicClient(apiKey);
          return real.messages.create(params);
        },
      },
    };
    return new AnthropicExtractor(lazy);
  }
  // 不正な設定は呼出時に表面化させる(リクエスト検証 400/413 を先に働かせる)。
  // extract が必ず throw するので provider / model が 200 応答に載ることはない。
  return {
    provider,
    model: "",
    async extract() {
      throw new ExtractError("config", `EXTRACT_PROVIDER が不正です: ${provider}(anthropic|gemini)`);
    },
  };
}
