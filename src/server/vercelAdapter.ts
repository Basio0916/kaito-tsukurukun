import type { Extractor } from "./extractors.js";

// extractHandler と同じ戻り値形。ラッパーはこの形に統一して各実行環境へ返す。
export interface HandlerResult {
  status: number;
  json: object;
}

type ExtractHandler = (
  body: unknown,
  deps: { extractor: Extractor },
) => Promise<HandlerResult>;

export interface HandleExtractArgs {
  method: string | undefined;
  body: unknown;
  // makeExtractor(extractors.ts)で構築したストラテジ。キー未設定の検証は
  // ストラテジ側が「実際にモデル呼び出しへ到達したとき」に行う(API契約:
  // 不正リクエストは 400/413 が優先、キー未設定は 500)。
  extractor: Extractor;
  extractHandler: ExtractHandler;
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
  const { method, body, extractor, extractHandler } = args;

  if (method !== "POST") {
    return { status: 405, json: { error: "Method Not Allowed" } };
  }

  return extractHandler(body, { extractor });
}
