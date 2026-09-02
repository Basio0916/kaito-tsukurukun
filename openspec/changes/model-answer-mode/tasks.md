## 1. データモデル

- [x] 1.1 `src/model/types.ts`: `Answer` 型と `Block.answer?: Answer` を追加(コメントに「生徒記入部分だけ。種類ごとに使う欄が違い、切替で消さない」)。`defaultBlock()` に空の `Answer`
- [x] 1.2 `src/model/normalize.ts`: 設問ツリーの正規化で `answer` の欠損・不正値を空の `Answer` に補う(`text/start/end` は文字列、`marks` は文字列配列)
- [x] 1.3 `src/model/answers.ts`(新規): `emptyAnswer()` / `answerLimit(b)` / `answerLength(b)` / `isAnswerEmpty(b)` / `isAnswerOver(b)` / `countAnswerStatus(sections)`。改行ブロックは数えない。React 非依存
- [x] 1.4 `tests/model/normalize.test.ts` に旧データ(answer 無し)・部分欠損の補完、`tests/model/answers.test.ts` に種類ごとの上限・未入力・超過・集計

## 2. エンジン

- [x] 2.1 `src/engine/blocks.ts`: `answerSlots(b, showAnswers)`(cells / box / composition の改行処理 / endpoints の始・終 / choice の marks)。`tests/engine/blocks.test.ts` に各種類・切り詰め・改行・`showAnswers=false` で全 null
- [x] 2.2 `src/engine/layout.ts`: `layoutSheet` に `opts?: { showAnswers?: boolean }` を追加し、`cellRuns` / `chunkChars` の空マス生成を `answerSlots` に置き換える。`emitRun` で prefix / suffix 由来は `kind:"printed"`、本体由来は `kind:"answer"` にする。`TextItem.kind` に `"answer"` / `"answerFree"` を追加
- [x] 2.3 `src/engine/blocks.ts`: `fitBoxEm(len, innerW, innerH, emMax, emMin)`(整数刻みの決定的探索)。`emitRun` の box・単一列経路で `answerFree` を 1 つ出す(またぎは 2.2 のスロット方式のまま)。`tests/engine/blocks.test.ts` に短文=emMax・長文で収まる・下限
- [x] 2.4 `tests/engine/layout.test.ts`: 模範解答あり / なしで `segments` / `shades` / `regions` / `meta` が深い等価であること(case01 fixture + またぎ・自由枠・端点・記号を含む合成 doc)。模範解答ありの `texts` に期待どおりの文字が期待の位置にあること(マス目 prefix/suffix 混在、またぎの続き、作文の改行、記号、端点)

## 3. 描画

- [x] 3.1 `src/render/SheetView.tsx`: `kind:"answer"` は `printed` と同じ寄せ・`em`。`kind:"answerFree"` は `writing-mode: vertical-rl`・`em`・`overflow:hidden`・上端寄せ。`answerColor` prop(既定は INK)を `answer` / `answerFree` に適用
- [x] 3.2 `src/render/PrintSheet.tsx`: `showAnswers` prop を受けて `layoutSheet` に渡す(色は渡さない=黒)

## 4. エディタ

- [x] 4.1 `src/editor/App.tsx`: `viewMode: "student" | "answers"` state。画面の `layoutSheet` と `PrintSheet` に `showAnswers` を渡し、`SheetView` に `answerColor` を渡す。`beforeprint` の `document.title` に `viewMode === "answers"` なら「(模範解答)」を付ける。印刷計測プロパティに `answers` を足す
- [x] 4.2 `src/editor/Toolbar.tsx`: 「生徒用 | 模範解答」のセグメント切替と、模範解答側のときの「未入力 N / 超過 M」表示(`countAnswerStatus`)。模範解答側では紙の周囲(中央ペイン)に薄い帯や見出しで側を明示する
- [x] 4.3 `src/editor/DetailPane.tsx`: `viewMode` prop。模範解答側のとき最上部に「模範解答」セクション: cells / composition = textarea + 「n / 上限」(超過で赤字)、box = textarea(またぎ時のみ上限表示)、endpoints = 始め / 終わりの input(各上限・超過)、choice = `count` 個の `maxLength=1` input。`onUpdate(id, { block: { answer } })`
- [x] 4.4 `src/editor/TreePane.tsx`: `viewMode` prop。模範解答側で `isAnswerEmpty` の解答欄に「未」のしるし
- [x] 4.5 `tests/editor/reducer.test.ts`: `update` で `answer` が部分更新できること、`blockFromTemplate` が `answer` を引き継がない(新規ブロックは空)こと

## 5. e2e と検証

- [x] 5.1 `e2e/model-answer.spec.ts`: 模範解答側に切替 → マス目・記号・端点・自由枠に入力 → プレビューに文字が出る → 超過で赤字・集計が変わる → 生徒用に戻すと消える → 再読み込みで入力が残り表示は生徒用
- [x] 5.2 `e2e/model-answer.spec.ts`: 模範解答側で印刷ルート(`PrintSheet` の固定表示ルート)を開き、`document.title` に「(模範解答)」が付くこと、40 字の自由枠がクリップされずに収まることのスクリーンショット確認
- [x] 5.3 `npm run typecheck` / `npm run lint` / `npm test` / `npm run e2e`(ink-check・compare を含む)を通す
- [x] 5.4 PDF の重ね合わせ確認: 生徒用と模範解答入りを page.pdf で出力しラスタ化して比較(生徒用の黒画素 8,495 はすべて模範解答入りにも存在、欠け 0。増分は模範解答の文字のみ)
