## Context

- レイアウトエンジン(`src/engine/layout.ts`)は紙面を `SheetLayout`(`segments`=線分、`texts`=文字矩形、`shades`=網掛け矩形、`regions`)として出す。座標は 0.05mm 単位の整数で、x は右端からの距離(左向きに増加)。描画層(`SheetView` / `PrintSheet`)は置くだけ。
- 線幅は Scale の `line`(印刷 0.4mm)で、線は `[x, x+line]` の帯として位置を持つ。列の高さは piece 境界ごとに `line` を積むので、列によってマスの縦位置が `line` の倍数ぶんずれる。
- 2026-09-03 の spike(`eval/case01` を xlsx 化し Windows Excel で確認)で分かったこと: 線分の端点をそのままグリッド境界にすると、この位相ずれが 0.4mm 幅の細い行(55 本)になる。線幅 0 の Scale で走らせると 5mm 格子(40 列 × 50 行)にきれいに載る。
- Excel の制約: 罫線はセル境界にしか引けず幅を持たない。1 セル 1 テキスト。列幅は文字数単位で整数ピクセルに丸められる(行高はポイントで正確)。縦書きは Windows では「@フォント」+ 90 度回転で正しく出る。
- お手本 `eval/case01/teacher-made.pdf` は Excel 2016 製。

## Goals / Non-Goals

**Goals:**
- 印刷と同じ構造の紙面を `.xlsx` で保存でき、Windows の Excel で開いてそのまま印刷・修正できる。
- 写像(`SheetLayout` → グリッド)は決定的な純関数で、ExcelJS と React に依存しない。テストで性質を固定する。
- 既存の印刷・画面描画には影響を与えない(線幅 0 の Scale は Excel 出力だけが使う)。

**Non-Goals:**
- Excel から つくるくん への読み戻し(往復)。
- Mac の Excel / Numbers / Google スプレッドシートでの縦書き再現。
- 均一方眼への正規化(什器寸法を 5mm 刻みに丸めるなど)。紙面はいまの印刷と同じ寸法のまま写す。
- 線幅 0.4mm の再現(Excel の罫線は thin)。

## Decisions

### 1. エンジンを線幅 0 の Scale で走らせる(`xlsxScale`)
- 決定: `src/engine/scale.ts` に `xlsxScale(cellSizeMm) = make(20, cellSizeMm, 0)` を足す。Excel 出力はこれで `layoutSheet` を呼ぶ。
- 理由: Excel の罫線は幅ゼロなので、線幅 0 がむしろ Excel の座標系そのもの。線幅ぶんの位相ずれが消え、マス目が 10mm 格子に載る。線分の正規化(`normalizeSegments`)は tol=line=0 でも同一座標の union として働く。
- 代替: 線幅 0.4mm のまま写して、境界を 0.4mm 以内で丸める。丸めが連鎖して 1mm 近くずれる箇所が出るうえ、実装が汚れる。

### 2. 座標圧縮グリッド(`src/render/xlsx/grid.ts`)
- 決定: 境界候補を「線分の位置(重み 2)・線分の端点(1)・文字矩形と網掛けの端(0)」として集め、TOL=4unit(0.2mm)以内の連なりを 1 つに畳み、代表値は重みが最大のもの、同点なら 5mm 格子に近いものを採る。線分は `[境界 index の範囲]` の罫線に、文字矩形は `[r1..r2]×[c1..c2]` の結合セルにする。
  - 罫線の所有: 横線は上側のセルの bottom(先頭行だけ top)、縦線は左側のセルの right(先頭列だけ left)。原則6「所有者 1 つ」がそのまま Excel の「セル境界に 1 本」に対応する。
  - 配点(`kind:"points"`)はラベルセルと同じ矩形に重なるので、ラベル矩形の右端 0.35 マスを配点セルとして切り出し、ラベルの結合はその左までに縮める。
  - 文字矩形どうしが重なった場合は後のものを落として `dropped` に積む(case01 では 0。テストで 0 を固定)。
  - 紙面をはみ出した内容(overflow)も境界に含める。印刷でも紙外に描いているのと同じで、Excel では印刷範囲外にはみ出す。
- 理由: 不等間隔グリッドなら什器(タイトル帯・氏名欄・観点表・計ボックス)の寸法をそのまま保てる。均一方眼にすると寸法を丸める必要があり、印刷と紙面が変わる。
- 代替: 5mm 均一方眼 + 什器寸法の丸め。Excel 上の編集はしやすいが「印刷と同じ紙面」を崩す。要望が出たら別 change。

