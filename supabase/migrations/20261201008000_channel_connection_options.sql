-- DEC24-CHANNEL-OPTIONS-01: 광고·SNS 연동 설정 화면 1안(주인님 확정 2026-12-01)에 필요한 공통 구조
-- 근거: AGY Design/dec24-channel-connect-20261201/DEC24-CONCEPT1-HANDOFF.md, 차이 분석 Plan/Claude-Backend-20261201/DEC24-DATA-GAP.md
-- 사업 결정(첫 서비스·한도·수집 범위)과 무관한 칸·규칙만 더한다. 외부 실행은 지금처럼 하지 않는다(DEC-P4-HOLD-01 후보와 별개).
--
--   1) channel_connections 에 세 칸: access_scope(read_only 기본 | execute), external_account_hint(외부 계정 ID 일부, 40자),
--      metrics_schedule(off 기본 | daily). 기존 행은 기본값이라 바뀌는 것 없음.
--   2) 표 검사: 유료 채널(search_ad·social_api)이 execute 면 월 예산·1건 상한 모두 0 초과, 1건 ≤ 월. 어느 경로로 저장해도 지켜진다.
--   3) 연결이 끊기면(status disconnected) 허용 범위 read_only, 성과 자동 수집 off, 외부 계정 ID 비움으로 돌아간다(트리거).
--      다시 연결할 때 예전 실행 허용·자동 수집이 켜진 채 돌아오지 않게(Tester QA-DEC24-CHANNEL-UI-01 관찰).
--   4) set_channel_connection_options: 업무실 주인이 세 칸을 저장(연결 행이 있어야 함, 감사 기록).
--   5) list_channel_connection_settings: 화면용 묶음(채널별 상태·키 등록 여부·세 칸·한도). 키 값은 절대 내지 않는다.
--   실행 경로 잠금(execute 일 때만 실행 통과)은 p4_server_channel_call 을 고치는 HOLD 후보(bca3591)와 순서를 맞춘 뒤 따로 붙인다.

alter table public.channel_connections
  add column access_scope text not null default 'read_only' check (access_scope in ('read_only', 'execute')),
  add column external_account_hint text not null default '' check (char_length(external_account_hint) <= 40),
  add column metrics_schedule text not null default 'off' check (metrics_schedule in ('off', 'daily'));

alter table public.channel_connections add constraint channel_connections_paid_execute_limits check (
  access_scope = 'read_only' or channel = 'crm'
  or (monthly_budget_won > 0 and per_run_limit_won > 0 and per_run_limit_won <= monthly_budget_won));

create or replace function app.channel_connection_scope_reset() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'disconnected' then
    new.access_scope := 'read_only';
    new.metrics_schedule := 'off';
    new.external_account_hint := '';
  end if;
  return new;
end $$;
revoke execute on function app.channel_connection_scope_reset() from public, anon, authenticated;
create trigger channel_connections_scope_reset before insert or update of status on public.channel_connections
  for each row execute function app.channel_connection_scope_reset();

