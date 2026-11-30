-- ADM-B3 (ADMIN-ROADMAP-01 관리자 4차): 관리자 명단 보기(읽기만)
-- 보고서: Plan/Claude-Backend-20261130/ADM-B3-ADMIN-LIST.md
--
-- 원칙
--   1) 기존 표·함수는 바꾸지 않는다. 관리자 읽기 RPC 1개만 더한다.
--   2) 추가·삭제는 화면에 두지 않는다(관리자 권한을 화면에서 늘리는 길을 만들지 않음). 지금처럼 SQL Editor 로만 한다.
--   3) 관리자만(app.assert_admin, 아니면 FORBIDDEN). 열람 기록 1줄(이메일 없이 건수만).

create or replace function public.admin_list_admins()
returns table (email text, note text, added_at timestamptz, last_sign_in_at timestamptz, is_me boolean)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  n  int;
begin
  return query
    select u.email::text, a.note, a.created_at, u.last_sign_in_at, a.user_id = me
      from app.admins a
      left join auth.users u on u.id = a.user_id
     order by a.created_at, u.email;
  get diagnostics n = row_count;
  perform app.admin_log(me, 'admin_list_admins', '{}'::jsonb, n);
end;
$$;
revoke execute on function public.admin_list_admins() from public, anon;
grant execute on function public.admin_list_admins() to authenticated;
