-- BACKEND-011: FLOW-D(20261211002000) 기록 보호 트리거 함수의 실행 권한 회수.
-- 다른 트리거 함수(request_feedback_log_immutable 등)와 같게 맞춘다. 트리거 함수라 직접 호출은 원래 거부되므로 동작 변화는 없다.
-- 발견: RELEASE-NEXT-85 PG17 연습(7절 참고). 되돌림: grant execute on function app.client_account_log_immutable() to public;
revoke execute on function app.client_account_log_immutable() from public, anon, authenticated;
