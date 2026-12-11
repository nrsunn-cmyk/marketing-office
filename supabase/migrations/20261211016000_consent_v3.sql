-- CONSENT-V3-01: 공개 상담 동의 새 판. 수집·이용 목적에 「진행 상황 안내」를 더한다(주인님 승인 2026-12-11)
-- 앞선 판에 동의한 상담은 그대로 둔다(동의를 넓히지 않는다). 나머지 3요소는 v2 와 같다.
insert into app.public_inquiry_consent_versions (version, published_on, purpose, items, retention, refusal, note)
select 'privacy-v3-20261211', '2026-12-11', '프로젝트 상담 확인, 견적 안내, 회신 연락 및 진행 상황 안내', v.items, v.retention, v.refusal,
       '목적에 「진행 상황 안내」를 더함(주인님 승인 2026-12-11)'
  from app.public_inquiry_consent_versions v where v.version = 'privacy-v2-20261124';
