-- 상담 접수 설정 표 RLS 켜기(주인님 「12진행」 2026-11-30, 운영 사후 점검 관찰 APPLY-20261130.md)
-- 보고서: Plan/Claude-Backend-20261130/INQUIRY-SETTINGS-RLS.md
--
-- app.public_inquiry_settings 는 처음부터 익명·로그인 권한이 0 이라 직접 읽고 쓸 수 없었다(1차 묶음 설계).
-- 다른 새 표와 맞춰 RLS 도 켠다(권한이 실수로 열려도 정책이 없으면 행이 보이지 않는 이중 잠금).
-- 이 표를 읽고 쓰는 함수는 모두 정의자(표 주인 권한)라 RLS 를 받지 않는다 → 화면·공개 폼 동작은 그대로다.
-- 정책은 두지 않는다(직접 접근을 허용할 역할이 없다). FORCE 는 쓰지 않는다(정의자 함수가 계속 읽어야 한다).
alter table app.public_inquiry_settings enable row level security;
