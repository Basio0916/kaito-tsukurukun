## Why

先生は採点をデジタル採点ソフト(学映システム系など)で行い、そのソフトに「模範解答を記入した解答用紙の PDF」を正解シートとして渡す。いまの つくるくん は生徒用の紙面しか出せないため、先生は印刷した用紙に手で正解を書き込んでスキャンしている。生徒用と寸分違わない紙面に正解を印字して出せれば、この手作業が消える。戦略メモ(`docs/strategy-growth-monetization.md` 2026-08-18)で「先生が模範解答を入力→採点用に印字」は有力と整理済みで、配点(`question-points`)が入ったいまが出口を作る順番になる。ブレストの結論は `docs/superpowers/specs/2026-09-03-model-answer-mode-design.md`。

## What Changes

- **解答欄ブロックが模範解答を持つ**: 生徒記入部分だけのテキスト(マス目・自由枠・作文)、始め/終わり(端点抜き出し)、解答数ぶんの記号(記号枠)。省略可能フィールドの追加のみで保存形式の version は変えない。
- **エディタに「生徒用 / 模範解答」の切替を置く**: 模範解答側にするとプレビューに正解が乗り、詳細ペインに種類ごとの入力欄が現れる。切替の状態は保存しない。
- **模範解答を紙面に印字する**: 生徒が書く位置(空マス)へ 1 マス 1 文字で流し込む。自由枠は枠の内寸に収まるよう字を小さくして流し込む(列またぎの自由枠だけは 1 マス 1 文字)。字数を超えるぶんは印字しない。**模範解答の有無で罫線・網掛け・解答欄の位置は一切変わらない。**
- **印刷は表示中の側を出す**: 模範解答側で印刷すると正解入りの PDF になる。ファイル名(document.title)に「(模範解答)」を付ける。画面では正解を固定印字と区別できる色で、印刷では黒で描く。
- **入力の補助**: 字数超過を入力欄で赤く示し、ツリーに未入力のしるし、ツールバーに未入力数・超過数を出す。印刷はブロックしない。
- **AI は模範解答に触れない**: PDF 自動作成は模範解答を埋めない。

## Capabilities

### New Capabilities
- `model-answer-mode`: 模範解答の保持・入力・紙面への印字・生徒用との切替と印刷。採点ソフト向けの正解シートを、生徒用と同一の紙面で出せるようにする。

### Modified Capabilities
(なし。`question-points` の印字設定は模範解答側でも同じ設定に従うだけで要件文は変わらない。`test-storage` は設問ツリーをそのまま保存するだけで変わらない)

## Impact

- `src/model/types.ts`: `Answer` 型と `Block.answer?: Answer`。`src/model/normalize.ts`: 欠損の補完。
- `src/engine/`: `layoutSheet` に `showAnswers` オプション。空マスへの割り付け(`cellRuns` / `chunkChars`)、自由枠のフォントサイズ算出、`TextItem.kind = "answer"`。
- `src/render/SheetView.tsx`: `answer` の描画(縦書き・色・自由枠の折り返し)。`src/render/PrintSheet.tsx`: `showAnswers` の受け渡し。
- `src/editor/`: `App`(表示側の state・印刷タイトル)、`Toolbar`(切替と集計)、`DetailPane`(模範解答の入力欄)、`TreePane`(未入力のしるし)、`reducer`(`update` の `Partial<Block>` で通るので変更は最小)。
- `src/model/answers.ts`(新規): 未入力数・超過数・種類ごとの字数上限の純関数。React 非依存。
- テスト: `tests/engine/`(割り付け・フォントサイズ・線分不変)、`tests/model/`(normalize・集計)、e2e(模範解答側の印刷ルート)。既存の `ink-check` は線分不変により影響なし。
