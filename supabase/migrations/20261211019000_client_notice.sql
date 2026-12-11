-- FLOW-C3-CLIENT-NOTICE-01: 관리자가 확인한 뒤 고객에게 「진행 소식이 있습니다」 문자를 보낸다
--   - 「진행 상황 안내」가 목적에 든 동의(privacy-v3 이후)를 한 고객에게만. 소식을 저장하는 것만으로는 아무것도 나가지 않는다.
--   - 고객 줄은 channel='client_sms'. 예전 앱은 이 채널을 달라고 하지 않으므로 배포 중에 관리자용 문구가 고객에게 갈 수 없다.
--   - 번호는 대기열에 저장하지 않는다(recipient='client'). 가져갈 때 상담에서 읽고, 상담이 지워졌으면 보내지 않는다.
--   - 자동으로 다시 보내지 않는다(같은 문자가 두 번 가고 비용이 드는 일을 막는다).
alter table app.notify_outbox drop constraint notify_outbox_kind_check;
alter table app.notify_outbox add constraint notify_outbox_kind_check check (kind in ('inquiry_new', 'client_feedback', 'client_update'));
alter table app.notify_outbox drop constraint notify_outbox_channel_check;
alter table app.notify_outbox add constraint notify_outbox_channel_check check (channel in ('email', 'sms', 'kakao', 'client_sms'));
alter table app.notify_outbox add constraint notify_outbox_client_check
  check ((channel = 'client_sms') = (kind = 'client_update') and (channel <> 'client_sms' or recipient = 'client'));

