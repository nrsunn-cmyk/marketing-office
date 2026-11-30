-- ADM-A3 (ADMIN-ROADMAP-01 관리자 3차): 새 공개 상담 알림(메일·카카오 알림톡·문자)
-- 주인님 결정(2026-11-30): 메일·카카오톡·문자 모두. 메일 Resend, 카카오톡·문자 솔라피. 가입·키 입력은 주인님.
-- 보고서: Plan/Claude-Backend-20261130/ADM-A3-INQUIRY-NOTIFY.md
--
-- 흐름
--   1) 상담이 저장되면(트리거) 켜 둔 채널·받는 사람마다 발송 대기열(app.notify_outbox)에 한 줄씩 넣는다.
--   2) 앱 서버가 응답 뒤(after) 대기열을 가져가 Resend·솔라피로 보내고 결과를 적는다. 키가 없는 채널은 가져가지 않는다(대기 유지).
--   3) 실패하면 최대 3번까지 다시 보낸다(관리자 「지금 보내기」·주기 호출). 하루 지난 건은 더 보내지 않는다.
-- 원칙
--   · 알림 내용에 개인정보(이름·연락처·요청 내용)를 넣지 않는다. 참조 번호·서비스·접수 시각만.
--   · 앱에는 service_role 이 없다. 대기열 가져가기·결과 적기는 서버만 아는 서명(PUBLIC_INQUIRY_SIGNING_KEY 와 같은 DB 비밀값)으로 막는다.
--   · 받는 사람 설정은 관리자만(낙관적 판 번호). 열람 기록에는 개수만.
--   · 기존 표·함수는 바꾸지 않는다. 표 2개·트리거 1개·RPC 7개를 더한다.

-- ─────────────────────────────────────────────
-- 1) 표
-- ─────────────────────────────────────────────
create table app.notify_settings (
  id            smallint primary key default 1 check (id = 1),
  email_enabled boolean not null default false,
  sms_enabled   boolean not null default false,
  kakao_enabled boolean not null default false,
  email_to      text[] not null default '{}' check (cardinality(email_to) <= 5),
  phone_to      text[] not null default '{}' check (cardinality(phone_to) <= 5),
  revision      integer not null default 1 check (revision >= 1),
  updated_at    timestamptz not null default now(),
  updated_by    uuid references auth.users (id)
);
insert into app.notify_settings (id) values (1);
alter table app.notify_settings enable row level security;
revoke all on app.notify_settings from public, anon, authenticated;

create table app.notify_outbox (
  id          uuid primary key default gen_random_uuid(),
  inquiry_id  uuid references public.public_inquiries (id) on delete set null,
  ref_code    text not null,
  summary     text not null default '' check (char_length(summary) <= 200),
  received_at timestamptz not null,
  channel     text not null check (channel in ('email', 'sms', 'kakao')),
  recipient   text not null check (char_length(recipient) between 1 and 254),
  status      text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts    integer not null default 0 check (attempts between 0 and 10),
  last_error  text check (last_error is null or char_length(last_error) <= 300),
  lease_until timestamptz,
  created_at  timestamptz not null default now(),
  retried_at  timestamptz,  -- 관리자 「다시 보내기」 시각(처음 대기열 시각 created_at 은 그대로 둔다, QA-ADM-A3-NOTIFY-01 O2)
  sent_at     timestamptz
);
create index notify_outbox_status_idx on app.notify_outbox (status, created_at);
alter table app.notify_outbox enable row level security;
revoke all on app.notify_outbox from public, anon, authenticated;

-- 다시 보내기 한도(한 곳)
create or replace function app.notify_max_attempts() returns int language sql immutable set search_path = '' as $$ select 3 $$;
revoke execute on function app.notify_max_attempts() from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 2) 상담 저장 → 대기열(같은 트랜잭션. 대기열 실패가 접수를 막지 않게 예외는 삼킨다)
-- ─────────────────────────────────────────────
create or replace function app.notify_enqueue_inquiry() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  s   app.notify_settings;
  svc text;
  r   text;
begin
  select * into s from app.notify_settings where id = 1;
  if s.id is null or not (s.email_enabled or s.sms_enabled or s.kakao_enabled) then return new; end if;
  select left(string_agg(app.public_inquiry_service_label(x), ', ' order by o), 200) into svc from unnest(new.services) with ordinality as t(x, o);
  begin
    if s.email_enabled then
      foreach r in array s.email_to loop
        insert into app.notify_outbox (inquiry_id, ref_code, summary, received_at, channel, recipient) values (new.id, new.ref_code, coalesce(svc, ''), new.created_at, 'email', r);
      end loop;
    end if;
    if s.sms_enabled then
      foreach r in array s.phone_to loop
        insert into app.notify_outbox (inquiry_id, ref_code, summary, received_at, channel, recipient) values (new.id, new.ref_code, coalesce(svc, ''), new.created_at, 'sms', r);
      end loop;
    end if;
    if s.kakao_enabled then
      foreach r in array s.phone_to loop
        insert into app.notify_outbox (inquiry_id, ref_code, summary, received_at, channel, recipient) values (new.id, new.ref_code, coalesce(svc, ''), new.created_at, 'kakao', r);
      end loop;
    end if;
  exception when others then
    -- 알림이 안 들어가도 상담 접수는 지킨다(관리자 화면의 새 상담 배지로 알 수 있다)
    null;
  end;
  return new;
