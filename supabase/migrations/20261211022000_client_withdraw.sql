-- FLOW-D-WITHDRAW-01: 고객 탈퇴 = 이용 종료(주인님 결정 2026-12-12, Codex-master msg_0f316cb5f826)
-- 탈퇴는 계정을 지우지 않는다. 영구 삭제는 관리자가 따로 명시 확인한 뒤 한다(관리자 삭제 노출·보존 기간·문자·공개 사례·재초대는 결정 뒤 연결).
-- 설계: Plan/Claude-Backend-20261211/FLOW-D-ADMIN-DELETE-DESIGN-01.md. 808f922(즉시 삭제) 는 쓰지 않고 보존만 한다.
--
-- 막는 곳(겹겹이)
--   1) 로그인 서버(GoTrue): auth.users.banned_until 을 먼 미래로 → 비밀번호 로그인·토큰 갱신이 user_banned 로 거절된다.
--   2) 이미 발급된 세션: auth.sessions 를 지운다(갱신 토큰은 세션에 딸려 함께 지워진다) → 남은 접근 토큰은 최대 1시간만 유효.
--   3) 그 1시간 동안: 정지 표에 들어가므로 PostgREST 사전 요청(api_pre_request)이 모든 표·RPC 를 거절하고, 고객 함수(client_gate)도 SUSPENDED.
--      고객은 저장소 버킷을 직접 읽을 권한이 없다(파일 링크는 RPC 를 거쳐 서버가 만든다).
-- 남기는 것: 로그인 계정 행·고객 계정·의뢰 연결·의뢰·의견·동의 기록 전부. 지우는 것: 로그인 세션뿐.

-- 정지 표에 종류를 더한다. 관리자 정지(admin)와 고객 탈퇴(withdrawn)를 재개·관리자 화면에서 구분한다.
-- 탈퇴 계정은 사전 요청에서 모든 API 가 막히므로 고객 화면은 DB 가 아니라 로그인 서버의 user_banned 로 탈퇴를 안다
alter table app.account_suspensions add column kind text not null default 'admin' check (kind in ('admin', 'withdrawn'));

alter table app.client_account_log drop constraint client_account_log_action_check;
alter table app.client_account_log add constraint client_account_log_action_check
  check (action in ('invite_create', 'invite_revoke', 'invite_accept', 'invite_wrong_email', 'unlink', 'account_delete', 'account_withdraw'));

create function public.withdraw_my_client_account(p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  amr jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb -> 'amr';
  e   text;
begin
  if app.client_gate(null) is not null then
    raise exception 'FORBIDDEN: 고객 계정만 탈퇴할 수 있습니다' using errcode = '42501';
  end if;
  -- 로그인한 채로 둔 기기에서 남이 누르지 못하게, 10분 안에 비밀번호로 다시 로그인한 세션만 받는다(토큰의 amr). jsonb_path 로 배열이 아닌 값도 거른다
  if not exists (
    select 1 from jsonb_path_query(coalesce(amr, '[]'), '$[*] ? (@.method == "password" && @.timestamp.type() == "number")') a
     where (a ->> 'timestamp')::numeric > extract(epoch from now() - interval '10 minutes')) then
    raise exception 'REAUTH: 비밀번호를 다시 확인해 주세요' using errcode = '42501';
  end if;
  select lower(u.email) into e from auth.users u where u.id = uid for update;
  if e is distinct from lower(btrim(p_email)) then
    raise exception 'VALIDATION: 탈퇴할 계정의 이메일을 정확히 입력해 주세요' using errcode = '22023';
  end if;
  -- 고객 계정은 업무 계정·관리자가 될 수 없지만(STAFF_ACCOUNT), 로그인 서버에서 막는 일이라 한 번 더 본다
  if exists (select 1 from public.workspaces w where w.owner_user_id = uid) or exists (select 1 from app.admins a where a.user_id = uid) then
    raise exception 'VALIDATION: 업무 계정은 여기서 탈퇴할 수 없습니다' using errcode = '22023';
  end if;
  -- 두 번 눌러도 한 번만(위 for update 로 같은 계정 요청은 차례로 온다)
  insert into app.account_suspensions (user_id, reason, suspended_by, kind) values (uid, null, uid, 'withdrawn')
  on conflict (user_id) do nothing;
  if not found then
    return;
  end if;
  -- 열린 초대가 남으면 같은 이메일로 다시 연결될 수 있어 닫는다(재초대 정책은 결정 뒤)
  update app.client_invites v set status = 'revoked' where v.status = 'open' and v.email = e;
  update auth.users u set banned_until = now() + interval '100 years' where u.id = uid;
  delete from auth.sessions s where s.user_id = uid;
  delete from auth.refresh_tokens t where t.user_id = uid::text;
  insert into app.client_account_log (user_id, action, actor, actor_id) values (uid, 'account_withdraw', 'client', uid);
end $$;
revoke execute on function public.withdraw_my_client_account(text) from public, anon;
grant execute on function public.withdraw_my_client_account(text) to authenticated;

-- 탈퇴 계정은 관리자 「재개」로 되살리지 않는다. 정지 줄만 지우면 로그인 서버 차단(banned_until)은 남아 반쯤 풀린 상태가 된다.
-- 되살리기·재초대는 주인님 결정 뒤 따로 만든다
create or replace function public.admin_resume_account(p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin();
begin
  if exists (select 1 from app.account_suspensions s where s.user_id = p_user_id and s.kind = 'withdrawn') then
    raise exception 'VALIDATION: 탈퇴한 계정은 재개할 수 없습니다' using errcode = '22023';
  end if;
  delete from app.account_suspensions s where s.user_id = p_user_id;
  if not found then
    raise exception 'NOT_FOUND: 정지된 계정이 아닙니다' using errcode = 'P0002';
  end if;
  perform app.admin_log(me, 'admin_resume_account', jsonb_build_object('user_id', p_user_id), 1);
end;
$$;
