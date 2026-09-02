## 1. エンジン・字サイズ

- [x] 1.1 `src/engine/scale.ts`: 線幅 0 の `xlsxScale(cellSizeMm)`(コメントに「Excel の罫線は幅ゼロ。位相ずれを出さないため」)
- [x] 1.2 `src/render/textSize.ts`(新規): `fontSizeUnits(item)` と `advanceEm` を `SheetView` から切り出し、`SheetView` はそれを使う(挙動は変えない)

## 2. グリッド写像(React / ExcelJS 非依存)

- [x] 2.1 `tests/render/xlsxGrid.test.ts`: 手計算できる最小 doc(choice 2 マス)で境界・罫線の所有・結合セルの位置を検証。case01 で「solid 線分はすべて罫線になる」「文字矩形の重なり(dropped)が 0」「マス寸の列・ラベル帯の行が最頻」「配点はラベルの右端の別セル」「はみ出しも境界に含む」「模範解答はマス 1 つぶんの結合セル」
- [x] 2.2 `src/render/xlsx/grid.ts`: `buildGrid(layout, cell): XlsxGrid`(境界候補の収集 → tol=0.2mm のクラスタリングと代表値 → 罫線・塗り → 結合セルと文字 → 配点セルの切り出し → 重なりの検出)

## 3. ワークブック

- [x] 3.1 `tests/render/xlsxWorkbook.test.ts`: `buildXlsx(doc, config, { showAnswers })` の出力を ExcelJS で読み戻し、行高の合計が紙面高に一致・列幅の合計が紙幅(はみ出し込み)に一致・結合セル数・縦書きセルのフォント名と回転・点線罫線・塗り・印刷設定(B4 / 横 / 余白 / 100% / 印刷範囲 / 目盛線なし)・模範解答の文字と色・生徒用では入らない・A4/A3 の用紙コードを検証
- [x] 3.2 `src/render/xlsx/workbook.ts`: グリッド → ExcelJS(列幅の累積丸め・行高・罫線・塗り・フォント・寄せ・印刷設定)。ExcelJS の Buffer を返す

## 4. エディタと記録

- [x] 4.1 `src/metrics/events.ts`: `export_xlsx`(props は `PrintProps`、許可キーは `print` と共有)。`tests/metrics/logEvent.test.ts` に許可キーの検証を足す
- [x] 4.2 `supabase/migrations/0004_usage_events_export_xlsx.sql`: `event` の CHECK 制約を差し替えて `export_xlsx` を許す。`docs/deploy.md` に行を追加
- [x] 4.3 `src/editor/Toolbar.tsx`: 「Excel」ボタン(印刷の隣・生成中は「作成中…」で無効)
- [x] 4.4 `src/editor/App.tsx`: `import()` で `workbook` を遅延読込し、Blob → `<a download>` でダウンロード。ファイル名(タイトル + 模範解答なら「(模範解答)」)。失敗はプレビュー上部の赤字。`logEvent("export_xlsx", printProps)`
- [x] 4.5 `vite.config.ts`: `optimizeDeps.include` に `exceljs`(初回の動的 import で開発サーバーが全体再読込しクリックが失われるのを防ぐ)

## 5. 検証と文書

- [x] 5.1 `e2e/excel-export.spec.ts`: エディタで「Excel」を押す → ダウンロードのファイル名 → 保存した中身を ExcelJS で開いて結合セル・罫線・用紙・向きがあること。模範解答側では「(模範解答)」付き
- [x] 5.2 `CLAUDE.md`: ディレクトリ(`src/render/xlsx/`・`textSize.ts`)と「Excel出力の方針」を追記
- [x] 5.3 `npm run typecheck` / `npm run lint` / `npm test`(387 件)/ `npm run build`(workbook は別チャンク 934KB)/ `npm run e2e`(63 件)を通した
