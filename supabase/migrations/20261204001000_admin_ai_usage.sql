-- ADM-C2-IMPL-01: 관리자 AI 사용량 읽기 (설계 Plan/Claude-Backend-20261204/ADM-C2-PREP-01.md 2절)
-- 읽기 전용 정의자 RPC 2개. 표·정책·기존 함수는 바꾸지 않는다.
--   1) admin_ai_usage(p_from, p_to): 업무실 × 공급자 × 모델별 상태 개수·토큰·비용 (한국 날짜, 끝일 포함, 최대 366일)
--   2) admin_ai_month_status(): 업무실별 이번 달 비용과 월 상한, 오늘 생성 횟수와 하루 한도
-- 비용 규칙은 admin_usage_summary 와 같다: 마감 행은 실제 비용, 예약(reserved) 행은 예약 때 추정치.
-- 상한·한도 숫자는 app.brief_copy_limits() 에서 읽어 두 곳에 적지 않는다.
-- 글 내용(variants·problems)은 읽지 않는다. 주인님 결정이 필요한 경고 기준(%)·알림은 여기에 없다.

-- 1) 기간 집계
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
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'VALIDATION: 기간은 시작일 ≤ 끝일, 최대 366일이어야 합니다' using errcode = '22023';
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
revoke execute on function public.admin_ai_usage(date, date) from public, anon;
grant execute on function public.admin_ai_usage(date, date) to authenticated;

-- 2) 이번 달·오늘 한도 대비 (한국 날짜 기준, reserve_brief_copy_run 의 한도 검사와 같은 기준)
create or replace function public.admin_ai_month_status()
returns table (
  workspace_id uuid, workspace_name text,
  month_cost_usd_micro bigint, monthly_cap_usd_micro bigint,
  today_runs integer, daily_runs_limit integer
)
language plpgsql security definer set search_path = '' as $$
declare
  me   uuid := app.assert_admin();
  lim  record;
  kst  date := (now() at time zone 'Asia/Seoul')::date;
  m0   timestamptz := date_trunc('month', kst::timestamp) at time zone 'Asia/Seoul';
  d0   timestamptz := kst::timestamp at time zone 'Asia/Seoul';
  n    integer;
begin
  select * into lim from app.brief_copy_limits();
  return query
  select w.id, w.name,
         coalesce((select sum(case when r.status = 'reserved' then r.cost_estimate_usd_micro else coalesce(r.cost_usd_micro, 0) end)
                     from public.brief_copy_runs r where r.workspace_id = w.id and r.created_at >= m0), 0)::bigint,
         lim.monthly_cap_usd_micro,
         (select count(*)::int from public.brief_copy_runs r where r.workspace_id = w.id and r.created_at >= d0),
         lim.daily_runs
    from public.workspaces w
   order by w.created_at;
  get diagnostics n = row_count;
  perform app.admin_log(me, 'admin_ai_month_status', '{}'::jsonb, n);
end $$;
revoke execute on function public.admin_ai_month_status() from public, anon;
grant execute on function public.admin_ai_month_status() to authenticated;
