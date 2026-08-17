## Context

- 計測の現状: `@vercel/analytics` の `track()` が `src/editor/App.tsx`(print / pdf_upload / pdf_generate_complete / feedback_shown)、`src/library/LibraryPage.tsx`(test_created / test_duplicated / test_reopened / feedback_shown)、`src/feedback/FeedbackCard.tsx`(feedback_submitted / feedback_dismissed)に散在。集計値しか見えず、主体ごとの分布・トークン数・紙面設定は取れない。
- Supabase は `feedback` テーブル(0001)と `tests`(0002)で導入済み。クライアントは anon キーで直 insert、RLS で insert のみ許可、退会は `on delete set null` で結びつきだけ外す、というパターンが `feedback` にある。`src/lib/supabase.ts` の `getSupabase()` は未設定時 null。
- ログイン状態は `useSession()`(`userId`)。テスト id は UUID(ローカルもリモートも)。
- `/api/extract` は 200 応答に `{ extraction, usage: CallUsage[] }` を返す(`src/server/extractHandler.ts`)。`CallUsage` は stage / input / cache_creation / cache_read / output トークン。プロバイダ・モデル名は応答に無い。
- 印刷は `window` の `beforeprint` を単一の計測点にしている(App.tsx)。レイアウト結果 `layout.meta`(`totalColumns` / `overflow.exceeded` / `H`)は同じコンポーネントにある。
- 制約(CLAUDE.md / 方針): 生徒の個人情報を扱わない、未実施テストの内容をサーバーに保存しない、`src/model` は React 非依存、service role キーは `api/` だけ。

## Goals / Non-Goals

**Goals:**
- 秋のシーズン開始前に入り、以後の実利用を主体単位で取りこぼさない。
- 計測の呼び出し口を 1 つにし、記録先(Supabase / Vercel)を呼び出し側から隠す。
- 記録項目を型と許可リストで固定し、「内容を含まない」を構造で守る。

**Non-Goals:**
- 管理 UI・ダッシュボード(Supabase の SQL で読む)。
- サーバー側での抽出回数の記録・レート制限(将来の年上限や濫用対策はこの記録では行わない。§Decisions 1 参照)。
- フィードバック(`feedback` テーブル)の項目変更。
- 既存 Vercel Analytics の廃止(イベント名の互換は保つ)。

## Decisions

### 1. すべてクライアントから記録する(AI 抽出も)
- 決定: 全イベントを `logEvent()` から anon キーで `usage_events` に insert する。AI 抽出も、応答の `usage` と `provider` / `model` をクライアントで受けて記録する。
- 理由: 記録経路が 1 本で済み、service role や新しい API を増やさない。`feedback` と同じ RLS パターンを再利用できる。失敗した抽出もクライアントの catch で `status: "error"` として記録できる。
- 代替: `api/extract` でサーバー側に記録(service role)。コスト計上の正確さは上がるが、主体の識別にクライアントからの id 送信か認証が要り、経路が 2 本になる。請求の正はどのみち Google/Anthropic 側にあるので、クライアント記録で十分。将来レート制限を本気でやる時に、その時点でサーバー記録を足す。
- 影響: `/api/extract` の 200 応答に `provider` / `model` を追加する(Extractor インタフェースに `provider` / `model` を持たせ、handler が載せる)。

### 2. `logEvent()` 一箇所に集約し、Vercel `track()` もその中で呼ぶ
- 決定: `src/metrics/logEvent.ts` に `logEvent(name, props?)` を置き、Supabase への insert と Vercel `track(name, props)` の両方をここで行う。既存の `track()` 直接呼び出しはすべて `logEvent()` に置き換える。
- 理由: 呼び出し側が記録先を知らなくてよく、イベント名の一貫性が 1 ファイルで保てる。Vercel 側のイベント名は現行のまま(`print` / `pdf_upload` など)にし、ダッシュボードの継続性を保つ。
- 代替: Vercel を廃止して Supabase だけ。ダッシュボードの手軽さを失うだけで得るものが無い。
- 名前の対応: Supabase 側の `event` は語彙を揃えて `app_opened` / `test_created` / `test_opened` / `test_duplicated` / `test_deleted` / `print` / `ai_extract` とし、Vercel へは既存名(`test_reopened` / `pdf_upload` / `pdf_generate_complete`)を対応表で送る。`feedback_*` は Vercel だけに送る(本体は `feedback` テーブルに残るので二重に持たない)。

