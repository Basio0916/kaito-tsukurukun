## 1. Supabase(DB / Auth)

- [x] 1.1 `supabase/migrations/0002_tests.sql`: `tests` テーブル(design D2)、RLS(`user_id = auth.uid()` の select/insert/update/delete)、`tests.user_id → auth.users on delete cascade`、`feedback.user_id → auth.users on delete set null`
- [x] 1.2 Supabase Auth 設定手順を `docs/deploy.md` に書く: メール確認オン、日本語メールテンプレート(確認・再設定)、Google プロバイダ(クライアント ID/シークレット)、リダイレクト URL(本番・プレビュー・localhost)、サイト URL
- [x] 1.3 `src/server/supabaseAdmin.ts` に service role クライアントの初期化と JWT 検証ヘルパを置き、`api/health.ts` もこれを使うように寄せる

## 2. 認証の土台と画面

- [x] 2.1 `src/auth/session.ts`: Supabase のセッション購読を React コンテキストにし、`useSession()` を提供する
- [x] 2.2 `src/auth/` に画面を作る: `/signup`(メール・パスワード・同意チェック・Google)、`/login`(メール・パスワード・Google・「パスワードを忘れた」)、`/reset-password`(メール送信と新パスワード設定)。エラー文言はメールの存在有無を明かさない
- [x] 2.3 Google 接続失敗時に「メールとパスワードでのログインをお試しください」を出す(design D10)。ただし同意画面にアプリ名が出せないため、当面 UI には表示しない(design D11)
- [x] 2.4 `api/account-delete.ts`: JWT を検証し本人の `auth.users` を削除する。クライアント側は件数を示す確認ダイアログの後に呼び、成功したらログアウトして管理画面へ(design D7)
- [x] 2.5 同意日時をユーザーメタデータに記録する(登録時に `terms_accepted_at`)

## 3. 規約・ポリシー

- [x] 3.1 `src/legal/terms.md` / `privacy.md` を書く(design D8 の項目をすべて含む)。ビルド時に取り込み `/terms` `/privacy` で表示する
- [x] 3.2 管理画面フッターと登録画面から `/terms` `/privacy` へリンクする
- [x] 3.3 妻さんに読んでもらい、先生の目で気になる表現を直す(公開前チェック)

## 4. リモート保存と切替

- [x] 4.1 `src/model/remoteTestStore.ts`: `TestStore` を `tests` テーブルで実装(list はサマリ列だけ select、`updated_at` 降順)。vitest は Supabase クライアントをモックして 6 メソッドをカバー
- [x] 4.2 `useTestStore()`: セッションの有無で local / remote を返す。切替時に管理画面が一覧を読み直す(design D3)
- [x] 4.3 引き継ぎ `migrateLocalToRemote()`: ログイン成立直後に 1 回、ローカル全件を remote へ(同 id は `updatedAt` 新しい方)、成功後にローカルを削除、件数を通知(design D4)。vitest でカバー
- [x] 4.4 ログアウト時にローカルのテストと下書きを消す(design D4 / 共用 PC 対策)

## 5. 未ログイン時の制限と管理画面

- [x] 5.1 `LibraryPage`: 未ログインかつ 1 件以上あるときの新規作成・複製で、作成せずにアカウント案内(登録・ログイン導線つき)を出す(design D5)
- [x] 5.2 `LibraryPage` ヘッダ: 未ログイン=「ログイン / 新規登録」+「アカウントを作ると別の PC でも開けます」、ログイン中=メールアドレス・ログアウト・退会(design D9)。「共用 PC ではログアウトしてください」の一言
- [x] 5.3 `feedback-collection` の送信に、ログイン中は `user_id` を付ける
- [x] 5.4 フィードバックカードの連絡同意チェックを、ログイン中のみ表示する。未ログイン時はチェックも案内も出さない(feedback-collection design D16)

## 6. 保存状態と下書き

- [x] 6.1 `App.tsx`: 自動保存の Promise 状態から「保存済み / 保存中 / 保存できていません」を表示(未ログイン時も同じ)(design D6)
- [x] 6.2 下書き: 保存失敗時に `kaito-tsukurukun:draft:<id>` へ書き、`online` 復帰・次の編集・一定間隔で再送、成功で削除。開くときに下書きが新しければ採用して保存し直す。vitest でカバー
- [x] 6.3 未保存時の `beforeunload` 警告

## 7. 検証・リリース

- [x] 7.1 e2e: 未ログイン 1 件制限(2 件目で案内)、ログイン → 引き継ぎ通知 → 一覧、ログアウトで 0 件、保存状態の 3 表示、通信断 → 復帰で保存(Supabase は route モック)
- [x] 7.2 e2e: `/terms` `/privacy` が未ログインで読める、登録フォームで同意なしは登録できない
- [x] 7.3 `npm run typecheck` / `npm run lint` / `npm test` / `npm run e2e` を通す
- [x] 7.4 ビルド成果物に service role キーが含まれないことを確認する
- [x] 7.5 `test-library` + `feedback-collection` + この change を同じリリースで本番へ。デプロイ後: 登録→確認メール(日本語)→ログイン→別ブラウザで同じ一覧を手で確認(Google ログインは design D11 により当面提供しないため対象外)
- [x] 7.6 `CLAUDE.md` のディレクトリ節に `src/auth/` `src/legal/` `remoteTestStore` を追記し、`docs/requirements-v1.md` §4 の Phase を更新する
