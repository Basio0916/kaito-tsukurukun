## 1. モデルと保存層

- [x] 1.1 `src/model/types.ts` にテストの型を追加する(`SavedTest = { id, doc, config, createdAt, updatedAt }`、一覧用の `TestSummary = { id, title, gradeLabel, updatedAt }`)。`EditorDoc` / `LayoutConfig` は変更しない。`defaultLayoutConfig()` を切り出す
- [x] 1.2 `src/model/testStore.ts` に `TestStore` インタフェース(list / get / create / save / duplicate / remove、すべて Promise)を定義する
- [x] 1.3 `src/model/localTestStore.ts` にローカル実装を書く。テストごとに 1 キー(`kaito-tsukurukun:test:<id>`)、一覧はキー走査で更新日時降順、id は `crypto.randomUUID()`。保存失敗は例外で伝える(vitest でカバー)
- [x] 1.4 旧データ移行を実装する。テスト 0 件かつ `kaito-tsukurukun:doc`(無ければ `toan:doc`)が読める場合に 1 件作成する。旧キーは今回のリリースでは残す(design D7 / Migration Plan)。テスト 0 件で旧データも無い場合はサンプル(現 `initialDoc()`)を 1 件シードする(vitest でカバー)
- [x] 1.5 `src/model/persist.ts` を削除する(`exportJson` / `parseJson` / 暫定 `parseImported` / `saveLocal` / `loadLocal` とそのテスト)。旧キー読み込みは 1.4 の移行処理に移す

## 2. ルーティングと管理画面

- [x] 2.1 `react-router-dom` を追加し、`src/main.tsx` で `/`(管理画面)と `/tests/:id`(エディタ)を配線する。`vercel.json` に `/api/` を除く SPA フォールバック rewrite を追加する
- [x] 2.2 `src/library/LibraryPage.tsx` を作る。一覧(タイトル / 学年 / 更新日時、降順)・新規作成(空テストを作って `/tests/:id` へ遷移)・開く・複製(タイトル末尾「(コピー)」)・削除(確認あり)
- [x] 2.3 管理画面に「このブラウザに保存されています」の常時案内を置く
- [x] 2.4 存在しない id で `/tests/:id` を開いたとき管理画面へ戻し、見つからなかった旨を表示する

## 3. エディタの接続

- [x] 3.1 `src/editor/App.tsx` を `/tests/:id` 配下で動くようにする。起動時に `store.get(id)` で doc と config を読み、`config` の `useState` をテストの一部にする
- [x] 3.2 自動保存(500ms デバウンス)を `store.save(id, { doc, config })` に向け、config 変更もトリガに含める。保存失敗時にエディタ上へ「保存できていません」を表示する
- [x] 3.3 `Toolbar.tsx` から書き出し/読み込みボタンとその処理(`onExport` / `onImport`、`persist` import)を削除し、「一覧に戻る」を追加する。「PDF から自動作成」の確認文言(`OPT_IN_CONFIRM`)に「現在の内容は置き換わります」を加える

## 4. 検証

- [x] 4.1 `e2e/` の起点を更新する。`ink-check` / `compare` はテスト用の固定 id フィクスチャを localStorage に投入してからエディタ URL へ遷移する
- [x] 4.2 管理画面の e2e を追加する: 初回起動でサンプル 1 件、新規作成→エディタ→戻ると先頭に表示、複製、削除確認、紙面設定を変えて再読み込みしても復元される、旧キーからの移行
- [x] 4.3 `npm run typecheck` / `npm run lint` / `npm test` / `npm run e2e` を通す
- [x] 4.4 `CLAUDE.md` のディレクトリ節に `src/library/` と `testStore` を追記し、`docs/requirements-v1.md` §4 の Phase 1 記述(JSON 読込)を「テスト管理画面 + 書き出し/取り込み」に更新する
