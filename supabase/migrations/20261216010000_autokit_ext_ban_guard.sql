-- EXT-BAN-GUARD-01: 정지(ban)된 관리자의 크롬 확장 연결 코드를 거절한다
-- 관리자 화면·RPC 는 app.is_admin() → app.session_alive() 에서 정지를 막는다(20261211023000).
-- 크롬 확장은 로그인 없이 연결 코드로만 들어오므로 그 검사를 거치지 않았다. 그래서 정지된 관리자도
-- 연결 코드를 폐기하지 않으면 원고를 계속 가져가고 결과를 보고할 수 있었다.
-- 두 함수에 「주인 계정이 지금 정지 중이 아님」 조건만 더한다. 이름·인자·반환·권한은 그대로다
-- (create or replace 는 기존 실행 권한을 유지한다). 정지가 풀리면 같은 코드가 다시 통한다.

create or replace function app.autokit_blog_ext_user(p_token text) returns uuid
language sql volatile security definer set search_path = '' as $$
  update public.autokit_blog_extension_tokens t set last_used_at = now()
   where t.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') and t.revoked_at is null
     and exists (select 1 from app.admins a where a.user_id = t.user_id)
     and not exists (select 1 from auth.users u where u.id = t.user_id and u.banned_until > now())
  returning t.user_id
$$;

create or replace function app.autokit_tistory_ext_user(p_token text) returns uuid
language sql volatile security definer set search_path = '' as $$
  update public.autokit_tistory_extension_tokens t set last_used_at = now()
   where t.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') and t.revoked_at is null
     and exists (select 1 from app.admins a where a.user_id = t.user_id)
     and not exists (select 1 from auth.users u where u.id = t.user_id and u.banned_until > now())
  returning t.user_id
$$;