end;
$$;
revoke execute on function app.notify_enqueue_inquiry() from public, anon, authenticated;
create trigger public_inquiries_notify after insert on public.public_inquiries
  for each row execute function app.notify_enqueue_inquiry();

-- ─────────────────────────────────────────────
-- 3) 서버 전용(서명): 가져가기·결과 적기
--    서명 = HMAC(DB 비밀값 public_inquiry_signing, 메시지). 5분 안·일회용 번호(app.public_inquiry_nonces 재사용)
-- ─────────────────────────────────────────────
create or replace function app.notify_check_signature(p_message text, p_signed_at bigint, p_nonce uuid, p_signature text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  secret text;
  now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  select s.value into secret from app.server_secrets s where s.name = 'public_inquiry_signing';
  if secret is null or p_signed_at is null or p_nonce is null or p_signature is null
     or lower(p_signature) <> app.hmac_sha256(convert_to(secret, 'UTF8'), convert_to(p_message, 'UTF8')) then
    raise exception 'BAD_SIGNATURE: 서버 서명이 맞지 않습니다' using errcode = '42501';
  end if;
  if abs(now_ms - p_signed_at) > 300000 then
    raise exception 'BAD_SIGNATURE: 서명 시각이 너무 오래되었습니다' using errcode = '42501';
  end if;
  begin
    insert into app.public_inquiry_nonces (nonce) values (p_nonce);
  exception when unique_violation then
    raise exception 'BAD_SIGNATURE: 이미 쓴 요청입니다' using errcode = '42501';
  end;
end;
$$;
revoke execute on function app.notify_check_signature(text, bigint, uuid, text) from public, anon, authenticated;

-- 보낼 것 가져가기. p_channels = 키가 있는 채널만(없는 채널은 대기로 남는다). 2분 동안 다른 서버가 못 가져간다
create or replace function public.notify_claim(p_channels text[], p_limit integer, p_signed_at bigint, p_nonce uuid, p_signature text)
returns table (id uuid, channel text, recipient text, ref_code text, summary text, received_at timestamptz, attempts integer)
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
         and o.attempts < app.notify_max_attempts()
         and (o.status in ('pending', 'failed') or (o.status = 'sending' and o.lease_until < now()))
       order by o.created_at
       limit lim
       for update skip locked
    )
    update app.notify_outbox o set status = 'sending', attempts = o.attempts + 1, lease_until = now() + interval '2 minutes'
      from picked where o.id = picked.id
    returning o.id, o.channel, o.recipient, o.ref_code, o.summary, o.received_at, o.attempts;
end;
$$;
revoke execute on function public.notify_claim(text[], integer, bigint, uuid, text) from public;
grant execute on function public.notify_claim(text[], integer, bigint, uuid, text) to anon, authenticated;

create or replace function public.notify_report(p_id uuid, p_ok boolean, p_error text, p_signed_at bigint, p_nonce uuid, p_signature text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.notify_check_signature('notify_report|' || p_signed_at || '|' || p_nonce || '|' || p_id || '|' || p_ok, p_signed_at, p_nonce, p_signature);
  update app.notify_outbox o
     set status = case when p_ok then 'sent' else 'failed' end,
         sent_at = case when p_ok then now() end,
         last_error = case when p_ok then null else left(coalesce(p_error, '알 수 없는 오류'), 300) end,
         lease_until = null
   where o.id = p_id and o.status = 'sending';
end;
$$;
revoke execute on function public.notify_report(uuid, boolean, text, bigint, uuid, text) from public;
grant execute on function public.notify_report(uuid, boolean, text, bigint, uuid, text) to anon, authenticated;

-- ─────────────────────────────────────────────
-- 4) 관리자: 받는 사람 설정·대기열 보기·다시 보내기
-- ─────────────────────────────────────────────
create or replace function public.admin_get_notify_settings() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); s app.notify_settings;
begin
  select * into s from app.notify_settings where id = 1;
  perform app.admin_log(me, 'admin_get_notify_settings', '{}'::jsonb, 1);
  return jsonb_build_object('emailEnabled', s.email_enabled, 'smsEnabled', s.sms_enabled, 'kakaoEnabled', s.kakao_enabled,
                            'emailTo', to_jsonb(s.email_to), 'phoneTo', to_jsonb(s.phone_to), 'revision', s.revision, 'updatedAt', s.updated_at);
end;
$$;
revoke execute on function public.admin_get_notify_settings() from public, anon;
grant execute on function public.admin_get_notify_settings() to authenticated;

