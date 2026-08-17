-- 利用状況の読み方(usage_events)。Supabase ダッシュボードの SQL Editor に貼って使う。
-- 管理 UI は作っていないので、ここが唯一の読み口。
--
-- 主体の数え方は 2 通りある:
--   anon_id  = ブラウザ単位。未ログインでも数えられるが、端末を変えると別人になる。
--   user_id  = アカウント単位。複数端末の同一人物を束ねられるが、ログイン中の行だけ。
-- 既定は anon_id。アカウント基準で見たいときは user_id 版を使う。
--
-- 期間はどれも「直近 N 日」で書いてある。数字を変えて使う。
--
-- どのクエリも開発中の行(app_version = 'dev')を除いてある。ローカルの
-- `npm run dev` は .env の値でこの本番プロジェクトに直接書くため、動作確認の操作が
-- そのまま先生 1 人ぶんの利用として混ざるのを避ける。本番(Vercel)の行には
-- コミット SHA が入るので、除外条件に引っかからない。
-- 開発中の行も含めて見たいときは `app_version is distinct from 'dev'` を外す。
-- (is distinct from にしてあるのは、app_version が入らなかった行を落とさないため。)


-- ────────────────────────────────────────────────────────────────
-- ai_extract_per_subject: 1 主体あたりの AI 抽出回数の度数分布(直近 365 日)
--   「N 回使った人が何人いるか」。有料化の線を引くならどこか、を裾から読む。
-- ────────────────────────────────────────────────────────────────
with per_subject as (
  select anon_id, count(*) as uses
  from public.usage_events
  where event = 'ai_extract'
    and created_at >= now() - interval '365 days'
    and app_version is distinct from 'dev'
  group by anon_id
)
select uses as 抽出回数, count(*) as 人数
from per_subject
group by uses
order by uses;

-- 同じものをアカウント基準で(複数端末の同一人物を 1 と数える)。
with per_user as (
  select user_id, count(*) as uses
  from public.usage_events
  where event = 'ai_extract'
    and user_id is not null
    and created_at >= now() - interval '365 days'
    and app_version is distinct from 'dev'
  group by user_id
)
select uses as 抽出回数, count(*) as 人数
from per_user
group by uses
order by uses;


-- ────────────────────────────────────────────────────────────────
-- retention: 一度使った人が戻ってきたか(直近 365 日)
--   初回のイベントから 24 時間より後にもイベントがある主体の割合。
--   「1 回試して終わり」と「常用」の比率。
-- ────────────────────────────────────────────────────────────────
with spans as (
  select anon_id, min(created_at) as first_at, max(created_at) as last_at
  from public.usage_events
  where created_at >= now() - interval '365 days'
    and app_version is distinct from 'dev'
  group by anon_id
)
select
  count(*)                                                          as 主体数,
  count(*) filter (where last_at > first_at + interval '24 hours')  as 再訪した主体数,
  round(100.0 * count(*) filter (where last_at > first_at + interval '24 hours')
        / nullif(count(*), 0), 1)                                   as 再訪率_percent
from spans;


-- ────────────────────────────────────────────────────────────────
-- print_reach: 作ったテストのうち、印刷まで行った割合(直近 365 日)
--   作成しただけで離脱したか、紙になったか。
-- ────────────────────────────────────────────────────────────────
with created as (
  select distinct test_id
  from public.usage_events
  where event = 'test_created' and test_id is not null
    and created_at >= now() - interval '365 days'
    and app_version is distinct from 'dev'
),
printed as (
  select distinct test_id
  from public.usage_events
  where event = 'print' and test_id is not null
    and app_version is distinct from 'dev'
)
select
  (select count(*) from created)                                             as 作成されたテスト数,
  (select count(*) from created c where exists
     (select 1 from printed p where p.test_id = c.test_id))                  as 印刷まで行った数,
  round(100.0 * (select count(*) from created c where exists
     (select 1 from printed p where p.test_id = c.test_id))
     / nullif((select count(*) from created), 0), 1)                         as 到達率_percent;


