## 1. Spike(合否判定)

- [x] 1.1 `pdf-lib` + `fontkit` と候補フォント(Noto Serif JP Regular)で、case01 の `SheetLayout`(生徒用・模範解答入り)を 1 ページの PDF にする最小版を作る(線・点線・網掛け・全 kind の文字)。字種を絞る必要があればフォントの作り方も試す
- [x] 1.2 design.md「Spike の合格基準」の 1〜5 で判定する(2 は `print-ink-check` の照合を生成 PDF に向ける、3 は印刷経路の PDF と並べた画像、5 は Acrobat Reader の実際のサイズで印刷して定規で測る)。フォントのライセンス・eval データの字の収録・`vert` の字形も確かめる
- [x] 1.3 結果(合否・フォントの選定・転送量・生成時間・気づいた差)を design.md の同じ節に追記する。不合格なら以降に進まず、結果を報告して案A(印刷ダイアログへの導線と案内)に切り替えるかを判断してもらう

## 2. 共有規則の切り出し

- [x] 2.1 `src/render/ink.ts`(新規): インクの色・点線の色と刻み・網掛けの色を `SvgInk` から切り出し、`SheetView` はそれを使う(挙動は変えない。既存の ink-check / 単体テストがそのまま通ること)

## 3. PDF の描画層(React 非依存)

- [x] 3.1 `tests/render/pdfCoords.test.ts`: エンジン矩形 → PDF 矩形(pt・左下原点)の変換を、A4 / B4 / A3 と 8mm 余白で手計算と照合する
- [x] 3.2 `src/render/pdf/coords.ts`: 座標変換の純関数(design Decision 2)
- [x] 3.3 `tests/render/pdfText.test.ts`: 文字の置き方の性質を検証する(横書きの寄せ・印字の中央配置・タイトルの半角英数の回転・氏名欄の字間と全角スペース・自由枠の行送りが `fitBoxEm` の格子と一致し改行で次の行へ移る・縦書きで `vert` の字形に置き換わる)
- [x] 3.4 `src/render/pdf/text.ts`: fontkit の `layout` で字形を並べ、kind ごとの置き方(design Decision 6)で字形ごとの位置・大きさ・回転を出す。字形の輪郭のキャッシュ
- [x] 3.5 `tests/render/pdfDocument.test.ts`: `buildPdf(doc, config, { showAnswers, fontBytes })` の `bytes` を `pdf-lib` で読み戻し、1 ページ・用紙寸法(A4 / B4 / A3)・ViewerPreferences の PrintScaling が None であることを検証する
- [x] 3.6 `src/render/pdf/document.ts`: `printScale` で `layoutSheet` → 網掛け → 実線 → 点線 → 文字(氏名欄・自由枠はクリップ)の順に描き(網掛けと実線はそれぞれ全矩形を 1 つのパスに入れて 1 回で塗る。design Decision 3)、ViewerPreferences を設定して `{ bytes, missing }`(欠け字の一覧)を返す
- [x] 3.7 `public/fonts/` に選定したフォントを置き、ライセンス文を同梱する(字種を絞る場合は `scripts/` に生成スクリプトを置き、再生成の手順をコメントに書く)

## 4. エディタと記録

- [x] 4.1 `src/metrics/events.ts`: `export_pdf`(props は `PrintProps`、許可キーは `print` と共有)。`tests/metrics/logEvent.test.ts` に許可キーの検証を足す
- [x] 4.2 `supabase/migrations/0005_usage_events_export_pdf.sql`: `event` の CHECK 制約を差し替えて `export_pdf` を許す。`docs/deploy.md` に行を追加
- [x] 4.3 `src/editor/Toolbar.tsx`: 「PDF」ボタン(Excel の隣・生成中は「作成中…」で無効・ツールチップで実際のサイズでの印刷を案内)
- [x] 4.4 `src/editor/App.tsx`: `import()` で PDF の描画層を遅延読込し、Blob → `<a download>` で保存。ファイル名(タイトル + 模範解答なら「(模範解答)」)。失敗はプレビュー上部の赤字。`logEvent("export_pdf", printProps)`
- [x] 4.5 `vite.config.ts`: 必要なら `optimizeDeps.include` に `pdf-lib` / `@pdf-lib/fontkit` を足す(初回の動的 import で開発サーバーが全体を再読込しクリックが失われるのを防ぐ)

## 5. 検証と文書

- [x] 5.1 `e2e/pdf-export.spec.ts`: エディタで「PDF」を押す → ダウンロードのファイル名 → 1 ページ・用紙寸法 → sips でラスタ化して全実線のインク照合(`print-ink-check` の照合処理を共有ヘルパに切り出して使う)。模範解答側では「(模範解答)」付き。フォントを取得できないときは失敗を表示し、他のボタンは使え、押し直せば保存できること(spec「生成に失敗する」)
- [x] 5.2 `CLAUDE.md`: ディレクトリ(`src/render/pdf/`・`ink.ts`・`public/fonts/`)と「PDF出力の方針」(ブラウザ印刷と PDF 出力の 2 本立て、字面の差は許容)を更新する
- [x] 5.3 `npm run typecheck` / `npm run lint` / `npm test`(406 件)/ `npm run build`(PDF の描画層は別チャンク 782KB・gzip 327KB、フォントは `dist/fonts/` に 2.85MB。本体チャンクの増分は 1.3KB)/ `npm run e2e`(65 件)を通した。本番ビルド(`vite preview`)に対しても `e2e/pdf-export.spec.ts` を流し、fontkit の CJS 依存を含む本番チャンクで PDF が作れることを確認(初回 0.26 秒・2 回目 0.14 秒)
