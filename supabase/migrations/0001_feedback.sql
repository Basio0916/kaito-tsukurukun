-- フィードバック保存テーブル。
-- クライアント(anon キー)から直接 insert する。RLS で insert のみを許可し、
-- select は誰にも許可しない(読むのは Supabase ダッシュボード = service role)。
-- 入力の妥当性はアプリではなく DB の CHECK 制約で担保する。

create table if not exists public.feedback (
  id          uuid primary key default gen_random_uuid(),
  -- アカウント機能(後続 change)で埋める。ゲスト送信を残すため nullable のままにする。
  user_id     uuid,
  -- 送信元のテスト。ローカルのテスト id も UUID なので、アカウント移送後も一致する。
  test_id     uuid,
  trigger     text not null check (trigger in ('after_print', 'manual')),
  -- この解答用紙を作るのにかかった時間。表示文言ではなく安定したコードで持つ
  -- (文言を変えても過去データと突き合わせられる)。
  minutes     text check (minutes is null or minutes in ('lte5', '5to15', '15to30', '30to60', 'gt60')),
  -- つくるくん自体の使い勝手について
  usability   text check (usability is null or char_length(usability) <= 2000),
  -- 他に毎回 30 分以上かかる嫌な作業と、その今のやり方
  pain        text check (pain is null or char_length(pain) <= 2000),
  -- 後日アカウントのメールアドレス宛に連絡してよいか。連絡先の文字列は預からない。
  contact_ok  boolean not null default false,
  user_agent  text check (user_agent is null or char_length(user_agent) <= 500),
  app_version text check (app_version is null or char_length(app_version) <= 100),
  created_at  timestamptz not null default now(),
  -- 空送信は受け付けない(所要時間か自由記述のいずれかに入力があること。
  -- 連絡同意のチェックだけでは中身が無いので受けない)
  constraint feedback_not_empty check (
    coalesce(minutes, nullif(btrim(usability), ''), nullif(btrim(pain), '')) is not null
  )
);

create index if not exists feedback_created_at_idx on public.feedback (created_at desc);

alter table public.feedback enable row level security;

-- 匿名・ログイン済みのどちらからも insert できる。select / update / delete の
-- ポリシーは作らない = anon からは読めない・消せない。
drop policy if exists "feedback_insert_anyone" on public.feedback;
create policy "feedback_insert_anyone"
  on public.feedback
  for insert
  to anon, authenticated
  with check (true);
