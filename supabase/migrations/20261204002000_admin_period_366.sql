-- ADM-C2-PERIOD-366-FIX-01: 관리자 이용 현황 기간을 끝일 포함 최대 366일로 통일 (Master msg_41ffe9cad5c3, A안)
-- 이전에는 두 날짜 차이 366 까지 받아 실제로는 달력 367일이 통과했다(문구·화면은 366일, Tester QA-ADM-C2-BACKEND-01 N1).
-- 문의 검색(20261130002000)·P4A(20261121012000)·P4(20261123001000)와 같은 기준(차이 365 이하)으로 맞춘다.
-- 바꾸는 것: 두 함수의 기간 검사식(> 366 → > 365)과 오류 문구(「끝일 포함」 덧붙임)뿐. 반환 열·권한·집계·열람 기록은 그대로다.
-- 본문은 20261119003000(admin_usage_summary)·20261204001000(admin_ai_usage)의 정의를 그대로 옮겼다.
-- create or replace 는 실행 권한(revoke/grant)을 유지한다.

-- admin_usage_summary
create or replace function public.admin_usage_summary(p_from date, p_to date)
returns table (
  workspace_id uuid, workspace_name text, owner_email text,
  tasks_created integer, artifact_versions_created integer, briefs_created integer,
  ai_runs integer, ai_cost_usd_micro bigint, assets_added integer, asset_bytes bigint, last_activity_at timestamptz
)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  t0 timestamptz;
  t1 timestamptz;
  n  integer;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 365 then
    raise exception 'VALIDATION: 기간은 시작일 ≤ 끝일, 끝일 포함 최대 366일이어야 합니다' using errcode = '22023';
  end if;
  t0 := p_from::timestamp at time zone 'Asia/Seoul';
  t1 := (p_to + 1)::timestamp at time zone 'Asia/Seoul';
  return query
  select w.id, w.name, u.email::text,
         (select count(*)::int from public.tasks x where x.workspace_id = w.id and x.created_at >= t0 and x.created_at < t1),
         (select count(*)::int from public.artifact_versions x where x.workspace_id = w.id and x.created_at >= t0 and x.created_at < t1),
         (select count(*)::int from public.content_briefs x where x.workspace_id = w.id and x.created_at >= t0 and x.created_at < t1),
         (select count(*)::int from public.brief_copy_runs x where x.workspace_id = w.id and x.created_at >= t0 and x.created_at < t1),
         (select coalesce(sum(case when x.status = 'reserved' then x.cost_estimate_usd_micro else coalesce(x.cost_usd_micro, 0) end), 0)::bigint
            from public.brief_copy_runs x where x.workspace_id = w.id and x.created_at >= t0 and x.created_at < t1),
         (select count(*)::int from public.source_assets x where x.workspace_id = w.id and x.created_at >= t0 and x.created_at < t1),
         (select coalesce(sum(x.bytes), 0)::bigint from public.source_assets x where x.workspace_id = w.id and x.created_at >= t0 and x.created_at < t1),
         (select max(e.occurred_at) from public.audit_events e where e.workspace_id = w.id)
    from public.workspaces w
    left join auth.users u on u.id = w.owner_user_id
   order by w.created_at;
  get diagnostics n = row_count;
  perform app.admin_log(me, 'admin_usage_summary', jsonb_build_object('from', p_from, 'to', p_to), n);
end $$;

-- admin_ai_usage
create or replace function public.admin_ai_usage(p_from date, p_to date)
returns table (
  workspace_id uuid, workspace_name text, provider text, model text,
  runs integer, succeeded integer, rejected integer, refused integer, failed integer,
  in_progress integer, stuck integer, accepted integer,
  input_tokens bigint, output_tokens bigint, cost_usd_micro bigint
)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  t0 timestamptz;
  t1 timestamptz;
  n  integer;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 365 then
    raise exception 'VALIDATION: 기간은 시작일 ≤ 끝일, 끝일 포함 최대 366일이어야 합니다' using errcode = '22023';
  end if;
  t0 := p_from::timestamp at time zone 'Asia/Seoul';
  t1 := (p_to + 1)::timestamp at time zone 'Asia/Seoul';
  return query
  select r.workspace_id, w.name, r.provider, r.model,
         count(*)::int,
         count(*) filter (where r.status = 'succeeded')::int,
         count(*) filter (where r.status = 'rejected')::int,
         count(*) filter (where r.status = 'refused')::int,
         count(*) filter (where r.status = 'failed')::int,
         -- 예약 뒤 10분이 지나도 마감이 없으면 멈춘 호출로 본다(서버 호출 제한 시간보다 넉넉하게)
         count(*) filter (where r.status = 'reserved' and r.created_at > now() - interval '10 minutes')::int,
         count(*) filter (where r.status = 'reserved' and r.created_at <= now() - interval '10 minutes')::int,
         count(*) filter (where r.accepted_variant is not null)::int,
         coalesce(sum(r.input_tokens), 0)::bigint,
         coalesce(sum(r.output_tokens), 0)::bigint,
         coalesce(sum(case when r.status = 'reserved' then r.cost_estimate_usd_micro else coalesce(r.cost_usd_micro, 0) end), 0)::bigint
    from public.brief_copy_runs r
    join public.workspaces w on w.id = r.workspace_id
   where r.created_at >= t0 and r.created_at < t1
   group by r.workspace_id, w.name, w.created_at, r.provider, r.model
   order by w.created_at, r.provider, r.model;
  get diagnostics n = row_count;
  perform app.admin_log(me, 'admin_ai_usage', jsonb_build_object('from', p_from, 'to', p_to), n);
end $$;
