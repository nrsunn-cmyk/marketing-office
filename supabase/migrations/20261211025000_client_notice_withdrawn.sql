-- NOTICE-WITHDRAWN-A: 상담에 연결된 고객 계정이 하나 이상이고 그 전부가 이용 종료(withdrawn)면 진행 문자를 막는다.
-- 대상 판정 하나(021)만 바꾸므로 관리자 미리보기·발송(client_notice_block), 오래된 대기 정리(drop_stale), 발송 직전 재확인(notify_claim)에 함께 걸린다.
-- 계정 없이 접수만 한 상담, 탈퇴하지 않은 계정이 하나라도 남은 상담은 지금처럼 보낸다. 동의 기록은 바꾸지 않는다.
create or replace function app.client_notice_ineligible(p_project uuid, q public.public_inquiries) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from app.client_account_inquiries l where l.inquiry_id = q.id and l.unlinked_at is null)
     and not exists (select 1 from app.client_account_inquiries l
                      where l.inquiry_id = q.id and l.unlinked_at is null
                        and not exists (select 1 from app.account_suspensions s where s.user_id = l.user_id and s.kind = 'withdrawn')) then 'WITHDRAWN'
    when not exists (select 1 from app.public_inquiry_consent_versions v where v.version = q.consent_version and v.purpose like '%진행 상황 안내%') then 'NO_CONSENT'
    when q.phone_digits !~ '^01[016789][0-9]{7,8}$' then 'NOT_MOBILE'
    when not exists (select 1 from app.request_project_updates u where u.project_id = p_project and u.client_visible and u.hidden_at is null)
     and not exists (select 1 from app.request_project_items i where i.project_id = p_project and i.client_visible and i.hidden_at is null) then 'NOTHING_VISIBLE'
  end
$$;
revoke execute on function app.client_notice_ineligible(uuid, public.public_inquiries) from public, anon, authenticated;