-- 외부 계정 ID: 비밀이 아닌 확인용 값만. 6자 넘으면 앞 3자·뒤 3자만 남긴다(나머지 •). 글자·숫자·- _ . @ 만
create or replace function app.channel_account_hint(p text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p is null or btrim(p) = '' then ''
    when char_length(btrim(p)) <= 6 then btrim(p)
    else left(btrim(p), 3) || repeat('•', least(char_length(btrim(p)) - 6, 10)) || right(btrim(p), 3)
  end
$$;
revoke execute on function app.channel_account_hint(text) from public, anon, authenticated;

create or replace function public.set_channel_connection_options(
  p_channel text, p_access_scope text, p_external_account_id text default null, p_metrics_schedule text default 'off')
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  ws  uuid := app.owner_workspace_id();
  uid uuid := auth.uid();
  idv text := btrim(coalesce(p_external_account_id, ''));
  old public.channel_connections;
  hint text;
begin
  if uid is null or ws is null then
    raise exception 'NOT_AUTHENTICATED: 로그인이 필요합니다' using errcode = '42501';
  end if;
  if p_channel is null or p_channel not in ('crm', 'search_ad', 'social_api') then
    raise exception 'VALIDATION: channel: 외부 채널(crm·search_ad·social_api)만 설정할 수 있습니다' using errcode = '22023';
  end if;
  if p_access_scope is null or p_access_scope not in ('read_only', 'execute') then
    raise exception 'VALIDATION: access_scope: 허용 범위를 골라 주세요' using errcode = '22023';
  end if;
  if p_metrics_schedule is null or p_metrics_schedule not in ('off', 'daily') then
    raise exception 'VALIDATION: metrics_schedule: 성과 자동 수집을 골라 주세요' using errcode = '22023';
  end if;
  if char_length(idv) > 80 or (idv <> '' and idv !~ '^[A-Za-z0-9._@-]+$') then
    raise exception 'VALIDATION: external_account_id: 외부 계정 ID 는 영문·숫자·- _ . @ 80자까지입니다' using errcode = '22023';
  end if;
  select * into old from public.channel_connections c where c.workspace_id = ws and c.channel = p_channel for update;
  if not found then
    raise exception 'NOT_FOUND: 먼저 채널을 연결(키 저장)해 주세요' using errcode = 'P0002';
  end if;
  if p_access_scope = 'execute' and old.status = 'disconnected' then
    raise exception 'VALIDATION: access_scope: 연결이 끊긴 채널은 실행을 허용할 수 없습니다' using errcode = '22023';
  end if;
  if p_access_scope = 'execute' and p_channel <> 'crm'
     and not (old.monthly_budget_won > 0 and old.per_run_limit_won > 0 and old.per_run_limit_won <= old.monthly_budget_won) then
    raise exception 'VALIDATION: access_scope: 유료 채널은 월 예산 상한과 1건 최대 집행액(월 이하)을 먼저 저장해야 실행을 허용할 수 있습니다' using errcode = '22023';
  end if;
  -- 빈 값을 보내면 기존 ID 를 그대로 둔다(화면은 가린 값만 보여 주므로 다시 입력하지 않아도 되게)
  hint := case when idv = '' then old.external_account_hint else app.channel_account_hint(idv) end;
  update public.channel_connections c
     set access_scope = p_access_scope, external_account_hint = hint, metrics_schedule = p_metrics_schedule, updated_at = now()
   where c.id = old.id;
  if old.access_scope is distinct from p_access_scope or old.metrics_schedule is distinct from p_metrics_schedule or old.external_account_hint is distinct from hint then
    perform app.channel_connection_audit(ws, old.id, 'channel_options_changed', jsonb_build_object(
      'channel', p_channel, 'from_scope', old.access_scope, 'to_scope', p_access_scope,
      'metrics_schedule', p_metrics_schedule, 'account_hint_changed', old.external_account_hint is distinct from hint));
  end if;
  return jsonb_build_object('channel', p_channel, 'access_scope', p_access_scope, 'external_account_hint', hint, 'metrics_schedule', p_metrics_schedule);
end $$;
revoke execute on function public.set_channel_connection_options(text, text, text, text) from public, anon;
grant execute on function public.set_channel_connection_options(text, text, text, text) to authenticated;

-- 화면용 묶음. 연결 행이 없으면 그 채널은 status 'disconnected'·key_saved false 로 채워 3개를 늘 돌려준다(티스토리는 화면이 따로 그림)
create or replace function public.list_channel_connection_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  ws  uuid := app.owner_workspace_id();
begin
  if auth.uid() is null or ws is null then
    raise exception 'NOT_AUTHENTICATED: 로그인이 필요합니다' using errcode = '42501';
  end if;
  return (select jsonb_agg(jsonb_build_object(
      'channel', ch.channel,
      'status', coalesce(c.status, 'disconnected'),
      'key_saved', exists (select 1 from app.channel_secrets s where s.workspace_id = ws and s.channel = ch.channel),
      'account_label', coalesce(c.account_label, ''),
      'external_account_hint', coalesce(c.external_account_hint, ''),
      'access_scope', coalesce(c.access_scope, 'read_only'),
      'metrics_schedule', coalesce(c.metrics_schedule, 'off'),
      'monthly_budget_won', coalesce(c.monthly_budget_won, 0),
      'per_run_limit_won', coalesce(c.per_run_limit_won, 0),
      'last_checked_at', c.last_checked_at,
      'last_error_code', c.last_error_code,
      'updated_at', c.updated_at) order by ch.o)
    from (values ('crm', 1), ('search_ad', 2), ('social_api', 3)) as ch(channel, o)
    left join public.channel_connections c on c.workspace_id = ws and c.channel = ch.channel);
end $$;
revoke execute on function public.list_channel_connection_settings() from public, anon;
grant execute on function public.list_channel_connection_settings() to authenticated;
