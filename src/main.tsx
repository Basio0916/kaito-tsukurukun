import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './editor/App.tsx'
import { SheetView } from './render/SheetView'
import { buildCase01 } from './render/fixture'

const fixture = new URLSearchParams(location.search).get('fixture')

const root = createRoot(document.getElementById('root')!)

if (fixture === 'case01') {
  const { scale, layout } = buildCase01()
  // case01 は B4 を左へはみ出す(縦書き右→左詰め)。fullPage 撮影で左のはみ出し列が
  // クリップされないよう、#sheet を左から余白ぶん右へ寄せる(ink-check はページ座標を
  // #sheet の右端基準で解決するため、右寄せしても座標整合は保たれる)。
  root.render(
    <StrictMode>
      <div style={{ paddingLeft: 200 }}>
        <SheetView layout={layout} line={scale.line} />
      </div>
    </StrictMode>,
  )
} else {
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
