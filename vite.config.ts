/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type PluginOption } from 'vite'
import react from '@vitejs/plugin-react'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AnthropicLike } from './src/server/extractors'

// serve(dev)モード限定のミドルウェアプラグイン。
// 本番は api/extract.ts(Vercel関数)が担うため、ビルド成果物には一切含めない
// (apply: 'serve' なので build 時はプラグイン自体が無効)。
// dotenv と handler は動的 import にし、build のグラフに乗せない。
function devExtractApi(): PluginOption {
  return {
    name: 'kaito-tsukurukun-dev-extract-api',
    apply: 'serve',
    async configureServer(server) {
      // .env を読む(dotenv は devDependency。本番には持ち込まない)
      const { config } = await import('dotenv')
      config()
      const { extractHandler } = await import('./src/server/extractHandler')
      const { makeExtractor } = await import('./src/server/extractors')
      const { handleExtractRequest } = await import('./src/server/vercelAdapter')
      const Anthropic = (await import('@anthropic-ai/sdk')).default

      server.middlewares.use('/api/extract', (req: IncomingMessage, res: ServerResponse) => {
        const chunks: Buffer[] = []
        req.on('data', (c: Buffer) => chunks.push(c))
        req.on('end', () => {
          void (async () => {
            let body: unknown = undefined
            if (chunks.length > 0) {
              try {
                body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
              } catch {
                body = undefined // 不正JSONは extractHandler 側で400
              }
            }
            // プロバイダは EXTRACT_PROVIDER で切替(anthropic 既定 | gemini)。extractors.ts 参照。
            const extractor = makeExtractor(process.env, {
              // 実SDKは構造的に AnthropicLike へ適合するが content 型の反変で弾かれるため注入境界でキャスト
              makeAnthropicClient: (apiKey: string) => new Anthropic({ apiKey }) as unknown as AnthropicLike,
            })
            const result = await handleExtractRequest({
              method: req.method,
              body,
              extractor,
              extractHandler,
            })
            res.statusCode = result.status
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify(result.json))
          })()
        })
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // 抽出プロバイダ(サーバー側 EXTRACT_PROVIDER と同一の値)をビルド時にクライアントへ埋め込む。
  // PDF送信ダイアログの文言(データ取り扱い)がプロバイダで変わるため(src/editor/App.tsx)。
  // ローカルは .env(loadEnv)、Vercel は環境変数(process.env)から取る。env 変更は再デプロイで
  // ビルドと関数の両方に同時反映されるので、表示と実挙動が食い違わない。
  const fileEnv = loadEnv(mode, process.cwd(), '')
  const provider = process.env.EXTRACT_PROVIDER ?? fileEnv.EXTRACT_PROVIDER ?? 'anthropic'
  // フィードバックに添えるアプリのバージョン。Vercel はビルド時にコミットSHAを渡す。
  const appVersion = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? 'dev'
  return {
    plugins: [react(), devExtractApi()],
    define: {
      __EXTRACT_PROVIDER__: JSON.stringify(provider),
      __APP_VERSION__: JSON.stringify(appVersion),
    },
    // e2e/ は Playwright 専用(npm run e2e)。vitest の対象から除外する
    test: {
      exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**'],
    },
  }
})
