## 1. Supabase 導入

- [ ] 1.1 `@supabase/supabase-js` を追加し、`src/lib/supabase.ts` で `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` からクライアントを作る(未設定なら null を返し、送信 UI は「送信できません」扱い)
- [ ] 1.2 `supabase/migrations/0001_feedback.sql` を書く: `feedback` テーブル(design D2 の列と CHECK 制約)、RLS 有効化、anon/authenticated の insert のみ許可ポリシー
- [ ] 1.3 `docs/deploy.md` に Supabase プロジェクト作成・マイグレーション適用・環境変数(anon 2 つ=Vite 公開 / `SUPABASE_SERVICE_ROLE_KEY`=サーバーのみ)の手順を追記
- [ ] 1.4 `.env.example` に上記 3 変数を追加する

## 2. フィードバック送信

- [ ] 2.1 `src/model/types.ts` の `SavedTest` に `feedbackAskedAt?: string` を追加し、`localTestStore` の複製で引き継がないようにする(vitest でカバー)
- [ ] 2.2 `src/feedback/submitFeedback.ts` を書く: 3 欄 + trigger + testId + userAgent + appVersion を `feedback` に insert。全欄空は投げる前に弾く(vitest でカバー)
- [ ] 2.3 `src/feedback/FeedbackCard.tsx` を作る: 3 欄・注意書き(design D9)・送信 / 閉じる・失敗時の保持と再送(design D6)
- [ ] 2.4 `App.tsx` の `afterprint` 購読で、`feedbackAskedAt` が無いテストならカードを表示し、その時点で `feedbackAskedAt` を保存する(design D3 / D4)
- [ ] 2.5 `Toolbar.tsx` と管理画面のヘッダに「ご意見」ボタンを置き、`trigger: 'manual'` で同じカードを開く

## 3. 休止防止

- [ ] 3.1 `api/health.ts` を作る: service role キーで `feedback` を 1 件 select し、成否を JSON で返す(キー未設定は 500)
- [ ] 3.2 `vercel.json` に `crons`(週 1 回 `/api/health`)を追加する
- [ ] 3.3 ビルド成果物に `SUPABASE_SERVICE_ROLE_KEY` の値が含まれないことを確認する手順を `docs/deploy.md` のチェックリストに加える

## 4. 計測

- [ ] 4.1 `track` イベントを追加する: 管理画面で `test_created` / `test_reopened` / `test_duplicated`、カードで `feedback_shown` / `feedback_submitted` / `feedback_dismissed`(プロパティは `trigger` のみ)

## 5. 検証

- [ ] 5.1 e2e: 印刷 → カード表示 → 閉じる → 再印刷で非表示、複製先で再表示(Supabase は route モックで insert を受ける)
- [ ] 5.2 e2e: 全欄空で送信できない、1 欄入力で送信できる、失敗時に内容が残り再送できる
- [ ] 5.3 `npm run typecheck` / `npm run lint` / `npm test` / `npm run e2e` を通す
- [ ] 5.4 本番デプロイ後、`api/health` を手で叩いて疎通確認し、Supabase ダッシュボードでテスト送信 1 件が読めることを確認する
