-- NOTICE-WITHDRAWN-HISTORY: 관리자가 탈퇴 계정 연결을 끊어도 진행 문자 차단이 풀리지 않게 한다(025 빈틈 보완).
-- 판정: 지금 연결된 계정 중 탈퇴하지 않은 계정이 없고, 이 상담에 한 번이라도 연결됐던 계정 중 탈퇴 계정이 있으면 WITHDRAWN.
--   · 탈퇴하지 않은 계정이 연결돼 있으면 지금처럼 나머지 조건(동의·휴대전화·공개 소식)만 본다.
--   · 탈퇴 계정이 연결된 적 없는 상담(계정 없이 접수, 관리자 정지만 있음, 탈퇴 아닌 연결만 끊김)은 지금과 같다.
-- 연결을 끊어도 client_account_inquiries 줄은 남고(unlinked_at 만 채움) 탈퇴 기록(account_suspensions kind=withdrawn)은 풀 수 없으므로 근거가 사라지지 않는다.
-- 대상 판정 하나만 바꾸므로 관리자 미리보기·발송(client_notice_block), 오래된 대기 정리, 발송 직전 재확인에 함께 걸린다.
create or replace function app.client_notice_ineligible(p_project uuid, q public.public_inquiries) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when not exists (select 1 from app.client_account_inquiries l
                      where l.inquiry_id = q.id and l.unlinked_at is null
                        and not exists (select 1 from app.account_suspensions s where s.user_id = l.user_id and s.kind = 'withdrawn'))
     and exists (select 1 from app.client_account_inquiries l join app.account_suspensions s on s.user_id = l.user_id and s.kind = 'withdrawn'
                  where l.inquiry_id = q.id) then 'WITHDRAWN'
    when not exists (select 1 from app.public_inquiry_consent_versions v where v.version = q.consent_version and v.purpose like '%진행 상황 안내%') then 'NO_CONSENT'
    when q.phone_digits !~ '^01[016789][0-9]{7,8}$' then 'NOT_MOBILE'
    when not exists (select 1 from app.request_project_updates u where u.project_id = p_project and u.client_visible and u.hidden_at is null)
     and not exists (select 1 from app.request_project_items i where i.project_id = p_project and i.client_visible and i.hidden_at is null) then 'NOTHING_VISIBLE'
  end
$$;
revoke execute on function app.client_notice_ineligible(uuid, public.public_inquiries) from public, anon, authenticated;

-- 관리자 상담 화면의 계정 목록에 withdrawn(고객이 직접 이용 종료) 칸을 더한다. 기존 칸은 그대로라 옛 화면도 깨지지 않는다.
-- suspended 는 지금처럼 정지 기록이 있으면 true(관리자 정지·탈퇴 모두). 화면은 withdrawn 이 true 면 「이용 종료」, 아니고 suspended 면 「정지」로 보여 준다.
create or replace function public.admin_list_client_accounts(p_inquiry_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  r  jsonb;
begin
  r := jsonb_build_object(
    'accounts', (select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', l.user_id, 'email_masked', app.mask_email(u.email::text), 'display_name', c.display_name,
        'linked_at', l.linked_at, 'unlinked_at', l.unlinked_at,
        'suspended', s.user_id is not null,
        'withdrawn', coalesce(s.kind = 'withdrawn', false)) order by l.linked_at, l.user_id), '[]'::jsonb)
        from app.client_account_inquiries l join app.client_accounts c on c.user_id = l.user_id left join auth.users u on u.id = l.user_id
             left join app.account_suspensions s on s.user_id = l.user_id
       where l.inquiry_id = p_inquiry_id),
    'invites', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', v.id, 'email_masked', app.mask_email(v.email),
        'status', case when v.status = 'open' and v.expires_at <= now() then 'expired' else v.status end,
        'expires_at', v.expires_at, 'created_at', v.created_at, 'accepted_at', v.accepted_at) order by v.created_at desc, v.id), '[]'::jsonb)
        from app.client_invites v where v.inquiry_id = p_inquiry_id));
  perform app.admin_log(me, 'admin_list_client_accounts', jsonb_build_object('inquiry_id', p_inquiry_id), jsonb_array_length(r -> 'accounts'));
  return r;
end $$;

-- 문자 카드 미리보기에 active_accounts(지금 연결된 계정 중 탈퇴하지 않은 계정 수, 관리자 정지 계정 포함)를 더한다.
-- 1 이상이면 WITHDRAWN 으로 막히지 않는다. 기존 칸은 그대로다.
create or replace function public.admin_preview_client_notice(p_project_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); q public.public_inquiries;
begin
  select i.* into q from public.public_inquiries i join app.request_projects p on p.inquiry_id = i.id where p.id = p_project_id;
  if q.id is null then
    raise exception 'NOT_FOUND: 프로젝트를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  perform app.admin_log(me, 'admin_preview_client_notice', jsonb_build_object('project', p_project_id), 1);
  return jsonb_build_object('ref_code', q.ref_code, 'block', app.client_notice_block(p_project_id, q),
    'phone_masked', case when char_length(q.phone_digits) >= 10 then left(q.phone_digits, 3) || '-****-' || right(q.phone_digits, 4) else '****' end,
    'last', (select jsonb_build_object('status', o.status, 'at', o.created_at) from app.notify_outbox o
              where o.inquiry_id = q.id and o.kind = 'client_update' order by o.created_at desc, o.id desc limit 1),
    'active_accounts', (select count(*) from app.client_account_inquiries l
                         where l.inquiry_id = q.id and l.unlinked_at is null
                           and not exists (select 1 from app.account_suspensions s where s.user_id = l.user_id and s.kind = 'withdrawn')));
end $$;
