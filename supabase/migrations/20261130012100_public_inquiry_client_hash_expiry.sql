-- 배포 번호: 원래 20261128001000(R2). 운영·통합 기준 4cdab3f 의 최신 20261130012000 뒤로 번호만 바꿈(내용 동일, Master msg_8db48583cff7)
-- PUBLIC-INQUIRY-R2-E4-01 (R2): 공개 상담 접속자 구분값(client_hash)을 접수 2일 뒤 의미 없는 값으로 바꾼다
-- 설계: Plan/Claude-Backend-20261123/PUBLIC-INQUIRY-RETENTION-DESIGN-01.md 2절 T3·6-1절, 주인님 승인 2026-11-28(권장 2일)
--
-- 원칙
--   1) client_hash 는 제출 제한(10분·하루 창)에만 쓴다. 이틀이 지나면 제한 계산에 다시 쓰이지 않으므로 남겨 둘 이유가 없다.
--   2) 열이 not null 이고 64자 16진수 검사가 있으므로 지우지 않고 '0' 64개로 바꾼다.
--      서버는 HMAC 값만 보내므로 새 접수가 이 값과 섞이지 않는다.
--   3) 예약 작업은 쓰지 않는다. 표에 "넣은 뒤(문장 단위)" 트리거를 걸어, 접수가 들어올 때마다 정리한다
--      (일회용 번호 정리와 같은 방식). 접수 함수 submit_public_inquiry 본문은 바꾸지 않는다.
--   4) updated_at 은 건드리지 않는다(관리자 화면의 정렬·표시가 바뀌지 않게).
-- 되돌림: Plan/Claude-Backend-20261128/PUBLIC-INQUIRY-R2-E4-01/rollback_20261128001000.sql

-- 보관 일수(한 곳). 바꿀 때는 이 함수만 새 migration 으로 교체한다.
create or replace function app.public_inquiry_client_hash_days() returns int
language sql immutable set search_path = '' as $$
  select 2
$$;
revoke execute on function app.public_inquiry_client_hash_days() from public, anon, authenticated;

create or replace function app.public_inquiry_expire_client_hash() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.public_inquiries q
     set client_hash = repeat('0', 64)
   where q.created_at < now() - make_interval(days => app.public_inquiry_client_hash_days())
     and q.client_hash <> repeat('0', 64);
  return null;
end;
$$;
revoke execute on function app.public_inquiry_expire_client_hash() from public, anon, authenticated;

create trigger public_inquiries_expire_client_hash
  after insert on public.public_inquiries
  for each statement execute function app.public_inquiry_expire_client_hash();

-- 이미 쌓인 행도 한 번 정리한다(적용 시점 기준 2일 지난 행)
update public.public_inquiries q
   set client_hash = repeat('0', 64)
 where q.created_at < now() - make_interval(days => app.public_inquiry_client_hash_days())
   and q.client_hash <> repeat('0', 64);
