-- ADMIN-SESSION-CHECK-01: 로그아웃(세션 폐기)·정지(ban)된 관리자의 남은 접근 토큰을 관리자 화면·RPC 에서 바로 거절한다
-- (QA-HANG-GUARD-03 판정 차이, Codex-master msg_603efb4f4d14·msg_ad6870983ac1)
-- 앱은 관리자 확인을 인증 서버에 묻지 않는다(a85b4be, 인증 서버가 멈춰도 화면이 끝남). 대신 DB 만 보고 막는다.
-- 관리자 확인은 모두 app.is_admin() 한곳을 거친다:
--   화면·내보내기·자동화 도구 API → public.admin_whoami(), 관리자 RPC 113곳 → app.assert_admin(),
--   자동화 도구 표·버킷 정책 19곳 → (select public.admin_whoami()), 숨긴 파일 영구 삭제 정책 → app.is_admin().
-- 그래서 app.is_admin() 에만 조건을 더한다. 전체 API 사전 요청(api_pre_request)과 토큰 시간 설정은 건드리지 않는다.

-- 지금 요청의 토큰이 아직 살아 있는 세션인지, 계정이 정지(ban)되지 않았는지
--   - 토큰의 session_id 가 auth.sessions 에 그 사람 것으로 남아 있어야 한다(로그아웃·모든 기기 로그아웃·탈퇴는 세션을 지운다)
--   - session_id 가 없거나 형식이 깨졌으면 거절한다. 인증 서버가 발급한 로그인 토큰에는 항상 있다.
--     관리자 기능을 쓰는 실제 경로(앱 화면·API·E2E)는 모두 그 토큰이다. 비밀키 스크립트·예약 실행기는 sub 가 없어 원래 관리자가 아니다
create function app.session_alive() returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from auth.users u where u.id = auth.uid() and u.banned_until > now())
     and case
           when c.sid is null then false
           when c.sid !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then false
           -- uuid 로 바꾸지 않고 글자로 비교한다. 실제 PG 는 이 SQL 함수를 펼치며 형식 검사보다 변환을 먼저 계산해 오류를 냈다(QA-ADMIN-SESSION-01 관찰 1)
           else exists (select 1 from auth.sessions s where s.user_id = auth.uid() and s.id::text = lower(c.sid))
         end
    from (select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id' as sid) c
$$;
revoke execute on function app.session_alive() from public, anon, authenticated;

create or replace function app.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from app.admins a where a.user_id = auth.uid()) and app.session_alive()
$$;
