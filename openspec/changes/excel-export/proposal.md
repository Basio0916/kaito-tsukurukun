## Why

先生の中には「つくるくんで作った紙面を Excel で細かく直したい」「学校の環境ではつくるくんが使えず、Excel なら配って修正できる」という人がいる。お手本の `eval/case01/teacher-made.pdf` も Excel 2016 製で、国語の解答用紙を Excel 方眼紙で手作りする文化が現場にある。いまの出力はブラウザ印刷(PDF)だけなので、紙面を Excel に持ち出す道がない。2026-09-03 の spike で、レイアウトエンジンの出力(線分・文字・網掛け)をそのまま Excel のセル境界へ写せること、Windows の Excel で開いて印刷できることを確認した。

## What Changes

- **エディタに「Excel」ボタンを置く**: 印刷ボタンの隣。押すと表示中の紙面(生徒用 / 模範解答)を `.xlsx` としてダウンロードする。ファイル名はテストのタイトル(模範解答側は「(模範解答)」付き)。
- **紙面を Excel のセル境界に写す**: 線分の位置と文字矩形の端をそのまま列境界・行境界にした不等間隔グリッドを作り、線分はセルの罫線、文字は結合セル、網掛けはセルの塗りにする。マス 1 つが Excel の 1 セルになり、先生が Excel 上で罫線や文字を直せる。
- **線幅 0 で組む**: Excel の罫線は幅を持たないので、エンジンを線幅 0 の Scale で走らせる。マスは 10mm ちょうどの格子に載り、列ごとの位相ずれ(線幅ぶんの 0.4mm)が出ない。**罫線・網掛け・文字の並びは印刷と同じ**で、見た目の差は線幅と Excel 側のフォント描画だけ。
- **Excel の印刷設定を埋め込む**: 用紙サイズ(A4 / B4 / A3)・横向き・余白 8mm・倍率 100%・印刷範囲。開いてそのまま印刷できる。
- **縦書きは Windows の Excel 向け**: 「@游明朝」+ 90 度回転で本物の縦書きにする(Mac の Excel は対象外)。
- **記録**: `export_xlsx` イベント(印刷と同じ紙面の要約)。

## Capabilities

### New Capabilities
- `excel-export`: 解答用紙を Excel ファイル(.xlsx)として保存する。紙面の構造を Excel のセル・罫線・結合に写し、Excel 上で修正・印刷できるようにする。

### Modified Capabilities
- `usage-metrics`: 記録するイベントに `export_xlsx` を足す(props は `print` と同じ紙面の要約)。

## Impact

- `src/engine/scale.ts`: 線幅 0 の `xlsxScale`。
- `src/render/textSize.ts`(新規): 画面と Excel で同じ字サイズを使うため、`SheetView` の字サイズ規則を切り出す。
- `src/render/xlsx/grid.ts`(新規・React / ExcelJS 非依存): `SheetLayout` → 不等間隔グリッド(境界・セルの罫線と塗り・結合セルと文字)。
- `src/render/xlsx/workbook.ts`(新規): グリッド → ExcelJS のワークブック(列幅・行高・罫線・フォント・縦書き・印刷設定)。`import()` で遅延読込。
- `src/editor/App.tsx` / `Toolbar.tsx`: ボタン・ダウンロード・記録。
- `src/metrics/events.ts` / `supabase/migrations/0004_usage_events_export_xlsx.sql`: イベント追加(`event` の CHECK 制約を広げる)。`docs/deploy.md` に適用手順。
- 依存: `exceljs`(ブラウザ向け UMD ビルドを遅延読込)。
- テスト: `tests/render/xlsxGrid.test.ts`(写像の性質)、`tests/render/xlsxWorkbook.test.ts`(書き出した xlsx を読み戻して検証)、`e2e/excel-export.spec.ts`(ボタン → ダウンロード)。
