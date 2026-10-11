/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type PluginOption } from 'vite'
import react from '@vitejs/plugin-react'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { fileURLToPath } from 'node:url'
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

// ルーティング(dev / preview)。本番の vercel.json と同じ規則をローカルで再現する:
//   `/`(index.html=紹介ページ)と拡張子つきの静的ファイルはそのまま、
//   それ以外の HTML 要求(`/app` `/tests/:id` `/login` …)は `app.html`(React アプリ)へ。
// Vite 標準の SPA フォールバックは index.html にしか落ちないので自前で書き換える。
// `/api/*` は上の devExtractApi(dev)が受ける。
function appRoutes(): PluginOption {
  const toApp = (req: IncomingMessage) => {
    const url = req.url ?? '/'
    const q = url.indexOf('?')
    const pathname = q === -1 ? url : url.slice(0, q)
    const search = q === -1 ? '' : url.slice(q)
    if (pathname === '/' || pathname.startsWith('/api/') || pathname.startsWith('/@')) return
    if (/\.[a-z0-9]+$/i.test(pathname)) return // 静的ファイル・モジュール
    if (!(req.headers.accept ?? '').includes('text/html')) return
    req.url = '/app.html' + search
  }
  return {
    name: 'kaito-tsukurukun-app-routes',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        toApp(req)
        next()
      })
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, _res, next) => {
        toApp(req)
        next()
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
    plugins: [react(), devExtractApi(), appRoutes()],
    // exceljs / pdf-lib / fontkit は Excel・PDF 出力時に import() で初めて読む。開発サーバーが
    // 初回の動的 import で依存最適化→全体再読込を起こすと、押した「Excel」「PDF」のクリックが
    // 失われる(e2e が初回だけ落ちる)ので、起動時に事前バンドルしておく。
    optimizeDeps: { include: ['exceljs', 'pdf-lib', 'fontkit'] },
    // 2 エントリ: index.html=紹介ページ(静的本文)、app.html=React アプリ。
    // Vercel はファイルシステム優先で rewrite するため、紹介ページは index.html でなければならない。
    build: {
      rollupOptions: {
        input: {
          index: fileURLToPath(new URL('./index.html', import.meta.url)),
          app: fileURLToPath(new URL('./app.html', import.meta.url)),
        },
      },
    },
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
