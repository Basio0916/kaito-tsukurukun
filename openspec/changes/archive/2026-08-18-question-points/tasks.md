## 1. データモデル

- [x] 1.1 `src/model/types.ts`: `Block.points?: number | null` を追加(コメントに「非負の整数。null/undefined=未設定。改行は持たない。親は子の合計」)。`defaultBlock()` に `points: null`
- [x] 1.2 `src/model/points.ts`(新規): `sumPoints` / `countUnset` / `sectionTotals` / `totalPoints` / `pointsByKanten`。未設定は `== null` で判定し 0 として足す。改行ブロックは数えない。React 非依存
- [x] 1.3 `tests/model/points.test.ts`: 親の合計・大問小計・全体・観点別・未設定数・改行除外・旧データ(`points` 無し)の各ケース

## 2. 取り込みと雛形

- [x] 2.1 `src/model/importExtraction.ts`: `toBlock` に `points: af.points ?? null`(0 は 0 のまま)
- [x] 2.2 `tests/model/importExtraction.test.ts`: 配点あり / null / 0 の取り込み。`eval/case01/extraction.json` に配点が付いた設問があればその値が入ることを確認する
- [x] 2.3 `src/editor/reducer.ts`: `blockFromTemplate` のリセット対象に `points` を含めない(前のブロックの配点を引き継ぐ)。reducer テストに「追加したブロックの配点が前と同じ」「前が未設定なら未設定」を足す

## 3. エディタ

- [x] 3.1 `src/editor/DetailPane.tsx`: ブロック編集に「配点(このブロック全体)」の数値入力(空欄=未設定、負数・小数は丸める)。親ノード選択時は「配点 N(子の合計)」を読み取り専用で表示
- [x] 3.2 `src/editor/TreePane.tsx`: 大問行に「小計 N」、ペイン末尾に「合計 N / 未入力 M」を常時表示(`points.ts` を使う。見た目は実装時に妻の反応で調整)
- [x] 3.3 e2e(`e2e/points.spec.ts`): 配点を入力 → 小計と合計が変わる → 再読み込みで残る。未入力数が減ることも確認

## 4. 検証

- [x] 4.1 `npm run typecheck` / `npm run lint` / `npm test` / `npm run e2e` を通す
- [x] 4.2 配点導入前に保存したテスト(既存の localStorage / アカウント)を開いて、設問ツリーがそのまま表示され、合計 0・未入力=解答欄数になることを手で確認する
