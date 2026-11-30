-- ADM-B2 1단계 (ADMIN-ROADMAP-01 관리자 4차): 계정 이용 정지·재개
-- 주인님 결정(2026-11-30): 정지한 계정의 데이터는 보관하고, 관리자가 필요할 때 삭제할 수 있게 한다(삭제는 2단계, 별도 설계).
-- 보고서: Plan/Claude-Backend-20261130/ADM-B2-ACCOUNT-SUSPEND.md
--
-- 원칙
--   1) 앱에는 service_role 이 없어 Supabase 로그인 자체를 막을 수는 없다. 대신 두 겹으로 막는다.
--      · 앱: 로그인 확인(getSessionUser)이 public.my_account_suspended() 로 정지를 보고 정지 안내 화면으로 보낸다.
--      · DB: 업무실 소유 확인 app.owns_workspace 와 workspaces 정책이 정지 계정을 거절한다 → 업무실 표 RLS 가 모두 막힌다.
--   2) 데이터는 지우지 않는다(보관). 재개하면 그대로 다시 쓴다.
--   3) 관리자는 정지할 수 없다(관리자 잠김 방지). 자기 자신도 안 된다.
--   4) 관리자만(app.assert_admin). 열람 기록에는 계정 id·글자 수만(이메일·사유 원문 없음).

create table app.account_suspensions (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  reason       text check (reason is null or char_length(reason) <= 200),
  suspended_at timestamptz not null default now(),
  suspended_by uuid not null references auth.users (id)
);
alter table app.account_suspensions enable row level security;
revoke all on app.account_suspensions from public, anon, authenticated;

-- 지금 로그인한 계정이 정지됐는지(자기 것만 묻는다 — 다른 계정의 정지 여부는 알 수 없다)
create or replace function public.my_account_suspended() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from app.account_suspensions s where s.user_id = auth.uid())
$$;
revoke execute on function public.my_account_suspended() from public, anon;
grant execute on function public.my_account_suspended() to authenticated;

-- 업무실 소유 확인에 정지 확인을 더한다(기존 정의를 같은 서명으로 교체). 업무실 표 RLS·저장소 정책이 이 함수를 쓴다
create or replace function app.owns_workspace(ws uuid) returns boolean
language sql stable as $$
  select exists (
    select 1 from public.workspaces w
     where w.id = ws and w.owner_user_id = auth.uid()
  ) and not public.my_account_suspended()
$$;

-- workspaces 표 정책도 같은 조건으로(정지 계정은 자기 업무실도 보이지 않는다)
alter policy workspaces_select on public.workspaces using (owner_user_id = auth.uid() and not public.my_account_suspended());
alter policy workspaces_insert on public.workspaces with check (owner_user_id = auth.uid() and not public.my_account_suspended());
alter policy workspaces_update on public.workspaces using (owner_user_id = auth.uid() and not public.my_account_suspended())
  with check (owner_user_id = auth.uid() and not public.my_account_suspended());

-- 관리자: 정지
create or replace function public.admin_suspend_account(p_email text, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me  uuid := app.assert_admin();
  uid uuid;
  r   text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if r is not null and char_length(r) > 200 then
    raise exception 'VALIDATION: 정지 사유는 200자 이하로 입력해 주세요' using errcode = '22023';
  end if;
  select u.id into uid from auth.users u where lower(u.email) = lower(btrim(coalesce(p_email, '')));
  if uid is null then
    raise exception 'NOT_FOUND: 가입한 계정의 이메일이 아닙니다' using errcode = 'P0002';
  end if;
  if uid = me or exists (select 1 from app.admins a where a.user_id = uid) then
    raise exception 'VALIDATION: 관리자 계정은 정지할 수 없습니다' using errcode = '22023';
  end if;
  insert into app.account_suspensions (user_id, reason, suspended_by) values (uid, r, me)
  on conflict (user_id) do update set reason = excluded.reason;
  perform app.admin_log(me, 'admin_suspend_account', jsonb_build_object('user_id', uid, 'reason_length', coalesce(char_length(r), 0)), 1);
  return jsonb_build_object('userId', uid);
end;
$$;
revoke execute on function public.admin_suspend_account(text, text) from public, anon;
grant execute on function public.admin_suspend_account(text, text) to authenticated;

-- 관리자: 재개
create or replace function public.admin_resume_account(p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin();
begin
  delete from app.account_suspensions s where s.user_id = p_user_id;
  if not found then
    raise exception 'NOT_FOUND: 정지된 계정이 아닙니다' using errcode = 'P0002';
  end if;
  perform app.admin_log(me, 'admin_resume_account', jsonb_build_object('user_id', p_user_id), 1);
end;
$$;
revoke execute on function public.admin_resume_account(uuid) from public, anon;
grant execute on function public.admin_resume_account(uuid) to authenticated;

-- 관리자: 정지 목록(정지 최신 순)
create or replace function public.admin_list_suspensions()
returns table (user_id uuid, email text, reason text, suspended_at timestamptz, suspended_by_email text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare me uuid := app.assert_admin(); n int;
begin
  return query
    select s.user_id, u.email::text, s.reason, s.suspended_at, b.email::text
      from app.account_suspensions s
      left join auth.users u on u.id = s.user_id
      left join auth.users b on b.id = s.suspended_by
     order by s.suspended_at desc;
  get diagnostics n = row_count;
  perform app.admin_log(me, 'admin_list_suspensions', '{}'::jsonb, n);
end;
$$;
revoke execute on function public.admin_list_suspensions() from public, anon;
grant execute on function public.admin_list_suspensions() to authenticated;

-- ─────────────────────────────────────────────
-- 정의자 RPC 까지 한 곳에서 막기(Tester QA 착수 전 지적 msg_b94a57ae2ee5)
--   업무 RPC 120여 개는 정의자 함수 안에서 owner_user_id = auth.uid() 로 직접 소유를 확인한다(RLS 를 건너뛴다).
--   하나씩 고치지 않고, PostgREST 가 모든 API 요청(표·RPC) 앞에 부르는 사전 요청 함수(db_pre_request)로 정지 계정을 거절한다.
--   거절 문구 ACCOUNT_SUSPENDED 는 앱이 받아 정지 안내 화면으로 보낸다(src/server/auth/session.ts).
-- ─────────────────────────────────────────────
create or replace function public.api_pre_request() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is not null and exists (select 1 from app.account_suspensions s where s.user_id = auth.uid()) then
    raise exception 'ACCOUNT_SUSPENDED: 이용이 정지된 계정입니다' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function public.api_pre_request() from public;
grant execute on function public.api_pre_request() to anon, authenticated;

-- PostgREST 접속 역할(authenticator)이 있는 곳(로컬 Supabase·운영)에서만 건다. 시험용 PGlite 에는 이 역할이 없다
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    execute 'alter role authenticator set pgrst.db_pre_request = ''public.api_pre_request''';
    perform pg_notify('pgrst', 'reload config');
  end if;
end $$;