### 3. テーブル `usage_events` は「主体 + 種別 + 許可された props」
```sql
create table public.usage_events (
  id          uuid primary key default gen_random_uuid(),
  anon_id     uuid not null,                       -- ブラウザごとの匿名 id
  user_id     uuid references auth.users(id) on delete set null,
  event       text not null check (event in ('app_opened','test_created','test_opened',
                                             'test_duplicated','test_deleted','print','ai_extract')),
  test_id     uuid,
  props       jsonb not null default '{}'::jsonb,  -- 種別ごとの許可リスト(下記)
  app_version text check (app_version is null or char_length(app_version) <= 100),
  created_at  timestamptz not null default now()
);
-- index: (created_at desc), (anon_id, created_at), (user_id, created_at)
-- RLS: insert to anon, authenticated with check (true)。select/update/delete のポリシーは作らない。
-- props の総サイズを CHECK で抑える(例: pg_column_size(props) <= 2048)。
```
- `props` の許可リスト(クライアントの型で固定し、それ以外のキーは送らない):
  - `print`: `paper_size` ('A3'|'B4'|'A4'), `cell_mm` (number), `rubric_on` (bool), `rubric_count` (int), `sections` (int), `blocks` (int), `columns` (int), `overflow` (bool)
  - `ai_extract`: `status` ('ok'|'error'), `reason` (失敗時の分類。既存の `reason` 文字列や HTTP ステータス由来の短いコード), `provider` ('anthropic'|'gemini'), `model` (string), `calls` (int), `input_tokens` / `cache_read_tokens` / `output_tokens` (int), `duration_ms` (int), `pdf_bytes` (int)
  - `test_created`: `source` ('blank'|'seeded_sample')(判別できる範囲で)
  - 他は props 無し
- 理由: 列を増やさず種別ごとの数値を jsonb で持ち、集計は SQL 側の `props->>'…'` で行う。許可リストは TypeScript の判別共用体で表現し、`logEvent` の引数型がそのまま「保存されうる情報の全体」になる。テキスト自由入力のキーは一切作らない(タイトル等が紛れ込む経路を持たない)。
- 代替: 種別ごとにテーブルを分ける。読みやすいが 7 種類で分けるほどではない。
- 退会: `user_id` を `on delete set null`(feedback と同じ)。行は残る。

### 4. 匿名 id はブラウザ単位・ランダム UUID・localStorage
- 決定: `src/metrics/anonId.ts`。キー `kaito-tsukurukun:anonId`(既存キーの流儀に合わせる)。初回に `crypto.randomUUID()` で生成して保存、以後同じ値。localStorage に書けない環境ではセッション内だけの値を使う。保存値が UUID の形でなければ作り直す(DB の uuid 列に壊れた値を渡さない)。`crypto.randomUUID()` 自体が使えない環境では `null` を返し、呼び出し側は記録を諦める。
- 理由: 継続率と「ログイン前→後」の突き合わせに要る。本人特定情報から導出しないので、単体では誰かは分からない。
- 代替: Supabase の匿名認証。認証層を触ることになり、未ログイン利用の設計(1 件まで)にも影響するので採らない。
- 注意: `migrateLocalToRemote`(ログイン時のローカル→アカウント移送)と同じく、匿名 id と `user_id` の対応は「同じ行に両方が入る」ことで得られる。別途の対応表は作らない。

### 5. 記録は fire-and-forget、UI をブロックしない
- 決定: `logEvent` は Promise を返さず(void)、内部で `insert` を投げて失敗は握りつぶす(開発時のみ `console.debug`)。`getSupabase()` が null なら Supabase 側は no-op。バッチやキューは持たない。
- 理由: 記録が印刷や抽出を遅らせたり失敗させたりしてはならない(spec「記録は利用を妨げない」)。量は多くても 1 セッション数十件で、まとめる必要が無い。
- トレードオフ: ページを閉じる直前の insert は落ちうる。印刷は `beforeprint` の時点で送るので実害は小さい。