-- ────────────────────────────────────────────────────────────────
-- print_settings: どの紙面設定が使われているか(直近 365 日の印刷)
--   型(テンプレート)を増やすときの判断材料。
-- ────────────────────────────────────────────────────────────────
select
  props ->> 'paper_size'                       as 用紙,
  (props ->> 'cell_mm')::numeric               as マス寸mm,
  (props ->> 'rubric_on')::boolean             as 観点欄,
  coalesce(props ->> 'rubric_band', '(旧)')    as 下帯,
  coalesce((props ->> 'show_points')::boolean, false)    as 配点印字,
  coalesce((props ->> 'kanten_totals')::boolean, false)  as 観点別合計,
  coalesce(props ->> 'title_size', 'm')        as タイトル文字,
  coalesce(props ->> 'name_size', 'm')         as 氏名欄文字,
  count(*)                                     as 印刷回数,
  count(distinct anon_id)                      as 主体数,
  round(avg((props ->> 'columns')::numeric), 1)                        as 平均列数,
  count(*) filter (where (props ->> 'overflow')::boolean)              as はみ出した回数
from public.usage_events
where event = 'print'
  and created_at >= now() - interval '365 days'
  and app_version is distinct from 'dev'
group by 1, 2, 3, 4, 5, 6, 7, 8
order by 印刷回数 desc;


-- ────────────────────────────────────────────────────────────────
-- monthly: 月ごとの利用量(季節性。定期テスト前に寄るはず)
-- ────────────────────────────────────────────────────────────────
select
  date_trunc('month', created_at at time zone 'Asia/Tokyo') as 月,
  count(*) filter (where event = 'app_opened')              as 起動,
  count(*) filter (where event = 'test_created')            as 作成,
  count(*) filter (where event = 'print')                   as 印刷,
  count(*) filter (where event = 'ai_extract')              as AI抽出,
  count(distinct anon_id)                                   as 主体数
from public.usage_events
where app_version is distinct from 'dev'
group by 1
order by 1 desc;


-- ────────────────────────────────────────────────────────────────
-- ai_extract_cost: AI 抽出の成功率と 1 回あたりのトークン(直近 365 日)
--   1 回いくらかかっているかの実測。単価はプロバイダの料金表と突き合わせる。
--   失敗した試行にはプロバイダ名が入らないので、プロバイダが空の行=失敗ぶん。
--   内訳は次の「失敗の内訳」で見る。
-- ────────────────────────────────────────────────────────────────
select
  props ->> 'provider'                                                  as プロバイダ,
  props ->> 'model'                                                     as モデル,
  count(*)                                                              as 試行回数,
  count(*) filter (where props ->> 'status' = 'ok')                     as 成功,
  round(100.0 * count(*) filter (where props ->> 'status' = 'ok')
        / nullif(count(*), 0), 1)                                       as 成功率_percent,
  round(avg((props ->> 'input_tokens')::numeric)
        filter (where props ->> 'status' = 'ok'), 0)                    as 平均input,
  round(avg((props ->> 'cache_read_tokens')::numeric)
        filter (where props ->> 'status' = 'ok'), 0)                    as 平均cache_read,
  round(avg((props ->> 'output_tokens')::numeric)
        filter (where props ->> 'status' = 'ok'), 0)                    as 平均output,
  round(avg((props ->> 'duration_ms')::numeric)
        filter (where props ->> 'status' = 'ok') / 1000, 1)             as 平均秒
from public.usage_events
where event = 'ai_extract'
  and created_at >= now() - interval '365 days'
  and app_version is distinct from 'dev'
group by 1, 2
order by 試行回数 desc;

-- 失敗の内訳(何が原因で自動作成に失敗しているか)。
select
  props ->> 'reason' as 失敗の分類,
  count(*)           as 件数
from public.usage_events
where event = 'ai_extract'
  and props ->> 'status' = 'error'
  and created_at >= now() - interval '365 days'
  and app_version is distinct from 'dev'
group by 1
order by 件数 desc;


-- ────────────────────────────────────────────────────────────────
-- dev_rows: 開発中に書き込んだ行(ローカルの動作確認ぶん)を確かめる用。
--   上の集計から除いているのがこれ。配線の確認にも使う。
-- ────────────────────────────────────────────────────────────────
select event, count(*) as 件数, max(created_at) as 最終
from public.usage_events
where app_version = 'dev'
group by event
order by 最終 desc;
