## Why

2026 年秋〜冬は無課金で運用し、課金の設計は「誰がどれくらい使うか」の分布を見てから行うと決めた(`docs/strategy-growth-monetization.md` §0・§9)。しかし今の計測は Vercel Web Analytics のカスタムイベント(`print` / `pdf_upload` / `test_created` など)の集計値だけで、**利用者ごとの回数分布・継続率・AI 抽出 1 回あたりの実コスト・どの紙面設定が使われているか**が取れない。秋の実利用を取りこぼすと冬の判断材料が無くなるので、シーズン前に入れる。

## What Changes

- **利用イベントを Supabase に記録する**: 新テーブル `usage_events`。記録するのは **操作の種類と回数(と紙面設定・トークン数のような数値)だけ**。生徒の情報・問題用紙 PDF の内容・設問の文章は一切含めない。
- **記録するイベント**: アプリを開いた / テストの作成・開く・複製・削除 / 印刷(その時点の紙面設定と紙面の規模を添える) / AI 抽出(成功・失敗、失敗理由、プロバイダ・モデル、入出力トークン数、所要時間、PDF サイズ)。
- **主体の識別**: ログイン済みは `user_id`。未ログインを含めて全イベントにブラウザごとの**匿名 id**(ランダムな UUID を localStorage に保持)を添え、ログイン前後の同一ブラウザを突き合わせられるようにする。
- **計測の入口を 1 つにする**: `logEvent()` を新設し、既存の Vercel `track()` 呼び出し箇所をこれに置き換える(Vercel への送信は `logEvent` の中で続ける。外形は変えない)。
- **AI 抽出の応答にプロバイダとモデル名を含める**(`/api/extract` の 200 応答に `provider` / `model` を追加。既存の `usage` はそのまま)。
- **読み方を用意する**: 分布・継続率・印刷到達率・型別利用比・季節性を出す SQL を `supabase/queries/` に置く。管理 UI は作らない(Supabase ダッシュボードで読む)。
- **プライバシーポリシーの更新**: 操作の種類・回数を匿名 id とともに記録すること、退会時にアカウントとの結びつきを外して残すことを明記する。
- **退会時の扱い**: `usage_events.user_id` は退会で null になり、行は残る(feedback と同じ)。

## Capabilities

### New Capabilities
- `usage-metrics`: 何を・いつ・どの主体で記録するか、記録しないもの、失敗時に UI を妨げないこと、退会時の扱い、読み出しの前提。

### Modified Capabilities
- `legal-pages`: プライバシーポリシーに明記すべき事項に「利用状況の記録(操作の種類・回数を匿名 id とともに保存する、退会時は結びつきを外して残す)」を加える。

## Impact

- 新規: `supabase/migrations/0003_usage_events.sql`(テーブル・CHECK・index・RLS insert のみ・退会時 `on delete set null`)。
- 新規: `src/metrics/`(`logEvent` / 匿名 id / イベント定義とプロパティの許可リスト)。React 非依存。
- 変更: `src/editor/App.tsx` / `src/library/LibraryPage.tsx` / `src/feedback/FeedbackCard.tsx` の `track()` 呼び出しを `logEvent()` に置換。`App.tsx` の印刷購読・AI 抽出フローで紙面設定・usage を添える。`main.tsx`(または `/app` のルート)で `app_opened`。
- 変更: `src/server/extractHandler.ts` の 200 応答に `provider` / `model` を追加(`extractors.ts` の Extractor が名乗る)。
- 変更: `src/legal/privacy.md` の第 1 項・第 3 項・第 5 項。
- 新規: `supabase/queries/usage.sql`(読み出し SQL)。`docs/deploy.md` にマイグレーション適用と読み方を 1 節。
- 依存追加なし(`@supabase/supabase-js` は導入済み)。環境変数の追加なし。
- 前提: `feedback-collection`(Supabase 導入)と `accounts-and-sync`(ログイン・退会)が入っていること(いずれも実装済み)。
