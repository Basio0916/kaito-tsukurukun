import Anthropic from "@anthropic-ai/sdk";
// 相対importは .js 拡張子必須: Vercel の Node ESM 実行はバンドルせず素の ESM 解決を行うため、
// 拡張子なしだと ERR_MODULE_NOT_FOUND になる(TS/Vite は .js 指定を .ts に読み替える)。
import { extractHandler } from "../src/server/extractHandler.js";
import { makeExtractor, type AnthropicLike } from "../src/server/extractors.js";
import { handleExtractRequest } from "../src/server/vercelAdapter.js";

// Vercel Node 関数(@vercel/node)。型パッケージを持ち込まず、使う分だけ構造的に受ける。
// req.body は Vercel が Content-Type: application/json のとき自動でパース済み。
// リクエストボディ上限は約4.5MB。3MB PDF の base64(約4MB)+JSON は上限内(extractHandler が3MBで413)。
interface VercelRequestLike {
  method?: string;
  body?: unknown;
}
interface VercelResponseLike {
  status(code: number): VercelResponseLike;
  json(body: object): void;
}

export default async function handler(
  req: VercelRequestLike,
  res: VercelResponseLike,
): Promise<void> {
  // プロバイダは EXTRACT_PROVIDER で切替(anthropic 既定 | gemini)。extractors.ts 参照。
  const extractor = makeExtractor(process.env, {
    // 実SDKの messages.create は AnthropicLike に構造的適合するが、SDK側の content 型が
    // CreateParams(content:unknown)より狭くTSが反変で弾くため、注入境界でキャストする。
    makeAnthropicClient: (apiKey): AnthropicLike => new Anthropic({ apiKey }) as unknown as AnthropicLike,
  });
  const result = await handleExtractRequest({
    method: req.method,
    body: req.body,
    extractor,
    extractHandler,
  });
  res.status(result.status).json(result.json);
}
