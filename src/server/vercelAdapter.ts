import type { AnthropicLike } from "./extractHandler";

// extractHandler と同じ戻り値形。ラッパーはこの形に統一して各実行環境へ返す。
export interface HandlerResult {
  status: number;
  json: object;
}

type ExtractHandler = (
  body: unknown,
  deps: { client: AnthropicLike },
) => Promise<HandlerResult>;

export interface HandleExtractArgs {
  method: string | undefined;
  body: unknown;
  apiKey: string | undefined;
  makeClient: (apiKey: string) => AnthropicLike;
  extractHandler: ExtractHandler;
}

/**
 * APIキー未設定を「実際にモデル呼び出しへ到達したとき」だけ表面化させる遅延クライアント。
 * こうすることで extractHandler のリクエスト検証(pdf欠落→400、3MB超→413)が
 * キーの有無より先に働く(API契約: 不正リクエストは 400/413 が優先、キー未設定は 500)。
 * messages.create が呼ばれた時点でキーが無ければ throw し、
 * extractHandler の try/catch が汎用500へ落とす(キー名も値もクライアントには出さない)。
 */
function lazyClient(apiKey: string | undefined, makeClient: (k: string) => AnthropicLike): AnthropicLike {
  let real: AnthropicLike | null = null;
  return {
    messages: {
      create(params) {
        if (!apiKey) {
          // サーバーログにはキー名のみ。値は保持していないため漏洩の余地は無い。
          throw new Error("ANTHROPIC_API_KEY が未設定です");
        }
        if (!real) real = makeClient(apiKey);
        return real.messages.create(params);
      },
    },
  };
}

/**
 * フレームワーク非依存の /api/extract 結線ロジック。
 * Vercel関数(api/extract.ts)と Viteのdevミドルウェアの双方が、
 * それぞれのHTTPオブジェクトからこの引数を組み立てて呼ぶ薄い共通層。
 *
 * - 非POST → 405(ハンドラに委譲しない)
 * - POST は extractHandler に委譲。リクエスト検証(400/413)はキーの有無より先。
 *   検証を通過した正当なリクエストがモデル呼び出しへ到達した時点でキー未設定なら 500。
 */
export async function handleExtractRequest(args: HandleExtractArgs): Promise<HandlerResult> {
  const { method, body, apiKey, makeClient, extractHandler } = args;

  if (method !== "POST") {
    return { status: 405, json: { error: "Method Not Allowed" } };
  }

  const client = lazyClient(apiKey, makeClient);
  return extractHandler(body, { client });
}
