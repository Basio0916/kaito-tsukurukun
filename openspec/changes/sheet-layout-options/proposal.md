## Why

無料版の質を上げる方針(`docs/strategy-growth-monetization.md` §0)のもとで、紙面の体裁は「妻流に少しの設定を足して、学校や塾の流儀に合わせられる」形にする。当初は妻流・知恵袋流という「型」を選ぶ案を検討したが(§3)、先生が選びたいのは名前のついた型ではなく、配点を紙面に出すか・下部に何を出すか・氏名欄をどう書くか、といった **少数の独立した設定**である(2026-08-17 のブレストで整理)。網掛けは観点のまま、配点は数字で、下部は列ごとの観点枠か大問ごとの合計欄か、氏名欄はフリー入力、文字サイズは大中小 — この範囲に絞る。

配点のデータは `question-points` で入るので、この change はそれを紙面に出す最初の場所でもある。

## What Changes

- **配点の数字を紙面に出す(オンオフ)**: 最小の区切りのラベルセル(①・問一など、そのブロック自身のラベル)の右下に小さく印字する。子を持つ親のラベルには出さない。解答欄の中には書かない。網掛けの意味は観点のまま変えない。凡例は無い。
- **下帯の切替**: 観点欄をオンにしたとき、「列ごとの観点枠(現行)」か「大問ごとの観点別合計欄」のどちらかを選ぶ。大問ごとの合計欄は、その大問のその観点の配点合計を分母(「/10」)として印字し、配点が 1 つも無ければ分母は空欄。その大問にその観点が無い行は出さない(現行の疎マスと同じ規則)。
- **「計」に分母を自動印字**: 配点が 1 つでも入力されていれば「計 /100」のように全体の配点合計を分母として印字する。全部未入力なら現行どおり空。
- **観点別の合計欄(オンオフ)**: オンなら「計」の上に、観点ごとの合計欄(「知技 /41」「思表 /59」)を縦に積む。「計」より小さい。分母は観点ごとの配点合計(無ければ空欄)。
- **氏名欄をフリー入力に**: 現行の「学年 / 組 / 号 / 氏名」の固定並びをやめ、縦書きの自由文字列 1 本にする。全角スペースが記入スペース(1 文字分)。枠線で囲わない。既定は「◯年　　組　　号　氏名（　　　　　　　　　）」で、◯年は学年ラベル(PDF 自動作成では問題用紙から読み取った学年)。括弧が氏名の記入位置を示す。`gradeLabel` はこの文字列に吸収する。
- **タイトルと氏名欄の文字サイズ**: それぞれ 大 / 中 / 小(中=現行)。大きくすると帯の幅が広がり、そのぶん列数が減る(実寸固定・容量可変)。
- **やらないこと**: 型・同梱ギャラリー、左帯、反転帯、観点の枠線種、配点の網掛け・凡例、ヘッダ項目、知恵袋の紙面を目標にする case02。知恵袋の紙面は「大問ごとの合計欄」と「配点の数字」の発想元としてだけ扱う。
- **計測**: 印刷イベントに新しい設定の値(配点の数字・下帯の種類・観点別合計・文字サイズ)を加える(許可リストの追加のみ)。

## Capabilities

### New Capabilities
- `sheet-layout-options`: 配点の数字・下帯の切替・計の分母・観点別合計・氏名欄のフリー入力・文字サイズ、の振る舞いと既定値、旧データの扱い。

### Modified Capabilities
- `test-storage`: 「紙面設定」に上記の設定が含まれること、無いフィールドは既定値で補って読むこと。氏名欄の文字列は設問ツリー側(タイトル・学年と同じ場所)に持つ。

(利用計測の印刷イベントに項目を足すのは、`usage-metrics` の「事前に定めた項目」への追加で要件文は変わらない。`usage-metrics` は本 change の時点で main spec に無いため delta は書かない。)

## Impact

- `src/model/types.ts`: `LayoutConfig` に `showPoints`、`rubricBandMode: "columns" | "sections"`、`showKantenTotals`、`titleSize` / `nameSize: "s" | "m" | "l"`。`EditorDoc` に `nameText: string`(`gradeLabel` は省略可能のまま残し、読み込みで `nameText` に吸収)。`EditorDoc.version` は 1 のまま(省略可能フィールドの追加と既定値補完のみ)。
- `src/model/normalize.ts`(新規): `normalizeLayoutConfig` / `normalizeDoc`(`nameText` 欠損は `gradeLabel` から組み立て)。`localTestStore` / `remoteTestStore` / `draft` / `bootstrap` の読み込みを 1 か所に寄せる。
- `src/model/points.ts`(question-points): 大問ごと・観点ごとの合計 `sectionKantenTotals(doc)` を足す。
- `src/engine/layout.ts`: ラベルセルの配点テキスト、`emitRubric` の大問ごとモード(大問幅の 1 マス + 分母)、`計` の分母、観点別合計欄の縦積み、氏名欄のフリーテキスト(枠なし)、`titleW` / `nameW` の文字サイズ倍率。`src/engine/scale.ts`: `deriveH` は変わらない(下帯の高さは 2 行のまま)。
- `src/render/SheetView.tsx` / `PrintSheet.tsx`: `TextItem` の新しい種類(配点・分母・氏名欄フリーテキストの空白保持)を描く。
- `src/editor/Toolbar.tsx`: 「学年」入力を「氏名欄」入力に置き換え、配点の数字・下帯の種類・観点別合計・文字サイズ 2 つ、の設定。`reducer.ts` に `setNameText`。
- `src/model/importExtraction.ts`: 抽出の `meta.grade` から既定の形の `nameText` を組み立てる。
- `src/metrics/events.ts`: `print` に `show_points` / `rubric_band` / `kanten_totals` / `title_size` / `name_size`。
- `e2e/fixtures.ts` / `src/render/fixture.ts` / `bootstrap.ts` の `gradeLabel` を `nameText` に。ink-check 系は既定値で従来のインクと一致することを確認(氏名欄の枠線が消えるぶんだけ差が出る → 既定の見た目の変更点として明記)。
- `docs/requirements-v1.md` §5.2 / §5.3、`docs/design-decisions.md`、`docs/strategy-growth-monetization.md` §0(型→設定への言い換え)を更新。
- 前提: `question-points`(配点データ)が先。
