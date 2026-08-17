-- 利用イベント。誰がどれくらい使っているかを「操作の種類と数値」だけで記録する。
-- クライアント(anon キー)から直接 insert する。RLS で insert のみを許可し、
-- select は誰にも許可しない(読むのは Supabase ダッシュボード = service role)。
--
-- 記録しないもの: 設問の文章・テストのタイトル・問題用紙 PDF の内容・生徒に関する情報。
-- props に入れてよいキーはクライアント側の型(src/metrics/events.ts)で固定する。
-- ここでは「オブジェクトであること」と総量だけを DB 側の防波堤として持つ。

create table if not exists public.usage_events (
  id          uuid primary key default gen_random_uuid(),
  -- ブラウザごとの匿名 id(localStorage。本人特定情報から導出しない)。
  -- 未ログインでも主体を数えられるようにするため not null。
  anon_id     uuid not null,
  -- ログイン中のみ。退会時は結びつきだけ外し、行は匿名の記録として残す。
  user_id     uuid references auth.users(id) on delete set null,
  event       text not null check (event in (
    'app_opened', 'test_created', 'test_opened',
    'test_duplicated', 'test_deleted', 'print', 'ai_extract'
  )),
  -- 発生元のテスト(あれば)。作成 → 印刷の到達率を同じ id で追える。
  test_id     uuid,
  -- 種別ごとの数値・列挙のみ。自由入力のテキストは入れない。
  -- pg_column_size は stable のため CHECK に使えない。テキスト長で総量を抑える。
  props       jsonb not null default '{}'::jsonb
                check (jsonb_typeof(props) = 'object' and char_length(props::text) <= 2048),
  app_version text check (app_version is null or char_length(app_version) <= 100),
  created_at  timestamptz not null default now()
);

-- 月次の集計。
create index if not exists usage_events_created_at_idx
  on public.usage_events (created_at desc);
-- 主体ごとの回数分布・継続率(匿名 id 基準)。
create index if not exists usage_events_anon_created_idx
  on public.usage_events (anon_id, created_at);
-- アカウント基準の集計(複数端末の同一人物を束ねる)。
create index if not exists usage_events_user_created_idx
  on public.usage_events (user_id, created_at)
  where user_id is not null;

alter table public.usage_events enable row level security;

-- 匿名・ログイン済みのどちらからも insert できる。select / update / delete の
-- ポリシーは作らない = anon からは読めない・変えられない・消せない。
drop policy if exists "usage_events_insert_anyone" on public.usage_events;
create policy "usage_events_insert_anyone"
  on public.usage_events
  for insert
  to anon, authenticated
  with check (true);
