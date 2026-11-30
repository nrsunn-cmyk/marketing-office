-- 20261130012100에서 추가한 트리거와 함수를 제거한다. 이미 정리된 식별값은 복구하지 않는다.
drop trigger if exists public_inquiries_expire_client_hash on public.public_inquiries;
drop function if exists app.public_inquiry_expire_client_hash();
drop function if exists app.public_inquiry_client_hash_days();
