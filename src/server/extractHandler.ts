import type { ExtractionResult } from "../model/schema";
// .js 拡張子は Vercel(素のNode ESM)での実行時解決のため必須(api/extract.ts のコメント参照)
import { normalizeExtraction } from "./normalize.js";
import type { CallUsage, Extractor } from "./extractors.js";
import { reasonOf } from "./extractError.js";

// プロンプト・型の再エクスポート(scripts/ と既存テストの import 互換のため)。
// プロンプト正本は prompts.ts、ストラテジ実装は extractors.ts。
export {
  SHARED_SYSTEM,
  PHASE1_INSTRUCTION,
  SINGLE_CALL_INSTRUCTION,
  phase2Instruction,
  lenientParse,
  type Phase2Target,
} from "./prompts.js";
export {
  type AnthropicLike,
  type CreateParams,
  type MessageResponse,
  type CallUsage,
  type Extractor,
  type ExtractOutcome,
} from "./extractors.js";

const MAX_PDF_BYTES = 3 * 1024 * 1024;

const isBase64 = (s: string): boolean =>
  s.length > 0 && s.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(s);

/** base64 文字列のデコード後バイト数(Buffer に依存しない算術)。 */
function base64ByteLength(s: string): number {
  const padding = s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0;
  return (s.length / 4) * 3 - padding;
}

/**
 * /api/extract の本体。リクエスト検証 → Extractor に委譲 → normalize。
 * コール構成(2フェーズ/1コール)やプロバイダ差は Extractor(extractors.ts)の責務。
 * 検証(400/413)はキー未設定(500)より先に働く(Extractor がキーを呼出時に検証するため)。
 */
export async function extractHandler(
  body: unknown,
  deps: { extractor: Extractor },
): Promise<{ status: number; json: object }> {
  // ── バリデーション ──────────────────────────────
  if (!body || typeof body !== "object") {
    return { status: 400, json: { error: "リクエスト形式が不正です" } };
  }
  const pdf = (body as Record<string, unknown>).pdf;
  if (typeof pdf !== "string" || !isBase64(pdf)) {
    return { status: 400, json: { error: "リクエスト形式が不正です" } };
  }
  if (base64ByteLength(pdf) > MAX_PDF_BYTES) {
    return { status: 413, json: { error: "PDFが大きすぎます(上限3MB)" } };
  }

  try {
    const outcome = await deps.extractor.extract(pdf);
    // normalizeExtraction が各 section を補完・完全形に展開する。
    const merged: ExtractionResult = normalizeExtraction({
      meta: outcome.meta,
      sections: outcome.sections,
    });
    // コール毎の usage(cache_read_input_tokens > 0 が本番で caching が効いている実証になる)。
    // provider / model は、どのモデルで何トークン使ったかをクライアント側の計測に残すため
    // (1回あたりの実コストを後から読めるようにする)。鍵や設定値は載せない。
    const usage: CallUsage[] = outcome.usage;
    const { provider, model } = deps.extractor;
    return { status: 200, json: { extraction: merged, usage, provider, model } };
  } catch (err) {
    // 詳細(メッセージ)はサーバーログのみ。クライアントには種別だけを返す
    // (APIキー・PDF本体・モデル出力はログにもレスポンスにも含めない)。
    // 種別を返すのは、先生に伝えるべきことが種別ごとに違うため:
    // 再試行して直るのか、手動作成へ進むべきなのかで、次の行動が変わる。
    const reason = reasonOf(err);
    console.error(`extract: 抽出に失敗しました(reason=${reason}):`, err);
    return { status: 500, json: { error: "抽出に失敗しました", reason } };
  }
}
