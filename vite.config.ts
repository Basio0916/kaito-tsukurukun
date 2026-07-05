/// <reference types="vitest/config" />
import { defineConfig, type PluginOption } from 'vite'
import react from '@vitejs/plugin-react'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AnthropicLike } from './src/server/extractHandler'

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
            const result = await handleExtractRequest({
              method: req.method,
              body,
              apiKey: process.env.ANTHROPIC_API_KEY,
              // 実SDKは構造的に AnthropicLike へ適合するが content 型の反変で弾かれるため注入境界でキャスト
              makeClient: (apiKey: string) => new Anthropic({ apiKey }) as unknown as AnthropicLike,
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
export default defineConfig({
  plugins: [react(), devExtractApi()],
  // e2e/ は Playwright 専用(npm run e2e)。vitest の対象から除外する
  test: {
    exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**'],
  },
})
