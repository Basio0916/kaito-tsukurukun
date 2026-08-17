## 1. DB

- [x] 1.1 `supabase/migrations/0003_usage_events.sql` を書く: `usage_events`(design D3 の列・`event` の CHECK・`props` サイズ上限の CHECK・`user_id` は `auth.users` 参照 `on delete set null`)、index 3 本、RLS 有効化、anon/authenticated の insert のみ許可ポリシー(select/update/delete のポリシーは作らない)
- [x] 1.2 `docs/deploy.md` の Supabase 節に 0003 の適用手順(`supabase db push`)と、`supabase/queries/usage.sql` の読み方を 1 節追記する

## 2. 計測モジュール(`src/metrics/`、React 非依存)

- [x] 2.1 `src/metrics/anonId.ts`: localStorage キー `kaito:anon-id` にランダム UUID を初回生成・保持して返す。localStorage 不可の環境ではセッション内だけの値を使う(vitest でカバー: 2 回呼んで同じ値、ストレージ差し替え可)
- [x] 2.2 `src/metrics/events.ts`: イベント名と props の判別共用体(`print` / `ai_extract` / `test_created` の許可キーだけを持ち、自由文字列のキーを作らない)。Vercel 送信用のイベント名対応表(`test_opened`→`test_reopened`、`ai_extract` 成功→`pdf_generate_complete`)
- [x] 2.3 `src/metrics/logEvent.ts`: `logEvent(event, props?, ctx?)` — `getSupabase()` があれば `usage_events` に fire-and-forget で insert(`anon_id` / `user_id` / `test_id` / `props` / `app_version`)、あわせて Vercel `track()` を対応表の名前で呼ぶ。失敗は握りつぶす(開発時のみ console.debug)。`userId` は呼び出し側から受ける(モジュールは React とセッションを知らない)(vitest でカバー: 未設定時 no-op、insert に渡る行の形、許可外キーが落ちること)

## 3. 計測点の差し替え

- [x] 3.1 `src/main.tsx`(または Router 直下)で `/app` 配下の初回マウント時に `app_opened` を 1 回送る。`?fixture=` のフィクスチャ表示では送らない
- [x] 3.2 `src/library/LibraryPage.tsx`: `track` を `logEvent` に置換(`test_created` / `test_duplicated`)。削除ハンドラに `test_deleted` を追加。`test_reopened` の直接送信は削除(3.3 で App 側に寄せる)。`feedback_shown` は Vercel だけに送る形で `logEvent` 経由に
- [x] 3.3 `src/editor/App.tsx`: テスト読み込み完了時に `test_opened` を 1 回。`beforeprint` の `track("print")` を `logEvent("print", …)` にし、`config`(用紙・マス寸・観点欄・観点数)と `doc`(大問数・ブロック数)と `layout.meta`(列数・overflow)から props を組む。`runAI` の冒頭で Vercel 互換の `pdf_upload`、成功・失敗の各分岐で `ai_extract`(status / reason / provider / model / calls / トークン 3 種 / duration_ms / pdf_bytes)を送る
- [x] 3.4 `src/feedback/FeedbackCard.tsx`: `feedback_submitted` / `feedback_dismissed` を `logEvent` 経由(Vercel のみ)に置換し、`@vercel/analytics` の直接 import を `src/metrics/` 以外から無くす
      - 残した 2 箇所: `src/main.tsx` の `<Analytics />`(計測スクリプトの設置であってイベント送信ではない)、`src/lp/main.ts`(紹介ページは別エントリ・React 外。`logEvent` を通すと LP のバンドルに Supabase が入ってしまう)
- [x] 3.5 `src/server/extractors.ts` の Extractor に `provider` / `model` を持たせ、`extractHandler.ts` の 200 応答に `provider` / `model` を追加する(既存の `usage` はそのまま)。`scripts/smoke-extract.mjs` の表示に 2 項目を足す

## 4. プライバシーポリシー

- [x] 4.1 `src/legal/privacy.md` を更新: 第 1 項に「利用状況の記録(操作の種類・回数・紙面設定・AI 抽出の使用量を、ブラウザごとの匿名 id とともに保存)」、第 2 項に「設問やタイトルの文章は利用状況の記録に含めない」、第 5 項に「利用状況の記録はアカウントとの結びつきを外して残す」を追記し、改定日を本文に入れる

## 5. 読み出し

- [x] 5.1 `supabase/queries/usage.sql` を書く: 主体別 AI 抽出回数の度数分布(期間指定)/ 初回から N 日以内の再訪率(anon 基準とアカウント基準の 2 段)/ `test_created` に対する同一 test_id の `print` 到達率 / `print` の props 別集計(用紙・マス寸・観点欄)/ 月次件数 / `ai_extract` の成功率と平均トークン。各クエリに 1 行の説明コメント

## 6. 検証

- [x] 6.1 e2e(`e2e/library.spec.ts` か新規 `e2e/usage-metrics.spec.ts`): Supabase の `usage_events` insert を route モックで受け、テスト作成 → 開く → 印刷で 3 イベントが同じ `test_id` と同じ `anon_id` で送られること、`props` に文字列の自由入力(タイトル等)が含まれないこと、insert 失敗(500 を返す)でも印刷フローが完了すること
- [x] 6.2 `npm run typecheck` / `npm run lint` / `npm test` / `npm run e2e` を通す(あわせて `npm run build`。LP のバンドルは 1.43 kB のままで、紹介ページに Supabase が混入していないことも確認)
- [ ] 6.3 本番デプロイ後、Supabase ダッシュボードで `usage_events` に `app_opened` と `print` が読めること、`supabase/queries/usage.sql` の各クエリがエラー無く返ることを確認する
