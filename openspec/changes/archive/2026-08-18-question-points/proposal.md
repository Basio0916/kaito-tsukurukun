## Why

無料版の質を上げる方針(`docs/strategy-growth-monetization.md` §0)の要石が配点である。配点があって初めて、色分け・大問ごとの小計・観点別の集計・合計の検算(§3.4)が作れ、知恵袋型(§3.1)の紙面に到達できる。ところが今の `Block` には配点のフィールドが無く、AI 抽出は `points: number | null` を読み取っている(`docs/schema-v0.4.md`)のに import で捨てている。データとして持てるようにするのが最初の一歩で、紙面への印字はこの change に含めない(`sheet-styling` で軸として扱う)。

## What Changes

- **Block に配点を持つ**: `points`(非負の整数、未設定は `null`)。子を持つ親ノードは子の合計として扱い、自分では持たない。改行ブロックは配点を持たない。
- **エディタで入力できる**: 詳細ペインに配点欄。未入力のまま印刷しても支障はない(印字しないので)。
- **AI 抽出の配点を取り込む**: import で `answerField.points` を Block に写す。null は未設定のまま。
- **合計と小計を出す**: ツリーの大問行に小計、ツリー(または上部)に合計と「配点が未入力の解答欄の数」を表示する。100 点との比較や警告は出さない(小テストなど満点が違う紙面があるため。合計を見て先生が気づける、で足りる)。
- **集計はモデル層の純関数として持つ**(合計・大問ごと・観点ごと)。後続の観点集計表・大問小計の帯がそのまま使う。
- **保存互換**: 既存の保存データは配点フィールドを持たない → 読み込み時に未設定として扱う。`EditorDoc.version` は変えない(省略可能フィールドの追加のみ)。
- ブロックの雛形(追加時に前のブロックから引き継ぐ値)に配点も含める(同じ配点が続くときに連続入力しやすい)。

## Capabilities

### New Capabilities
- `question-points`: 解答欄ごとの配点の保持・入力・取り込み・集計。何を持ち、何を計算し、何を表示するか。紙面への印字は含まない。

### Modified Capabilities
(なし。`test-storage` の「設問ツリーを一体で保持」は配点を含む設問ツリーをそのまま保存するだけで、要件文は変わらない)

## Impact

- `src/model/types.ts`: `Block.points?: number | null`。`defaultBlock()` は `null`。
- `src/model/importExtraction.ts`: `toBlock` で `points: af.points ?? null`。
- `src/model/points.ts`(新規): 合計・大問ごと・観点ごと・未入力数の純関数。React 非依存。
- `src/editor/DetailPane.tsx`: 配点の入力欄(数値、空欄=未設定)。
- `src/editor/TreePane.tsx`: 大問行に小計、末尾(または上部)に合計と未入力数。
- `src/editor/reducer.ts`: `blockFromTemplate` は `points` を引き継ぐ(リセット対象に含めない)。`update` は既存の `Partial<Block>` で通る。
- テスト: `tests/model/points.test.ts`、`tests/model/importExtraction.test.ts` に配点の取り込み、既存 fixture(`eval/case01/extraction.json`)の points が入ることの確認。
- 後続への接続: `sheet-templates`(型のプレビューで配点表示の軸を見せる土台)、`sheet-styling`(数字/濃淡の印字・大問小計の帯・観点集計表)。