### 6. 計測点の置き場所
- `app_opened`: `/app` 配下のルートが最初にマウントされた時に 1 回(`main.tsx` の Router 直下か `SessionProvider` 直下)。フィクスチャ表示(`?fixture=`)では送らない。
- `test_created` / `test_duplicated` / `test_deleted` / `test_opened`: `LibraryPage.tsx` の各操作(既存の `track` 位置)+ 削除ハンドラ。エディタを URL 直打ちで開いた場合も `test_opened` を出したいので、`App.tsx` のテスト読み込み完了時に 1 回にする(LibraryPage 側の `test_reopened` は削除し、二重計上を避ける)。
- `print`: `App.tsx` の `beforeprint` 購読(既存の位置)。`config` と `layout.meta` から props を組む。
- `ai_extract`: `App.tsx` の `runAI` の成功・失敗の両分岐。開始時刻を控えて `duration_ms` を出す。`pdf_upload` は Vercel 側の互換のため `logEvent` 内で `ai_extract` の開始点として送るのではなく、`runAI` 冒頭で Vercel にだけ送る補助イベントとして残す(Supabase には成否確定後の 1 行だけ)。

### 7. 読み出しは SQL を同梱する
- `supabase/queries/usage.sql` に、spec「利用者ごとの分布として読める」の各項目に対応するクエリを置く: 主体別 AI 抽出回数の度数分布(期間指定)、初回から N 日以内に 2 回目の `app_opened` があった主体の割合、`test_created` に対する同一 test_id の `print` の到達率、`print` の props 別集計(用紙・マス寸・観点欄)、月次件数、`ai_extract` の平均トークン・成功率。
- 主体キーは `coalesce(user_id::text, anon_id::text)` ではなく、まず `anon_id` で数え、`user_id` を持つ行から「同一 user の複数 anon」を束ねる 2 段にする(別端末の同一人物を 1 と数える)。

## Risks / Trade-offs

- [anon キーで誰でも insert できる → ゴミ行を流し込める] → feedback と同じ前提。CHECK 制約(event の列挙、props サイズ上限)で形は守る。集計時に極端な外れ値は除外する。量が問題になったら Vercel 側の IP レート制限を検討。
- [Vercel Analytics のカスタムイベントが現行プランで記録されていない可能性] → 本 change で Supabase 側が主になるので影響なし。Vercel への送信は互換のために残すだけ。
- [`props` に将来だれかがテキストを足す] → 型で許可リストを表現し、`logEvent` 以外から insert する経路を作らない。レビュー観点として `docs/` に「文字列キーを増やす時は個人情報・内容を含まないことを確認」と 1 行残す。
- [匿名 id の削除・ブラウザ変更で継続率が過小になる] → 既知の限界として集計側で「アカウント持ちの継続率」を別に出す。
- [ページ離脱直前のイベント欠落] → 上記 5。`test_deleted` などは操作直後に送るので実害は小さい。
- [プライバシーポリシー更新の周知] → 登録時同意の対象文書が変わる。ポリシー §7 の「本サービス上でお知らせ」に従い、変更日を本文に入れる。

## Migration Plan

1. `supabase/migrations/0003_usage_events.sql` を作り、`supabase db push`(手順は `docs/deploy.md` の既存節に倣う)。テーブルが無くても insert が失敗するだけでアプリは動く(握りつぶす)。
2. アプリをデプロイ。環境変数の追加なし。
3. ロールバック: アプリを戻せば送信が止まる。テーブルは残してよい(読み専用のログ)。

## Open Questions

- ~~`test_created.source` の判別~~ **解決(実装時)**: `bootstrap` が投入する seeded sample は記録しない。`test_created` は `LibraryPage` の「新規作成」だけが出し、`source: 'blank'` が入る。理由: サンプルは先生の意思で作ったものではなく、これを作成に数えると印刷到達率(§7 の `print_reach`)の分母が水増しされる。`source` は型と DB の許可リストに `seeded_sample` を残してあるので、後から数えたくなったら値を足すだけでよい。
