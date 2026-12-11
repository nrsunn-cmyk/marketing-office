-- FLOW-C3-CLIENT-NOTICE-02(QA-FLOWC3-NOTICE-01 N1): 대기로 남은 고객 문자가 나중에 확인 없이 나가지 않게 한다
--   - 가져가기 직전에 같은 트랜잭션에서 조건(동의·휴대전화·공개한 것)을 다시 본다. 맞지 않으면 보내지 않고 실패로 닫는다.
--   - 만든 지 5분이 지난 대기 줄도 닫는다. 그래서 30분 뒤 다시 눌러도 밀린 것과 함께 2통이 나가지 않는다.
alter table app.notify_outbox add column project_id uuid; -- 지워진 프로젝트면 공개한 것이 없어 보내지 않는다

-- 보낼 자격(30분 간격은 빼고). 자격이 있으면 null
create function app.client_notice_ineligible(p_project uuid, q public.public_inquiries) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when not exists (select 1 from app.public_inquiry_consent_versions v where v.version = q.consent_version and v.purpose like '%진행 상황 안내%') then 'NO_CONSENT'
    when q.phone_digits !~ '^01[016789][0-9]{7,8}$' then 'NOT_MOBILE'
    when not exists (select 1 from app.request_project_updates u where u.project_id = p_project and u.client_visible and u.hidden_at is null)
     and not exists (select 1 from app.request_project_items i where i.project_id = p_project and i.client_visible and i.hidden_at is null) then 'NOTHING_VISIBLE'
  end
$$;
revoke execute on function app.client_notice_ineligible(uuid, public.public_inquiries) from public, anon, authenticated;

create or replace function app.client_notice_block(p_project uuid, q public.public_inquiries) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(app.client_notice_ineligible(p_project, q),
    case when exists (select 1 from app.notify_outbox o where o.inquiry_id = q.id and o.kind = 'client_update' and o.status <> 'failed'
                       and o.created_at > now() - interval '30 minutes') then 'TOO_SOON' end)
$$;

-- 더는 보내면 안 되는 대기 줄을 닫는다(p_inquiry 가 null 이면 전부). 상담이 지워진 줄도 닫는다
create function app.client_notice_drop_stale(p_inquiry uuid) returns void
language sql security definer set search_path = '' as $$
  update app.notify_outbox o set status = 'failed', last_error = '보내지 않음'
   where o.channel = 'client_sms' and o.status = 'pending' and (p_inquiry is null or o.inquiry_id = p_inquiry)
     and (o.created_at <= now() - interval '5 minutes'
          or not exists (select 1 from public.public_inquiries q where q.id = o.inquiry_id and app.client_notice_ineligible(o.project_id, q) is null))
$$;
revoke execute on function app.client_notice_drop_stale(uuid) from public, anon, authenticated;

create or replace function public.notify_claim(p_channels text[], p_limit integer, p_signed_at bigint, p_nonce uuid, p_signature text)
returns table (id uuid, channel text, recipient text, ref_code text, summary text, received_at timestamptz, attempts integer, kind text, item_count integer)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  lim int := least(50, greatest(1, coalesce(p_limit, 20)));
begin
  perform app.notify_check_signature('notify_claim|' || p_signed_at || '|' || p_nonce || '|' || array_to_string(coalesce(p_channels, '{}'), ',') || '|' || lim,
                                     p_signed_at, p_nonce, p_signature);
  if 'client_sms' = any (coalesce(p_channels, '{}')) then
    perform app.client_notice_drop_stale(null);
  end if;
  return query
    with picked as (
      select o.id from app.notify_outbox o
       where o.channel = any (coalesce(p_channels, '{}'))
         and coalesce(o.retried_at, o.created_at) > now() - interval '1 day'
         and o.attempts < case when o.channel = 'client_sms' then 1 else app.notify_max_attempts() end
         and (o.channel <> 'client_sms' or (o.status = 'pending' and o.created_at > now() - interval '5 minutes'
               and exists (select 1 from public.public_inquiries q where q.id = o.inquiry_id and app.client_notice_ineligible(o.project_id, q) is null)))
         and (o.status in ('pending', 'failed') or (o.status = 'sending' and o.lease_until < now()))
       order by o.created_at
       limit lim
       for update skip locked
    )
    update app.notify_outbox o set status = 'sending', attempts = o.attempts + 1, lease_until = now() + interval '2 minutes'
      from picked where o.id = picked.id
    returning o.id, o.channel,
      case when o.channel = 'client_sms' then (select q.phone_digits from public.public_inquiries q where q.id = o.inquiry_id) else o.recipient end,
      o.ref_code, o.summary, o.received_at, o.attempts, o.kind, o.item_count;
end;
$$;

create or replace function public.admin_send_client_notice(p_project_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); q public.public_inquiries; b text; new_id uuid;
begin
  -- 상담 줄을 잠가 두 사람이 동시에 눌러도 한 번만 들어간다
  select i.* into q from public.public_inquiries i
   where i.id = (select p.inquiry_id from app.request_projects p where p.id = p_project_id) for update;
  if q.id is null then
    raise exception 'NOT_FOUND: 프로젝트를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  perform app.client_notice_drop_stale(q.id);
  b := app.client_notice_block(p_project_id, q);
  if b is not null then
    return jsonb_build_object('ok', false, 'block', b);
  end if;
  insert into app.notify_outbox (inquiry_id, ref_code, summary, received_at, channel, recipient, kind, project_id)
  values (q.id, q.ref_code, '진행 소식', now(), 'client_sms', 'client', 'client_update', p_project_id) returning id into new_id;
  perform app.admin_log(me, 'admin_send_client_notice', jsonb_build_object('project', p_project_id, 'id', new_id), 1);
  return jsonb_build_object('ok', true, 'id', new_id);
end $$;