### 3. 字サイズの規則を `src/render/textSize.ts` に切り出す
- 決定: `SheetView` に埋め込まれている「kind ごとの字サイズ(em 指定 / 縦書きは幅 × 0.6 / 氏名欄は × 0.38 / 横書きは高さ × 0.55 と幅 ÷ 文字送りの小さいほう / 配点は × 0.35)」を `fontSizeUnits(item, w, h)` として切り出し、`SheetView` と Excel の両方が使う。
- 理由: 画面と Excel で字の大きさが食い違うと「同じ紙面」に見えない。規則の正本を 1 つにする。

### 4. ExcelJS でワークブックを組む(`src/render/xlsx/workbook.ts`)
- 列幅: mm → px(96dpi)に直し、**累積位置を丸めてから差分を各列に与える**(Excel は列幅を整数 px に丸めるので、列ごとに丸めると誤差が蓄積する)。文字数単位は `(px - 5) / 7`(既定フォント Calibri 11 の 1 文字 7px)。行高は mm → pt。
- 罫線: solid → `thin`、dashed → `dashed`。結合範囲は ExcelJS がスタイルを共有するため、範囲の外周にある罫線の和を master セルにだけ載せる。
- 文字: 縦書きは font `@游明朝` + `textRotation: -90`(OOXML では 180)、水平中央、印字・模範解答は上下中央、それ以外は上寄せ。自由枠の模範解答と氏名欄は `wrapText`。横書きは `游明朝`、寄せは `align`(start=左 / end=右)、配点は右下、`shrinkToFit`。模範解答は画面と同じ色(印刷は黒だが Excel は編集対象なので区別を残す)。
- 網掛け: `#E6E6E6` の solid fill。
- 印刷設定: `paperSize` A4=9 / B4=12 / A3=8、`landscape`、余白 8mm、`scale 100`、`fitToPage false`、`printArea` は全グリッド、目盛線は非表示。
- 出力は `ArrayBuffer`(`wb.xlsx.writeBuffer()`)。ダウンロードは App 側で Blob → `<a download>`。
- 遅延読込: ExcelJS のブラウザビルドは約 1MB あるので `App` から `import("../render/xlsx/workbook")` で必要時にだけ読む。

### 5. UI と記録
- `Toolbar` に「Excel」ボタン(印刷の隣、同じ見た目)。生成中は「作成中…」で無効化。失敗は `alert` ではなく印刷ボタン列の下に短い赤字で出す。
- ファイル名: `${doc.title || "解答用紙"}${showAnswers ? "(模範解答)" : ""}.xlsx`。
- 記録: `logEvent("export_xlsx", printProps, { testId, userId })`。props は `print` と同じ許可キー。`usage_events.event` の CHECK 制約を広げる migration(0004)を足し、`docs/deploy.md` に適用手順を書く。未適用の環境では insert が失敗するが、記録は fire-and-forget なので機能は妨げない。

## Risks / Trade-offs

- [列幅の実寸が DPI で変わる] Windows Excel は画面 DPI(100% / 125%)で列の印刷幅が変わる既知の癖がある → 累積丸めで蓄積は防ぐが、100% 以外の環境では 1 マスあたり ±0.1mm 程度ずれうる。行高は正確。Excel の印刷設定で「倍率 100%」を固定しているので、致命的にはならない。
- [@游明朝 が無い環境] 游明朝は Windows 8.1 以降に標準。無ければ Excel が代替フォントで横倒しに描く → 対象を Windows に絞る(proposal)。
- [自由枠の縦書き折り返し] Excel の折り返しは回転後も効く(右→左に段が並ぶ)が、字送りはブラウザと同一ではない → `wrapText` + 画面と同じ字サイズで概ね収まる。はみ出しは Excel 側で字を小さくして直せる。
- [結合セルの罫線] ExcelJS は結合範囲のスタイルを master と共有するため、範囲内の各セルに別々の罫線を持たせられない → 外周の和を master に載せる。文字矩形は線で囲まれた領域に収まるので、実害はない。
- [什器まわりの細い行] 計ボックス・観点表の角の文字矩形が 1mm 前後の行を作る → 罫線と印刷には影響しない。編集性に響くなら別 change で丸める。

## Migration Plan

- 追加のみ。既存の保存データ・印刷・画面描画は触らない。
- DB: `0004_usage_events_export_xlsx.sql`(CHECK 制約の差し替え)。適用前でも機能は動く(記録だけ落ちる)。
