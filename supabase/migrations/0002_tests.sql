-- アカウントに保存するテスト。
-- クライアント(anon キー + ログインセッション)から直接読み書きし、
-- 誰の行かは RLS(user_id = auth.uid())だけで決める。
-- doc / config の中身は DB で解釈しない(スキーマ進化はアプリ側の責務。
-- EditorDoc.version で判別する)。

create table if not exists public.tests (
  id         uuid primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  doc        jsonb not null,
  config     jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 一覧は user_id で引いて updated_at 降順に並べる。
create index if not exists tests_user_updated_idx on public.tests (user_id, updated_at desc);

alter table public.tests enable row level security;

-- 自分の行だけ読み書きできる。他人の行は存在自体が見えない。
drop policy if exists "tests_select_own" on public.tests;
create policy "tests_select_own" on public.tests
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "tests_insert_own" on public.tests;
create policy "tests_insert_own" on public.tests
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "tests_update_own" on public.tests;
create policy "tests_update_own" on public.tests
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "tests_delete_own" on public.tests;
create policy "tests_delete_own" on public.tests
  for delete to authenticated using (user_id = auth.uid());

-- 退会(auth.users の削除)でフィードバックは消さず、送信者だけ切り離す。
-- 本文は改善の材料として残す(プライバシーポリシーに明記する)。
alter table public.feedback
  drop constraint if exists feedback_user_id_fkey;
alter table public.feedback
  add constraint feedback_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete set null;
