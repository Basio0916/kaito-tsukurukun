## Why

2026 年秋の定期テストシーズンは、解答用紙つくるくんを「先生の痛みを発見する入口」にする期間と位置づけている。しかし現状の計測は量(`pdf_upload` / `pdf_generate_complete` / `print`)だけで、質のフィードバックが入る経路がゼロ。「保存できる機能がほしい」のような声は人づてでしか届いていない。印刷直後という作業完了の瞬間に、つくるくん自体の使い勝手と「他に毎回嫌な作業は何か」を聞き、後で読み返せる場所に残す。

送り先は Slack ではなく DB にする(無料プランでは履歴が消える)。この change で Supabase を導入し、後続 `accounts-and-sync` が同じプロジェクトを認証・テスト保存に使う。

## What Changes

- **印刷後フィードバックカード**: 印刷ダイアログが閉じた直後、エディタ上に非ブロッキングのカードを出す。質問は 4 つ(この解答用紙を作るのにかかった時間(選択式) / つくるくんの使いにくかった点 / 定期テストや普段の国語の仕事で毎回 30 分以上かかる嫌な作業とその今のやり方 / 後日連絡してよいかの同意チェック)。1 テストにつき 1 回だけ出す(テストの記録に `feedbackAskedAt` を持たせる)。閉じるだけで送信しないこともできる。
- **常設「ご意見」ボタン**: エディタのツールバーと管理画面に置き、同じフォームを任意のタイミングで開ける。
- **保存先として Supabase を導入**: `feedback` テーブル。未ログイン(現状は全員)でも送信できる。読むのは Supabase ダッシュボードで、管理 UI は作らない。
- **サービスの休止防止**: Supabase 無料プランは 7 日間アクセスが無いと一時停止するため、Vercel Cron で定期的にヘルスチェックを叩き、季節利用の谷間で止まらないようにする。
- **計測イベントの追加**: `test_created` / `test_reopened` / `test_duplicated` / `feedback_shown` / `feedback_submitted` / `feedback_dismissed`。再オープン率を「翌日戻ってきた」の代理指標にする。

## Capabilities

### New Capabilities
- `feedback-collection`: 印刷後カードと常設ボタンから、作成にかかった時間・使い勝手・他の痛み・連絡の可否を収集して保存する。表示頻度・送信内容・失敗時の振る舞い。
- `service-availability`: 利用の無い期間が続いてもバックエンドが停止せず、次に開いた先生が最初にエラーを踏まない。

### Modified Capabilities
(既存 spec なし。`test-library` の一覧・エディタに導線が乗り、テストの記録に `feedbackAskedAt` が加わるが、`test-library` / `test-storage` の要件そのものは変わらない)

## Impact

- 新規依存: `@supabase/supabase-js`。環境変数 `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`(クライアント公開前提の anon キー。RLS で insert のみ許可)。
- 新規: `supabase/` 配下にスキーマ(SQL マイグレーション)。`feedback` テーブルと RLS ポリシー。
- 新規: `api/health.ts`(Cron から叩かれる軽い select)と `vercel.json` の `crons`。
- `src/editor/App.tsx`: `afterprint` 購読にカード表示を追加。`src/editor/Toolbar.tsx` と管理画面に「ご意見」ボタン。
- `src/model/types.ts`: テストの記録に `feedbackAskedAt?: string` を追加(`test-library` の `SavedTest`)。
- `docs/deploy.md`: Supabase プロジェクト作成・環境変数・Cron の手順を追記。
- 前提: `test-library`(テストの記録・管理画面・エディタのルート)が先に入っていること。