-- 고객 줄은 한 번만 가져가고, 번호는 상담에서 읽는다
create or replace function public.notify_claim(p_channels text[], p_limit integer, p_signed_at bigint, p_nonce uuid, p_signature text)
returns table (id uuid, channel text, recipient text, ref_code text, summary text, received_at timestamptz, attempts integer, kind text, item_count integer)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  lim int := least(50, greatest(1, coalesce(p_limit, 20)));
begin
  perform app.notify_check_signature('notify_claim|' || p_signed_at || '|' || p_nonce || '|' || array_to_string(coalesce(p_channels, '{}'), ',') || '|' || lim,
                                     p_signed_at, p_nonce, p_signature);
  return query
    with picked as (
      select o.id from app.notify_outbox o
       where o.channel = any (coalesce(p_channels, '{}'))
         and coalesce(o.retried_at, o.created_at) > now() - interval '1 day'
         and o.attempts < case when o.channel = 'client_sms' then 1 else app.notify_max_attempts() end
         and (o.channel <> 'client_sms' or exists (select 1 from public.public_inquiries q where q.id = o.inquiry_id))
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

-- 고객 줄의 오류는 업체 이름과 상태 코드만 남긴다(업체 응답에 번호가 섞일 수 있다)
create or replace function public.notify_report(p_id uuid, p_ok boolean, p_error text, p_signed_at bigint, p_nonce uuid, p_signature text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.notify_check_signature('notify_report|' || p_signed_at || '|' || p_nonce || '|' || p_id || '|' || p_ok, p_signed_at, p_nonce, p_signature);
  update app.notify_outbox o
     set status = case when p_ok then 'sent' else 'failed' end,
         sent_at = case when p_ok then now() end,
         last_error = case when p_ok then null
                           when o.channel = 'client_sms' then coalesce(substring(p_error from '^[A-Za-z]{1,20} [0-9]{3}(?![0-9])'), '보내지 못함')
                           else left(coalesce(p_error, '알 수 없는 오류'), 300) end,
         lease_until = null
   where o.id = p_id and o.status = 'sending';
end;
$$;

-- 고객 줄은 「다시 보내기」 대신 미리보기부터 새로 한다
create or replace function public.admin_list_notify_outbox(p_limit integer default 30)
returns table (id uuid, ref_code text, channel text, recipient text, status text, attempts integer, last_error text, created_at timestamptz, sent_at timestamptz, can_retry boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare me uuid := app.assert_admin(); lim int := least(100, greatest(1, coalesce(p_limit, 30))); n int;
begin
  return query
    select o.id, o.ref_code, o.channel, o.recipient, o.status, o.attempts, o.last_error, o.created_at, o.sent_at,
           o.channel <> 'client_sms' and (o.status = 'failed' or (o.status = 'pending' and coalesce(o.retried_at, o.created_at) <= now() - interval '1 day'))
      from app.notify_outbox o order by o.created_at desc, o.id desc limit lim;
  get diagnostics n = row_count;
  perform app.admin_log(me, 'admin_list_notify_outbox', jsonb_build_object('limit', lim), n);
end;
$$;

create or replace function public.admin_retry_notify(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin();
begin
  update app.notify_outbox o set status = 'pending', attempts = 0, last_error = null, lease_until = null, retried_at = now()
   where o.id = p_id and o.status in ('failed', 'pending') and o.channel <> 'client_sms';
  if not found then
    raise exception 'NOT_FOUND: 다시 보낼 알림을 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  perform app.admin_log(me, 'admin_retry_notify', jsonb_build_object('id', p_id), 1);
end;
$$;

-- 보낼 수 없는 까닭. 보낼 수 있으면 null
create function app.client_notice_block(p_project uuid, q public.public_inquiries) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when not exists (select 1 from app.public_inquiry_consent_versions v where v.version = q.consent_version and v.purpose like '%진행 상황 안내%') then 'NO_CONSENT'
    when q.phone_digits !~ '^01[016789][0-9]{7,8}$' then 'NOT_MOBILE'
    when not exists (select 1 from app.request_project_updates u where u.project_id = p_project and u.client_visible and u.hidden_at is null)
     and not exists (select 1 from app.request_project_items i where i.project_id = p_project and i.client_visible and i.hidden_at is null) then 'NOTHING_VISIBLE'
    when exists (select 1 from app.notify_outbox o where o.inquiry_id = q.id and o.kind = 'client_update' and o.status <> 'failed'
                  and o.created_at > now() - interval '30 minutes') then 'TOO_SOON'
  end
$$;
revoke execute on function app.client_notice_block(uuid, public.public_inquiries) from public, anon, authenticated;

create function public.admin_preview_client_notice(p_project_id uuid) returns jsonb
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
              where o.inquiry_id = q.id and o.kind = 'client_update' order by o.created_at desc, o.id desc limit 1));
end $$;

-- 대기열에 한 줄. 실제 발송은 앱(dispatch)이 한다. 돌려줌: {ok, id} 또는 {ok:false, block}
create function public.admin_send_client_notice(p_project_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); q public.public_inquiries; b text; new_id uuid;
begin
  -- 상담 줄을 잠가 두 사람이 동시에 눌러도 한 번만 들어간다
  select i.* into q from public.public_inquiries i
   where i.id = (select p.inquiry_id from app.request_projects p where p.id = p_project_id) for update;
  if q.id is null then
    raise exception 'NOT_FOUND: 프로젝트를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  b := app.client_notice_block(p_project_id, q);
  if b is not null then
    return jsonb_build_object('ok', false, 'block', b);
  end if;
  insert into app.notify_outbox (inquiry_id, ref_code, summary, received_at, channel, recipient, kind)
  values (q.id, q.ref_code, '진행 소식', now(), 'client_sms', 'client', 'client_update') returning id into new_id;
  perform app.admin_log(me, 'admin_send_client_notice', jsonb_build_object('project', p_project_id, 'id', new_id), 1);
  return jsonb_build_object('ok', true, 'id', new_id);
end $$;

revoke execute on function public.admin_preview_client_notice(uuid), public.admin_send_client_notice(uuid) from public, anon;
grant execute on function public.admin_preview_client_notice(uuid), public.admin_send_client_notice(uuid) to authenticated;
