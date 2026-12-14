-- ⚠ 배포 순서(Codex-master msg_86ae3c7e2fcb): 기준은 RELEASE-85 통합본 47122b1(migration 85). Autokit 20261211005000~009000 보다 먼저 운영에 적용하지 않는다.
--   먼저 가면 Autokit 이 이력보다 낮은 번호가 되어 db push 가 --include-all 을 요구한다. 순서를 바꿔야 하면 이름을 바꾸지 말고 Master 에 순서 변경안을 낸다.
-- 운영 사용은 서버 전용 환경 변수 IMAGE_ANALYSIS_ENABLED=on + Vercel 운영 배포에서만 켜진다(기본 꺼짐, src/features/image-analysis/server.ts). DB 만 들어가도 외부 호출은 없다.
-- AUTOKIT-IMG-IMPL-01: 자료실 이미지 AI 분석 1단계 (설계 Plan/Claude-Analysis-20261210/AUTOKIT-IMG-DESIGN-01.md, Codex-master msg_b6ac43e880aa)
--
-- 바뀌는 것
--   1) image_analysis_runs: 분석 1번 = 1행. 예약 → 마감(성공·검사 탈락·거절·실패). 외부로 보낸 이미지·프롬프트는 저장하지 않는다.
--      select 만 본인 업무실, 쓰기는 서명된 정의자 RPC 2개만.
--   2) 한도(app.image_analysis_limits): 업무실 하루(Asia/Seoul) 20번, 같은 자산 60초에 1번, 같은 입력 10분 재사용,
--      대상은 PNG·JPEG·WEBP 5MB 이하·저장 완료·휴지통 아님. 예약 추정은 그 모델 요금으로 입력 6,000 + 출력 2,000 토큰.
--   3) 월 비용 상한 공용: app.workspace_ai_month_cost(업무실) = 문구 기록 + 이미지 기록(예약 중은 추정치, 마감은 실제).
--      상한 금액은 app.brief_copy_limits() 의 20달러 그대로. 두 예약 함수 모두 업무실 행을 먼저 잠가(for update)
--      같은 업무실의 문구·이미지 예약이 한 번에 하나씩 처리된다 → 동시 예약도 같은 상한을 넘지 못한다.
--   4) 다시 정의(동작 유지, 합산 대상만 늘어남): reserve_brief_copy_run(월 비용만 공용 함수로), admin_ai_usage·admin_usage_summary(이미지 기록 합산),
--      admin_ai_month_status(이번 달 비용을 공용 함수로. 오늘 횟수·하루 한도는 문구 기준 그대로).
--   5) 영구 삭제(purged_at)된 자산의 분석 결과 내용은 비운다(행·비용은 월 상한 계산을 위해 남김).
--   서명: 서버 비밀값(app.server_secrets 'brief_copy_signing', 서버 BRIEF_COPY_SIGNING_KEY)을 그대로 쓰고 용도만 img_reserve·img_finish 로 나눈다(새 설정 없음).
--
-- 바뀌지 않는 것: 다른 표·RLS, 문구 생성의 하루 30번·1분 규칙·재사용·마감·채택, 관리자 함수의 반환 열.

-- ─────────────────────────────────────────────
-- 1) 기록 표
-- ─────────────────────────────────────────────
create table public.image_analysis_runs (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references public.workspaces (id),
  asset_id         uuid not null references public.source_assets (id),
  provider         text not null check (provider in ('anthropic', 'openai', 'google')),
  model            text not null check (length(model) between 1 and 100),
  cost_estimate_usd_micro bigint not null check (cost_estimate_usd_micro between 0 and 5000000),
  input_hash       text not null check (input_hash ~ '^[0-9a-f]{64}$'),
  status           text not null default 'reserved' check (status in ('reserved', 'succeeded', 'rejected', 'refused', 'failed')),
  result           jsonb check (result is null or (jsonb_typeof(result) = 'object' and length(result::text) <= 20000)),
  problems         jsonb check (problems is null or (jsonb_typeof(problems) = 'array' and jsonb_array_length(problems) <= 20)),
  error_code       text check (error_code is null or length(error_code) <= 100),
  input_tokens     integer check (input_tokens is null or input_tokens >= 0),
  output_tokens    integer check (output_tokens is null or output_tokens >= 0),
  cost_usd_micro   bigint check (cost_usd_micro is null or cost_usd_micro between 0 and 5000000),
  created_by       uuid not null references auth.users (id),
  created_at       timestamptz not null default now(),
  finished_at      timestamptz,
  cleared_at       timestamptz,
  check ((status = 'reserved') = (finished_at is null)),
  check (result is null or status = 'succeeded'),
  check (status <> 'succeeded' or result is not null or cleared_at is not null)
);
create index image_analysis_runs_ws_created on public.image_analysis_runs (workspace_id, created_at desc);
create index image_analysis_runs_asset_created on public.image_analysis_runs (asset_id, created_at desc);

