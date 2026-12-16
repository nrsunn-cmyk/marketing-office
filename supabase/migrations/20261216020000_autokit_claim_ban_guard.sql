-- CLAIM-BAN-GUARD-01: 정지(ban)된 관리자의 쓰레드·인스타 예약 실행을 거절한다(QA-EXT-BAN-GUARD-01 관찰 1, 주인님 승인 2026-12-16)
-- 예약 실행(cron-job.org → /api/autokit/{threads,insta}/dispatch)은 로그인 없이 예약 토큰으로만 들어와
-- app.session_alive() 의 정지 검사를 거치지 않았다. 그래서 정지된 관리자의 예약 글도 계속 올라갈 수 있었다.
-- 토큰 주인을 정하는 app.autokit_scheduler 한 곳에 「주인 계정이 지금 정지 중이 아님」 조건만 더한다.
-- 이 도우미를 쓰는 autokit_{threads,insta}_{claim,finish,idle} 6개가 모두 토큰을 모르는 것으로 처리된다(null → 아무것도 하지 않음).
-- 이름·인자·반환·실행 권한은 그대로다(create or replace 는 기존 revoke 상태를 유지한다). 정지가 풀리면 같은 토큰이 다시 통한다.
-- 정지 중에 「게시 중」이던 글은 결과 보고가 거절되어 그대로 남고, 정지가 풀린 뒤 claim 이 10분 넘은 것으로 보고 실패로 돌린다(다시 올리지 않음).

create or replace function app.autokit_scheduler(p_program text, p_token text) returns public.autokit_member_scheduler
language sql stable security definer set search_path = '' as $$
  select s from public.autokit_member_scheduler s join app.admins a on a.user_id = s.user_id
   where s.program = p_program and s.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
     and not exists (select 1 from auth.users u where u.id = s.user_id and u.banned_until > now())
$$;
