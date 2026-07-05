import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { SheetView } from './render/SheetView'
import { buildCase01 } from './render/fixture'

const fixture = new URLSearchParams(location.search).get('fixture')

const root = createRoot(document.getElementById('root')!)

if (fixture === 'case01') {
  const { scale, layout } = buildCase01()
  root.render(
    <StrictMode>
      <SheetView layout={layout} line={scale.line} />
    </StrictMode>,
  )
} else {
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
