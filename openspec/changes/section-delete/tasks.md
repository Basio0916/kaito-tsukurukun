## 1. model と reducer

- [x] 1.1 `tests/model/tree.test.ts` に追記: 改行以外のリーフブロックの数(親の問は子だけ数える・改行は数えない・空は 0)
- [x] 1.2 `src/model/tree.ts`: 改行以外のリーフブロックを数える関数(`flattenLeaves` を使う)
- [x] 1.3 `tests/editor/reducer.test.ts`: `removeSection`(対象だけ消える・他の大問のラベルと中身は不変・範囲外は無変更)、`removeNode` が他の空の大問を消さない・最後のブロックを消すとその大問は消える、`addSection` のラベル(一二三から二を消して追加 → 四 / 五六 → 七 / 十 → 十一 / 読めるラベルが無ければ数 + 1)。既存の「addSection: 漢数字を自動採番」「removeNode: 親は子ごと消え、空になった大問も消える」が通ること
- [x] 1.4 `src/editor/reducer.ts`: `removeSection` アクション、`removeNode` の後始末を対象の大問だけに絞る、漢数字の読み書き(1〜99)と `addSection` のラベル(読める最大 + 1)

## 2. エディタ

- [x] 2.1 `src/editor/TreePane.tsx`: `SectionHeader` に「×」ボタン(↑↓ の左・title「大問を削除」・ホバーで赤)と `onRemoveSection` を足す
- [x] 2.2 `src/editor/App.tsx`: `onRemoveSection` で件数を数え、1 以上なら「大問{ラベル}を削除します。中のブロック {n} 個も一緒に消えます。」を `window.confirm` で確かめてから dispatch。選択中のブロックが対象の大問にあれば選択を外す

## 3. 検証

- [x] 3.1 `e2e/section-delete.spec.ts`: `seedEditorTest` で 3 大問のテストを開き、中身のある大問の「×」→ 確認文に件数が入っている → 承認でツリーと紙面の見出しから消える / 取り消しで残る、空の大問は確認なしで消える、選択中のブロックを含む大問を消すと詳細ペインが未選択に戻る
- [x] 3.2 `npm run typecheck` / `npm run lint` / `npm test`(397 件)/ `npm run build` / `npm run e2e`(65 件)を通した
