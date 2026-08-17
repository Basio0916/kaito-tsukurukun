## 0. 前提(コード外)

- [ ] 0.1 `sheet-layout-options` がアーカイブ済み(氏名欄フリー入力)であることを確認する
- [ ] 0.2 塾の国語講師 1 人以上に、実際の解答用紙(写真でよい)と使い方(頻度・用紙・氏名欄の項目・観点の有無)を確かめる。結果を `docs/strategy-growth-monetization.md` §10 に反映し、外れた項目は本 change の proposal を更新する。見られない場合は 2 章(例文)を仮置きのまま先に進めてよい

## 1. 複製して開く

- [ ] 1.1 `src/library/LibraryPage.tsx`: 各行に「複製して開く」ボタン(`store.duplicate(id)` → `navigate(/tests/<新 id>)`)。既存の「複製」は変えない。計測は既存の `test_duplicated`(複製後 id)のまま
- [ ] 1.2 `e2e/library.spec.ts`: 「複製して開く」で新しいテストのエディタが開き、一覧に戻ると先頭にあり元は変わらない

## 2. 塾向けの氏名欄の例

- [ ] 2.1 `src/editor/Toolbar.tsx`: 氏名欄入力のプレースホルダ(または「例を入れる」)に塾向けの例文(仮: 「教室名　　コース　　氏名　　　　　　」)。0.2 で確かめた紙面に合わせて直す
- [ ] 2.2 e2e に 1 本: 例文を入れて印刷プレビューに反映される

## 3. 対象の表記

- [ ] 3.1 `index.html`: kicker「中学・高校の国語の先生へ」を塾を含む表現に(主語は足す)、meta description・JSON-LD・footer も同様。FAQ に「塾でも使えますか」「小学生(中学受験)の国語でも使えますか」を追加
- [ ] 3.2 `src/legal/terms.md` §1 の対象表記を広げる(改定日を入れる)
- [ ] 3.3 `e2e/lp.spec.ts` の文言アサートを更新

## 4. 検証

- [ ] 4.1 `npm run typecheck` / `npm run lint` / `npm test` / `npm run e2e` を通す
- [ ] 4.2 塾向けの氏名欄で 1 枚作って A4 に印刷し、0.2 で見た紙面と並べて確かめる