alter table public.image_analysis_runs enable row level security;
create policy image_analysis_runs_select on public.image_analysis_runs for select to authenticated using (app.owns_workspace(workspace_id));
-- 권한 정리(20261121014000) 기준: 로그인은 읽기만(REFERENCES·TRIGGER 도 없음)
revoke all on public.image_analysis_runs from public, anon, authenticated;
grant select on public.image_analysis_runs to authenticated;

-- ─────────────────────────────────────────────
-- 2) 한도
-- ─────────────────────────────────────────────
create or replace function app.image_analysis_limits(
  out daily_runs integer, out asset_interval interval, out reuse_window interval,
  out estimate_input_tokens integer, out estimate_output_tokens integer, out max_bytes bigint
) language sql immutable set search_path = '' as $$
  select 20, interval '60 seconds', interval '10 minutes', 6000, 2000, (5 * 1024 * 1024)::bigint
$$;
revoke execute on function app.image_analysis_limits() from public, anon, authenticated;

-- 이번 달(Asia/Seoul) 업무실 AI 비용: 문구 + 이미지. 예약 중은 추정치, 마감은 실제 비용
create or replace function app.workspace_ai_month_cost(p_ws uuid) returns bigint
language sql stable set search_path = '' as $$
  with m0 as (select date_trunc('month', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul' as t)
  select coalesce((select sum(case when r.status = 'reserved' then r.cost_estimate_usd_micro else coalesce(r.cost_usd_micro, 0) end)
                     from public.brief_copy_runs r, m0 where r.workspace_id = p_ws and r.created_at >= m0.t), 0)::bigint
       + coalesce((select sum(case when r.status = 'reserved' then r.cost_estimate_usd_micro else coalesce(r.cost_usd_micro, 0) end)
                     from public.image_analysis_runs r, m0 where r.workspace_id = p_ws and r.created_at >= m0.t), 0)::bigint
$$;
revoke execute on function app.workspace_ai_month_cost(uuid) from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 3) 예약·마감
-- ─────────────────────────────────────────────
-- 서명 메시지: img_reserve|자산id|확인값|공급자|모델|서명시각(ms). 서명 시각은 ±5분 안.
create or replace function public.reserve_image_analysis_run(
  p_asset_id   uuid,
  p_input_hash text,
  p_provider   text,
  p_model      text,
  p_signed_at  bigint,
  p_signature  text
) returns table (run_id uuid, reused boolean)
language plpgsql security definer set search_path = '' as $$
declare
  uid  uuid := auth.uid();
  ws   uuid;
  a    public.source_assets%rowtype;
  lim  record;
  cap  bigint;
  prev uuid;
  n    integer;
  est  bigint;
begin
  if uid is null then
    raise exception 'NOT_AUTHENTICATED: 로그인 정보가 없습니다' using errcode = '42501';
  end if;
  perform app.assert_server_signature('img_reserve',
    concat_ws('|', p_asset_id::text, p_input_hash, p_provider, p_model, p_signed_at::text),
    p_signature);
  if p_signed_at is null or abs(extract(epoch from clock_timestamp()) * 1000 - p_signed_at) > 300000 then
    raise exception 'BAD_SIGNATURE: 서명 시각이 너무 오래됐습니다' using errcode = '42501';
  end if;
  -- 업무실 행 잠금(본인 것만). 문구 예약(reserve_brief_copy_run)과 같은 잠금이라 둘이 같은 줄에 선다
  select w.id into ws
    from public.workspaces w
   where w.owner_user_id = uid
     and w.id = (select x.workspace_id from public.source_assets x where x.id = p_asset_id)
     for update of w;
  if ws is null then
    raise exception 'NOT_FOUND: 자료를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  select x.* into a from public.source_assets x where x.id = p_asset_id and x.workspace_id = ws;
  if not found then
    raise exception 'NOT_FOUND: 자료를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  select * into lim from app.image_analysis_limits();
  if a.kind <> 'file' or a.upload_status <> 'stored' or a.deleted_at is not null or a.purged_at is not null
     or a.mime is null or a.mime not in ('image/png', 'image/jpeg', 'image/webp') then
    raise exception 'VALIDATION: PNG·JPEG·WEBP 이미지만 분석할 수 있습니다' using errcode = '22023';
  end if;
  if a.bytes is null or a.bytes > lim.max_bytes then
    raise exception 'VALIDATION: 5MB 이하 이미지만 분석할 수 있습니다' using errcode = '22023';
  end if;
  if p_input_hash is null or p_input_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'VALIDATION: 입력 확인값 형식이 올바르지 않습니다' using errcode = '22023';
  end if;
  select round(lim.estimate_input_tokens * m.input_usd + lim.estimate_output_tokens * m.output_usd)::bigint into est
    from app.brief_copy_models() m where m.provider = p_provider and m.model = p_model;
  if est is null then
    raise exception 'VALIDATION: 고를 수 없는 AI 모델입니다' using errcode = '22023';
  end if;

  select r.id into prev
    from public.image_analysis_runs r
   where r.asset_id = a.id and r.status = 'succeeded' and r.cleared_at is null and r.input_hash = p_input_hash
     and r.provider = p_provider and r.model = p_model and r.created_at > now() - lim.reuse_window
   order by r.created_at desc limit 1;
  if prev is not null then
    return query select prev, true;
    return;
  end if;

  if exists (select 1 from public.image_analysis_runs r where r.asset_id = a.id and r.created_at > now() - lim.asset_interval) then
    raise exception 'RATE_LIMITED: 같은 이미지는 1분에 한 번만 분석할 수 있습니다. 잠시 뒤 다시 시도해 주세요' using errcode = 'P0001';
  end if;
  select count(*) into n
    from public.image_analysis_runs r
   where r.workspace_id = ws
     and r.created_at >= (date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul');
  if n >= lim.daily_runs then
    raise exception 'RATE_LIMITED: 오늘 이미지 설명 분석 횟수(%번)를 모두 사용했습니다. 내일 다시 이용할 수 있습니다', lim.daily_runs using errcode = 'P0001';
  end if;
  select l.monthly_cap_usd_micro into cap from app.brief_copy_limits() l;
  if app.workspace_ai_month_cost(ws) + est > cap then
    raise exception 'BUDGET_EXCEEDED: 이번 달 AI 비용 상한에 닿았습니다. 다음 달에 다시 쓸 수 있습니다' using errcode = 'P0001';
  end if;

  insert into public.image_analysis_runs (workspace_id, asset_id, provider, model, cost_estimate_usd_micro, input_hash, created_by)
  values (ws, a.id, p_provider, p_model, est, p_input_hash, uid)
  returning id into prev;
  return query select prev, false;
end $$;
revoke execute on function public.reserve_image_analysis_run(uuid, text, text, text, bigint, text) from public, anon;
grant execute on function public.reserve_image_analysis_run(uuid, text, text, text, bigint, text) to authenticated;

-- 서명 메시지: img_finish|기록id|결과|결과JSON|문제JSON|오류코드|입력토큰|출력토큰|비용(없는 값은 빈 글자).
-- 결과 형식의 세부 검사는 서버(src/domain/image-analysis)가 하고, DB 는 모양·크기·상태 규칙만 본다(서명 없이는 부를 수 없음).
create or replace function public.finish_image_analysis_run(
  p_run_id         uuid,
  p_status         text,
  p_result         text,
  p_problems       text,
  p_error_code     text,
  p_input_tokens   integer,
  p_output_tokens  integer,
  p_cost_usd_micro bigint,
  p_signature      text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  r   public.image_analysis_runs%rowtype;
  res jsonb;
  prob jsonb;
begin
  if uid is null then
    raise exception 'NOT_AUTHENTICATED: 로그인 정보가 없습니다' using errcode = '42501';
  end if;
  perform app.assert_server_signature('img_finish',
    concat_ws('|', p_run_id::text, coalesce(p_status, ''), coalesce(p_result, ''), coalesce(p_problems, ''), coalesce(p_error_code, ''),
              coalesce(p_input_tokens::text, ''), coalesce(p_output_tokens::text, ''), coalesce(p_cost_usd_micro::text, '')),
    p_signature);
  select x.* into r
    from public.image_analysis_runs x
   where x.id = p_run_id
     and exists (select 1 from public.workspaces w where w.id = x.workspace_id and w.owner_user_id = uid)
     for update of x;
  if not found then
    raise exception 'NOT_FOUND: 분석 기록을 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if r.status <> 'reserved' then
    raise exception 'INVALID_TRANSITION: 이미 마감한 분석 기록입니다' using errcode = 'P0001';
  end if;
  if p_status is null or p_status not in ('succeeded', 'rejected', 'refused', 'failed') then
    raise exception 'VALIDATION: 알 수 없는 분석 결과입니다' using errcode = '22023';
  end if;
  begin
    res := p_result::jsonb;
    prob := p_problems::jsonb;
  exception when others then
    raise exception 'VALIDATION: 결과 형식이 올바르지 않습니다' using errcode = '22023';
  end;
  if (p_status = 'succeeded') <> (res is not null) then
    raise exception 'VALIDATION: 성공일 때만 결과를 저장합니다' using errcode = '22023';
  end if;
  if res is not null and (jsonb_typeof(res) <> 'object' or length(res::text) > 20000) then
    raise exception 'VALIDATION: 결과 형식이 올바르지 않습니다' using errcode = '22023';
  end if;
  if prob is not null and (jsonb_typeof(prob) <> 'array' or jsonb_array_length(prob) > 20) then
    raise exception 'VALIDATION: 문제 목록 형식이 올바르지 않습니다' using errcode = '22023';
  end if;
  if coalesce(p_input_tokens, 0) < 0 or coalesce(p_output_tokens, 0) < 0 or coalesce(p_cost_usd_micro, 0) not between 0 and 5000000 then
    raise exception 'VALIDATION: 사용량 값이 올바르지 않습니다' using errcode = '22023';
  end if;
  update public.image_analysis_runs
     set status = p_status, result = res, problems = prob, error_code = left(p_error_code, 100),
         input_tokens = p_input_tokens, output_tokens = p_output_tokens, cost_usd_micro = p_cost_usd_micro, finished_at = now()
   where id = r.id;
end $$;
revoke execute on function public.finish_image_analysis_run(uuid, text, text, text, text, integer, integer, bigint, text) from public, anon;
grant execute on function public.finish_image_analysis_run(uuid, text, text, text, text, integer, integer, bigint, text) to authenticated;

-- ─────────────────────────────────────────────
-- 4) 영구 삭제된 자산의 결과 내용 비우기(행·비용은 남김)
-- ─────────────────────────────────────────────
create or replace function app.clear_image_analysis_on_purge() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.image_analysis_runs
     set result = null, problems = null, cleared_at = now()
   where asset_id = new.id and cleared_at is null;
  return new;
end $$;
revoke execute on function app.clear_image_analysis_on_purge() from public, anon, authenticated;
create trigger source_assets_clear_image_analysis
  after update of purged_at on public.source_assets
  for each row when (old.purged_at is null and new.purged_at is not null)
  execute function app.clear_image_analysis_on_purge();

-- ─────────────────────────────────────────────
-- 5) 문구 예약: 20261119002000 정의 그대로, 월 비용만 공용 함수(문구 + 이미지)로
-- ─────────────────────────────────────────────
create or replace function public.reserve_brief_copy_run(
  p_brief_id          uuid,
  p_expected_revision integer,
  p_input_hash        text,
  p_provider          text,
  p_model             text,
  p_claim_ids         uuid[],
  p_signed_at         bigint,
  p_signature         text
) returns table (run_id uuid, reused boolean)
language plpgsql security definer set search_path = '' as $$
declare
  uid  uuid := auth.uid();
  ws   uuid;
  b    public.content_briefs%rowtype;
  lim  record;
  prev uuid;
  n    integer;
  est  bigint;
  ids  uuid[] := coalesce(p_claim_ids, '{}');
begin
  if uid is null then
    raise exception 'NOT_AUTHENTICATED: 로그인 정보가 없습니다' using errcode = '42501';
  end if;
  perform app.assert_server_signature('reserve',
    concat_ws('|', p_brief_id::text, p_expected_revision::text, p_input_hash, p_provider, p_model, array_to_string(ids, ','), p_signed_at::text),
    p_signature);
  if p_signed_at is null or abs(extract(epoch from clock_timestamp()) * 1000 - p_signed_at) > 300000 then
    raise exception 'BAD_SIGNATURE: 서명 시각이 너무 오래됐습니다' using errcode = '42501';
  end if;
  select w.id into ws
    from public.workspaces w
   where w.owner_user_id = uid
     and w.id = (select x.workspace_id from public.content_briefs x where x.id = p_brief_id)
     for update of w;
  if ws is null then
    raise exception 'NOT_FOUND: 브리프를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  select x.* into b from public.content_briefs x where x.id = p_brief_id and x.workspace_id = ws for update of x;
  if not found then
    raise exception 'NOT_FOUND: 브리프를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if b.revision <> p_expected_revision then
    raise exception 'CONFLICT: 다른 곳에서 먼저 수정되었습니다' using errcode = 'P0001';
  end if;
  perform app.assert_brief_open(b.id);
  if p_input_hash is null or p_input_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'VALIDATION: 입력 확인값 형식이 올바르지 않습니다' using errcode = '22023';
  end if;
  select * into lim from app.brief_copy_limits();
  select round(lim.estimate_input_tokens * m.input_usd + lim.estimate_output_tokens * m.output_usd)::bigint into est
    from app.brief_copy_models() m where m.provider = p_provider and m.model = p_model;
  if est is null then
    raise exception 'VALIDATION: 고를 수 없는 AI 모델입니다' using errcode = '22023';
  end if;
  if cardinality(ids) > 30 or exists (
    select 1 from unnest(ids) i
     where not exists (select 1 from public.content_brief_claims c where c.id = i and c.brief_id = b.id and c.archived_at is null)
  ) then
    raise exception 'VALIDATION: 이 브리프의 주장만 보낼 수 있습니다' using errcode = '22023';
  end if;

  select r.id into prev
    from public.brief_copy_runs r
   where r.brief_id = b.id and r.status = 'succeeded' and r.input_hash = p_input_hash and r.provider = p_provider and r.model = p_model
     and r.created_at > now() - lim.reuse_window
   order by r.created_at desc limit 1;
  if prev is not null then
    return query select prev, true;
    return;
  end if;

  if exists (select 1 from public.brief_copy_runs r where r.brief_id = b.id and r.created_at > now() - lim.brief_interval) then
    raise exception 'RATE_LIMITED: 같은 브리프는 1분에 한 번만 만들 수 있습니다. 잠시 뒤 다시 시도해 주세요' using errcode = 'P0001';
  end if;
  select count(*) into n
    from public.brief_copy_runs r
   where r.workspace_id = ws
     and r.created_at >= (date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul');
  if n >= lim.daily_runs then
    raise exception 'RATE_LIMITED: 오늘 AI 문구 생성 횟수(%번)를 다 썼습니다. 내일 다시 쓸 수 있습니다', lim.daily_runs using errcode = 'P0001';
  end if;
  if app.workspace_ai_month_cost(ws) + est > lim.monthly_cap_usd_micro then
    raise exception 'BUDGET_EXCEEDED: 이번 달 AI 문구 생성 비용 상한에 닿았습니다. 다음 달에 다시 쓸 수 있습니다' using errcode = 'P0001';
  end if;

  insert into public.brief_copy_runs (workspace_id, brief_id, brief_revision, provider, model, cost_estimate_usd_micro, input_hash, claim_ids, created_by)
  values (ws, b.id, b.revision, p_provider, p_model, est, p_input_hash, ids, uid)
  returning id into prev;
  return query select prev, false;
end $$;

-- ─────────────────────────────────────────────
-- 6) 관리자 읽기: 반환 열 그대로, 이미지 기록을 합산(내용은 읽지 않음)
-- ─────────────────────────────────────────────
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
         (select count(*)::int from public.brief_copy_runs x where x.workspace_id = w.id and x.created_at >= t0 and x.created_at < t1)
           + (select count(*)::int from public.image_analysis_runs x where x.workspace_id = w.id and x.created_at >= t0 and x.created_at < t1),
         (select coalesce(sum(case when x.status = 'reserved' then x.cost_estimate_usd_micro else coalesce(x.cost_usd_micro, 0) end), 0)::bigint
            from public.brief_copy_runs x where x.workspace_id = w.id and x.created_at >= t0 and x.created_at < t1)
           + (select coalesce(sum(case when x.status = 'reserved' then x.cost_estimate_usd_micro else coalesce(x.cost_usd_micro, 0) end), 0)::bigint
                from public.image_analysis_runs x where x.workspace_id = w.id and x.created_at >= t0 and x.created_at < t1),
         (select count(*)::int from public.source_assets x where x.workspace_id = w.id and x.created_at >= t0 and x.created_at < t1),
         (select coalesce(sum(x.bytes), 0)::bigint from public.source_assets x where x.workspace_id = w.id and x.created_at >= t0 and x.created_at < t1),
         (select max(e.occurred_at) from public.audit_events e where e.workspace_id = w.id)
    from public.workspaces w
    left join auth.users u on u.id = w.owner_user_id
   order by w.created_at;
  get diagnostics n = row_count;
  perform app.admin_log(me, 'admin_usage_summary', jsonb_build_object('from', p_from, 'to', p_to), n);
end $$;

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
  with runs as (
    select r.workspace_id, r.provider, r.model, r.status, r.created_at, (r.accepted_variant is not null) as accepted,
           r.input_tokens, r.output_tokens, r.cost_estimate_usd_micro, r.cost_usd_micro
      from public.brief_copy_runs r where r.created_at >= t0 and r.created_at < t1
    union all
    select r.workspace_id, r.provider, r.model, r.status, r.created_at, false,
           r.input_tokens, r.output_tokens, r.cost_estimate_usd_micro, r.cost_usd_micro
      from public.image_analysis_runs r where r.created_at >= t0 and r.created_at < t1
  )
  select r.workspace_id, w.name, r.provider, r.model,
         count(*)::int,
         count(*) filter (where r.status = 'succeeded')::int,
         count(*) filter (where r.status = 'rejected')::int,
         count(*) filter (where r.status = 'refused')::int,
         count(*) filter (where r.status = 'failed')::int,
         count(*) filter (where r.status = 'reserved' and r.created_at > now() - interval '10 minutes')::int,
         count(*) filter (where r.status = 'reserved' and r.created_at <= now() - interval '10 minutes')::int,
         count(*) filter (where r.accepted)::int,
         coalesce(sum(r.input_tokens), 0)::bigint,
         coalesce(sum(r.output_tokens), 0)::bigint,
         coalesce(sum(case when r.status = 'reserved' then r.cost_estimate_usd_micro else coalesce(r.cost_usd_micro, 0) end), 0)::bigint
    from runs r
    join public.workspaces w on w.id = r.workspace_id
   group by r.workspace_id, w.name, w.created_at, r.provider, r.model
   order by w.created_at, r.provider, r.model;
  get diagnostics n = row_count;
  perform app.admin_log(me, 'admin_ai_usage', jsonb_build_object('from', p_from, 'to', p_to), n);
end $$;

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
  d0   timestamptz := kst::timestamp at time zone 'Asia/Seoul';
  n    integer;
begin
  select * into lim from app.brief_copy_limits();
  return query
  select w.id, w.name,
         app.workspace_ai_month_cost(w.id),
         lim.monthly_cap_usd_micro,
         (select count(*)::int from public.brief_copy_runs r where r.workspace_id = w.id and r.created_at >= d0),
         lim.daily_runs
    from public.workspaces w
   order by w.created_at;
  get diagnostics n = row_count;
  perform app.admin_log(me, 'admin_ai_month_status', '{}'::jsonb, n);
end $$;
