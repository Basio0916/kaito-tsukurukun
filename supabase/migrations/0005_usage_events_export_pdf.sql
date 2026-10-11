-- 利用イベントに PDF 出力(export_pdf)を加える。
-- event 列の CHECK 制約(列定義の inline check なので名前は usage_events_event_check)を
-- 差し替えるだけで、列・index・RLS は変えない。
alter table public.usage_events
  drop constraint if exists usage_events_event_check;

alter table public.usage_events
  add constraint usage_events_event_check check (event in (
    'app_opened', 'test_created', 'test_opened',
    'test_duplicated', 'test_deleted', 'print', 'export_xlsx', 'export_pdf', 'ai_extract'
  ));