create or replace function public.admin_set_notify_settings(
  p_email_enabled boolean, p_sms_enabled boolean, p_kakao_enabled boolean, p_email_to text[], p_phone_to text[], p_revision integer
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me     uuid := app.assert_admin();
  s      app.notify_settings;
  emails text[];
  phones text[];
  x      text;
begin
  select * into s from app.notify_settings where id = 1 for update;
  if p_revision is distinct from s.revision then
    raise exception 'CONFLICT: 다른 관리자가 먼저 알림 설정을 바꿨습니다. 새로 고친 뒤 다시 시도해 주세요' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(distinct lower(btrim(e))) filter (where btrim(e) <> ''), '{}') into emails from unnest(coalesce(p_email_to, '{}')) e;
  select coalesce(array_agg(distinct regexp_replace(p, '[^0-9]', '', 'g')) filter (where btrim(p) <> ''), '{}') into phones from unnest(coalesce(p_phone_to, '{}')) p;
  if cardinality(emails) > 5 or cardinality(phones) > 5 then
    raise exception 'VALIDATION: 받는 사람은 채널마다 5명까지입니다' using errcode = '22023';
  end if;
  foreach x in array emails loop
    if char_length(x) > 254 or x !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      raise exception 'VALIDATION: 이메일 형식이 올바르지 않습니다' using errcode = '22023';
    end if;
  end loop;
  foreach x in array phones loop
    if x !~ '^01[016789][0-9]{7,8}$' then
      raise exception 'VALIDATION: 휴대전화 번호 형식이 올바르지 않습니다(010으로 시작하는 10~11자리)' using errcode = '22023';
    end if;
  end loop;
  if p_email_enabled and cardinality(emails) = 0 then
    raise exception 'VALIDATION: 메일 알림을 켜려면 받는 이메일을 하나 이상 적어 주세요' using errcode = '22023';
  end if;
  if (p_sms_enabled or p_kakao_enabled) and cardinality(phones) = 0 then
    raise exception 'VALIDATION: 문자·카카오톡 알림을 켜려면 받는 휴대전화 번호를 하나 이상 적어 주세요' using errcode = '22023';
  end if;
  update app.notify_settings set email_enabled = coalesce(p_email_enabled, false), sms_enabled = coalesce(p_sms_enabled, false),
         kakao_enabled = coalesce(p_kakao_enabled, false), email_to = emails, phone_to = phones,
         revision = revision + 1, updated_at = now(), updated_by = me
   where id = 1 returning * into s;
  perform app.admin_log(me, 'admin_set_notify_settings',
    jsonb_build_object('email', s.email_enabled, 'sms', s.sms_enabled, 'kakao', s.kakao_enabled, 'emails', cardinality(emails), 'phones', cardinality(phones)), 1);
  return jsonb_build_object('revision', s.revision);
end;
$$;
revoke execute on function public.admin_set_notify_settings(boolean, boolean, boolean, text[], text[], integer) from public, anon;
grant execute on function public.admin_set_notify_settings(boolean, boolean, boolean, text[], text[], integer) to authenticated;

-- 최근 알림(최신 순, 최대 100)
create or replace function public.admin_list_notify_outbox(p_limit integer default 30)
returns table (id uuid, ref_code text, channel text, recipient text, status text, attempts integer, last_error text, created_at timestamptz, sent_at timestamptz, can_retry boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare me uuid := app.assert_admin(); lim int := least(100, greatest(1, coalesce(p_limit, 30))); n int;
begin
  return query
    select o.id, o.ref_code, o.channel, o.recipient, o.status, o.attempts, o.last_error, o.created_at, o.sent_at,
           (o.status = 'failed' or (o.status = 'pending' and coalesce(o.retried_at, o.created_at) <= now() - interval '1 day'))
      from app.notify_outbox o order by o.created_at desc, o.id desc limit lim;
  get diagnostics n = row_count;
  perform app.admin_log(me, 'admin_list_notify_outbox', jsonb_build_object('limit', lim), n);
end;
$$;
revoke execute on function public.admin_list_notify_outbox(integer) from public, anon;
grant execute on function public.admin_list_notify_outbox(integer) to authenticated;

-- 다시 보내기: 실패(또는 하루 넘게 대기) 건을 처음 상태로. 실제 발송은 다음 「지금 보내기」·주기 호출 때
create or replace function public.admin_retry_notify(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin();
begin
  update app.notify_outbox o set status = 'pending', attempts = 0, last_error = null, lease_until = null, retried_at = now()
   where o.id = p_id and o.status in ('failed', 'pending');
  if not found then
    raise exception 'NOT_FOUND: 다시 보낼 알림을 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  perform app.admin_log(me, 'admin_retry_notify', jsonb_build_object('id', p_id), 1);
end;
$$;
revoke execute on function public.admin_retry_notify(uuid) from public, anon;
grant execute on function public.admin_retry_notify(uuid) to authenticated;
