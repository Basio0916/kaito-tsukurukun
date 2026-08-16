## Why

先生は解答用紙を自宅と職員室の両方で作る(第一ユーザーの妻がそう)。`test-library` でテストの管理はできるようになるが、保存先が localStorage のためブラウザ×端末をまたげない。JSON の持ち出しは「先生に認知されない」ことが分かって廃止したので、別 PC で同じテストを開く手段はアカウントしかない。

一方で、価値を知る前にアカウントを要求すると初見の先生を逃す。ログインなしでも 1 枚のテストは作れる状態を保ち、「2 枚目を作りたい」「別の PC で開きたい」という瞬間にアカウントを案内する。メールアドレスを預かる以上、利用規約とプライバシーポリシーもこの change でリリース条件にする。

## What Changes

- **アカウント**: メールアドレス + パスワードでの登録・ログイン・パスワード再設定、および Google アカウントでのログイン。ログアウト。退会(アカウントと保存データの削除)。
- **アカウントへのテスト保存**: ログイン中はテストがアカウントに保存され、どの端末・ブラウザからでも同じ一覧が開ける。`test-library` の `TestStore` にリモート実装を追加し、管理画面・エディタは変更なしで動く。
- **ローカルからの引き継ぎ**: 登録またはログイン時、このブラウザに残っているテストをアカウントへ移す(1 回だけ。移した後のローカルは空にする)。
- **未ログイン時の制限**: 未ログインでは保持できるテストは 1 件。2 件目を作ろうとした(新規作成・複製)ときはアカウント作成を案内する。既存の 1 件の編集・印刷は制限しない。
- **保存状態の表示**: エディタに「保存済み / 保存中 / 保存できていません」を表示する(`test-library` の失敗表示を拡張)。ネットワーク不調時は下書きを端末に残し、復帰後に再送する。
- **利用規約・プライバシーポリシー**: 静的ページとして公開し、登録時に同意を求める。預かるもの(メールアドレス・テストの構造と紙面設定・フィードバック)と預からないもの(問題用紙 PDF・生徒の情報)を明記する。
- **フィードバックの送信者紐づけ**: ログイン中の送信には `user_id` を付ける(`feedback-collection` のテーブルは nullable で用意済み)。

## Capabilities

### New Capabilities
- `account-auth`: 登録・ログイン・ログアウト・パスワード再設定・Google ログイン・退会。
- `legal-pages`: 利用規約・プライバシーポリシーの公開と、登録時の同意。

### Modified Capabilities
- `test-library`: 未ログイン時は保持できるテスト 1 件までとし、2 件目の作成時にアカウント作成を案内する。管理画面にログイン状態と入口を表示する。(`openspec/changes/test-library` で導入。アーカイブ後の main spec に対する delta)
- `test-storage`: 保存先が「常にブラウザのローカル領域」から「未ログイン時はローカル、ログイン中はアカウント」に変わる。ローカルからの引き継ぎ、保存状態の表示、下書きの再送を追加する。

## Impact

- 依存: `@supabase/supabase-js`(`feedback-collection` で導入済み)。Supabase Auth の設定(メール確認・Google OAuth プロバイダ・リダイレクト URL)。
- 新規: `supabase/migrations/0002_tests.sql`(`tests` テーブル、`user_id` ベースの RLS、`feedback.user_id` の外部キー)。`api/account-delete.ts`(退会は service role が必要)。
- 新規: `src/model/remoteTestStore.ts`(`TestStore` のリモート実装)、`src/auth/`(セッション・画面)、`src/legal/`(規約・ポリシーのページ)。ルート `/login` `/signup` `/reset-password` `/terms` `/privacy`。
- `src/library/LibraryPage.tsx`: ログイン状態の表示、未ログイン時の 1 件制限と案内、引き継ぎの通知。
- `src/editor/App.tsx`: 保存状態表示、下書きの再送。
- `docs/deploy.md`: Auth 設定手順、Google OAuth のクライアント登録、`SUPABASE_SERVICE_ROLE_KEY` の用途追記。
- 前提: `test-library` と `feedback-collection` が先に入っていること。`test-library` はこの change と同時に本番へ出す(単体では別 PC への経路が無い)。
