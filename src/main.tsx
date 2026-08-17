import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Analytics } from '@vercel/analytics/react'
import './index.css'
import App from './editor/App.tsx'
import LibraryPage from './library/LibraryPage'
import LoginPage from './auth/LoginPage'
import SignupPage from './auth/SignupPage'
import ResetPasswordPage from './auth/ResetPasswordPage'
import LegalPage from './legal/LegalPage'
import { SessionProvider } from './auth/SessionProvider'
import { AppOpened } from './metrics/AppOpened'
import { SheetView } from './render/SheetView'
import { PrintSheet } from './render/PrintSheet'
import { buildCase01 } from './render/fixture'

const params = new URLSearchParams(location.search)
const fixture = params.get('fixture')
const print = params.get('print') === '1'

const root = createRoot(document.getElementById('root')!)

if (fixture === 'case01' && print) {
  // 印刷インク照合(e2e/print-ink-check.spec.ts)用の固定ルート。
  // 編集UIを一切挟まず PrintSheet を直接マウントし、page.pdf() でそのまま紙を出す。
  // .editor-chrome が無いので @media print の display 切替を待たずに常時表示される。
  const { doc, config } = buildCase01()
  root.render(
    <StrictMode>
      <PrintSheet doc={doc} config={config} forceVisible />
    </StrictMode>,
  )
} else if (fixture === 'case01') {
  const { scale, layout, pxPerMm } = buildCase01()
  // F10: 画面も printScale(0.05mm 単位)でレイアウトし、SVGインクを unit→px 変換して
  // 描く(px = unit × 0.05 × pxPerMm、zoom=1 固定)。ink-check は __pxPerMm で同じ変換をする。
  // case01 は B4 を左へはみ出す(縦書き右→左詰め)。fullPage 撮影で左のはみ出し列が
  // クリップされないよう、#sheet を左から余白ぶん右へ寄せる(ink-check はページ座標を
  // #sheet の右端基準で解決するため、右寄せしても座標整合は保たれる)。
  const toPx = (v: number) => `${v * 0.05 * pxPerMm}px`
  // 紙内(x < sheetW)の列だけを右端基準で撮る。はみ出し列は SVG(viewBox=sheetW)が
  // クリップするため、ink-check も off-paper として除外する(印刷と同じ扱い)。
  root.render(
    <StrictMode>
      <div style={{ paddingLeft: 200 }}>
        <SheetView layout={layout} line={scale.line} toUnit={toPx} />
      </div>
    </StrictMode>,
  )
} else {
  // 計測(Vercel Web Analytics と利用イベント)は通常ルートのみ
  // (e2e用の fixture/print ルートには計測を混ぜない)。
  // 本番(Vercel)以外では計測エンドポイントが無いため実質no-op。
  // `/` は紹介ページ(index.html、React 外)。アプリの入口はテスト管理画面(/app)。
  // エディタは個別のテスト(/tests/:id)で開く。この HTML(app.html)は `/` 以外の
  // 全パスに rewrite される(vercel.json / vite.config.ts の appRoutes)。
  root.render(
    <StrictMode>
      <BrowserRouter>
        <SessionProvider>
          <AppOpened />
          <Routes>
            <Route path="/app" element={<LibraryPage />} />
            <Route path="/tests/:id" element={<App />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/terms" element={<LegalPage doc="terms" />} />
            <Route path="/privacy" element={<LegalPage doc="privacy" />} />
            <Route path="*" element={<Navigate to="/app" replace />} />
          </Routes>
        </SessionProvider>
      </BrowserRouter>
      <Analytics />
    </StrictMode>,
  )
}
