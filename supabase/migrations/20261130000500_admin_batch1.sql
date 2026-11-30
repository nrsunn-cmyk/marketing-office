-- 배포 번호: 원래 20261129001000. 운영에 20261129002000(dev_docs)이 먼저 적용되어 배포 직전 20261130000500 으로 바꿈(RELEASE-ADMIN-INQUIRY-01, 내용 동일)
-- ADMIN-BATCH1-BACKEND-01: 관리자 1차 묶음(주인님 「진행해」 2026-11-29, 계획 Plan/Claude-Backend-20261128/ADMIN-ROADMAP-01.md)
-- 보고서: Plan/Claude-Backend-20261129/ADMIN-BATCH1-BACKEND-01.md
--
--   ADM-A4 상담 접수 켜기·끄기 + 대체 연락처
--   ADM-B1 가입 허용 명단 추가·삭제(지금은 SQL Editor 로만 했다)
--   ADM-C1 운영 상태판(읽기 전용)
--   ADM-F1 삭제 요청 처리(전화번호로 그 사람의 상담을 모두 찾아, 본 목록 그대로 한 번에 삭제)
--
-- 원칙
--   1) 기존 표·함수는 바꾸지 않는다. 접수 끄기는 submit_public_inquiry 를 다시 정의하지 않고,
--      public_inquiries 의 BEFORE INSERT 트리거로 막는다(접수 함수의 검증·제출 제한은 그대로).
--   2) 관리자 판별은 app.assert_admin(), 관리자 RPC 는 public 정의자 함수 + search_path ''. 익명·PUBLIC 실행 불가.
--   3) 열람·변경마다 admin_access_log 1행. 이름·전화번호·내용·이메일 원문은 남기지 않는다(이메일은 가린 값만).
--   4) 동시 수정은 revision(접수 설정)과 "화면이 본 목록"(일괄 삭제)으로 막는다.

-- ─────────────────────────────────────────────
-- 1) ADM-A4 상담 접수 설정(한 행)
-- ─────────────────────────────────────────────
create table app.public_inquiry_settings (
  id             smallint primary key default 1 check (id = 1),
  intake_enabled boolean not null default true,
  paused_message text check (paused_message is null or char_length(paused_message) between 1 and 200),
  fallback_phone text check (fallback_phone is null or (char_length(fallback_phone) between 1 and 30 and fallback_phone ~ '^[0-9+() -]+$')),
  fallback_email text check (fallback_email is null or (char_length(fallback_email) between 3 and 254 and fallback_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  revision       integer not null default 1 check (revision >= 1),
  updated_at     timestamptz not null default now(),
  updated_by     uuid references auth.users (id)
);
insert into app.public_inquiry_settings (id) values (1);
revoke all on app.public_inquiry_settings from public, anon, authenticated;

-- 접수가 꺼져 있으면 새 상담 저장을 막는다. 접수 함수의 전역 잠금 안(검증·제한 뒤 insert 순간)에서 돈다.
create or replace function app.public_inquiry_intake_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce((select s.intake_enabled from app.public_inquiry_settings s where s.id = 1), true) then
    raise exception 'INTAKE_CLOSED: 지금은 온라인 상담 접수를 받지 않습니다' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function app.public_inquiry_intake_guard() from public, anon, authenticated;
create trigger public_inquiries_intake_guard
  before insert on public.public_inquiries
  for each row execute function app.public_inquiry_intake_guard();

-- 공개 폼이 읽는 값(익명 가능). 대체 연락처는 공개하려고 넣는 값이다. 기록하지 않는다.
create or replace function public.public_inquiry_intake_status()
returns table (intake_enabled boolean, paused_message text, fallback_phone text, fallback_email text)
language sql stable security definer set search_path = '' as $$
  select s.intake_enabled, s.paused_message, s.fallback_phone, s.fallback_email
    from app.public_inquiry_settings s where s.id = 1
$$;
revoke execute on function public.public_inquiry_intake_status() from public;
grant execute on function public.public_inquiry_intake_status() to anon, authenticated;

create or replace function public.admin_get_inquiry_intake()
returns table (intake_enabled boolean, paused_message text, fallback_phone text, fallback_email text, revision integer, updated_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
begin
  return query select s.intake_enabled, s.paused_message, s.fallback_phone, s.fallback_email, s.revision, s.updated_at
    from app.public_inquiry_settings s where s.id = 1;
  perform app.admin_log(me, 'admin_get_inquiry_intake', '{}'::jsonb, 1);
end $$;
revoke execute on function public.admin_get_inquiry_intake() from public, anon;
grant execute on function public.admin_get_inquiry_intake() to authenticated;

-- 끌 때는 대체 연락처(전화나 이메일)가 하나 이상 있어야 한다(방문자가 연락할 길을 남긴다).
-- 화면이 본 revision 과 다르면 CONFLICT.
create or replace function public.admin_set_inquiry_intake(
  p_enabled           boolean,
  p_paused_message    text,
  p_fallback_phone    text,
  p_fallback_email    text,
  p_expected_revision integer
) returns table (revision integer, updated_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  me    uuid := app.assert_admin();
  msg   text := nullif(btrim(coalesce(p_paused_message, '')), '');
  ph    text := nullif(btrim(coalesce(p_fallback_phone, '')), '');
  em    text := lower(nullif(btrim(coalesce(p_fallback_email, '')), ''));
  cur   app.public_inquiry_settings;
  v_at  timestamptz := now();
begin
  if p_enabled is null then
    raise exception 'VALIDATION: enabled: 접수 켜기·끄기를 골라 주세요' using errcode = '22023';
  end if;
  if msg is not null and char_length(msg) > 200 then
    raise exception 'VALIDATION: paused_message: 안내 문구는 200자 이하로 입력해 주세요' using errcode = '22023';
  end if;
  if ph is not null and (char_length(ph) > 30 or ph !~ '^[0-9+() -]+$'
                         or char_length(regexp_replace(ph, '[^0-9]', '', 'g')) not between 8 and 15) then
    raise exception 'VALIDATION: fallback_phone: 대표 전화번호를 숫자로 입력해 주세요' using errcode = '22023';
  end if;
  if em is not null and (char_length(em) > 254 or em !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then
    raise exception 'VALIDATION: fallback_email: 이메일 주소 형식을 확인해 주세요' using errcode = '22023';
  end if;
  if not p_enabled and ph is null and em is null then
    raise exception 'VALIDATION: fallback: 접수를 끌 때는 대표 전화번호나 이메일을 하나 이상 입력해 주세요' using errcode = '22023';
  end if;

  select * into cur from app.public_inquiry_settings s where s.id = 1 for update;
  if p_expected_revision is distinct from cur.revision then
    raise exception 'CONFLICT: 다른 관리자가 먼저 설정을 바꿨습니다. 새로 고친 뒤 다시 시도해 주세요' using errcode = 'P0001';
  end if;
  update app.public_inquiry_settings s
     set intake_enabled = p_enabled, paused_message = msg, fallback_phone = ph, fallback_email = em,
         revision = s.revision + 1, updated_at = v_at, updated_by = me
   where s.id = 1;
  perform app.admin_log(me, 'admin_set_inquiry_intake', jsonb_build_object(
    'action', 'inquiry_intake_set', 'from_enabled', cur.intake_enabled, 'to_enabled', p_enabled,
    'has_message', msg is not null, 'has_phone', ph is not null, 'has_email', em is not null), 1);
  return query select s.revision, s.updated_at from app.public_inquiry_settings s where s.id = 1;
end $$;
revoke execute on function public.admin_set_inquiry_intake(boolean, text, text, text, integer) from public, anon;
grant execute on function public.admin_set_inquiry_intake(boolean, text, text, text, integer) to authenticated;

-- ─────────────────────────────────────────────
-- 2) ADM-B1 가입 허용 명단
-- ─────────────────────────────────────────────
-- 기록용 이메일 가리기는 기존 app.mask_email(20261123001000, 예: a***@example.com)을 그대로 쓴다.

create or replace function app.normalize_signup_email(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  e text := lower(btrim(coalesce(p, '')));
begin
  if e = '' or char_length(e) > 254 or e !~ '^[^@[:space:],;<>()]+@[^@[:space:],;<>()]+\.[^@[:space:],;<>()]+$' then
    raise exception 'VALIDATION: email: 이메일 주소 형식을 확인해 주세요' using errcode = '22023';
  end if;
  return e;
end $$;
revoke execute on function app.normalize_signup_email(text) from public, anon, authenticated;

-- 추가. 이미 있으면 added=false(오류 아님, 메모는 바꾸지 않는다). 이미 가입한 계정이면 signed_up=true.
create or replace function public.admin_add_signup_allowlist(p_email text, p_note text default null)
returns table (email text, added boolean, signed_up boolean)
language plpgsql security definer set search_path = '' as $$
declare
  me   uuid := app.assert_admin();
  e    text := app.normalize_signup_email(p_email);
  nt   text := nullif(btrim(coalesce(p_note, '')), '');
  ins  boolean;
  su   boolean;
begin
  if nt is not null and char_length(nt) > 200 then
    raise exception 'VALIDATION: note: 메모는 200자 이하로 입력해 주세요' using errcode = '22023';
  end if;
  insert into public.signup_allowlist (email, note) values (e, nt) on conflict do nothing;
  ins := found;
  su := exists (select 1 from auth.users u where lower(btrim(u.email)) = e);
  perform app.admin_log(me, 'admin_add_signup_allowlist',
    jsonb_build_object('action', 'signup_allowlist_add', 'email', app.mask_email(e), 'added', ins), case when ins then 1 else 0 end);
  return query select e, ins, su;
end $$;
revoke execute on function public.admin_add_signup_allowlist(text, text) from public, anon;
grant execute on function public.admin_add_signup_allowlist(text, text) to authenticated;

-- 삭제. 없으면 NOT_FOUND. 이미 가입한 계정은 그대로 남는다(허용 명단은 새 가입만 막는다) — signed_up 으로 알려 준다.
create or replace function public.admin_remove_signup_allowlist(p_email text)
returns table (email text, signed_up boolean)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  e  text := app.normalize_signup_email(p_email);
  su boolean;
begin
  delete from public.signup_allowlist a where a.email = e;
  if not found then
    raise exception 'NOT_FOUND: 허용 명단에 없는 이메일입니다' using errcode = 'P0002';
  end if;
  su := exists (select 1 from auth.users u where lower(btrim(u.email)) = e);
  perform app.admin_log(me, 'admin_remove_signup_allowlist',
    jsonb_build_object('action', 'signup_allowlist_remove', 'email', app.mask_email(e), 'signed_up', su), 1);
  return query select e, su;
end $$;
revoke execute on function public.admin_remove_signup_allowlist(text) from public, anon;
grant execute on function public.admin_remove_signup_allowlist(text) to authenticated;

-- ─────────────────────────────────────────────
-- 3) ADM-C1 운영 상태판(읽기 전용, 값 하나의 jsonb)
--    supabase_migrations·cron 스키마가 없는 곳(로컬 시험 등)에서는 그 칸이 null 이다.
--    서명 키 값은 내보내지 않는다. 있음(참·거짓)과, 서버 환경 변수와 같은지 대조할 지문(HMAC(키, 고정 글자) 앞 12자)만.
-- ─────────────────────────────────────────────
create or replace function public.admin_ops_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me     uuid := app.assert_admin();
  out    jsonb;
  mig    jsonb;
  cr     jsonb;
  secret text;
begin
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    execute 'select jsonb_build_object(''count'', count(*)::int, ''latest'', max(version)::text) from supabase_migrations.schema_migrations'
      into mig;
  end if;
  if to_regclass('cron.job') is not null then
    execute $q$
      select jsonb_build_object(
        'installed', true,
        'runner_active', coalesce((select j.active from cron.job j where j.jobname = 'p4-schedule-runner' limit 1), false),
        'last_run_at', (select max(d.start_time) from cron.job_run_details d join cron.job j on j.jobid = d.jobid where j.jobname = 'p4-schedule-runner'),
        'last_status', (select d.status from cron.job_run_details d join cron.job j on j.jobid = d.jobid
                         where j.jobname = 'p4-schedule-runner' order by d.start_time desc limit 1),
        'failed_24h', (select count(*)::int from cron.job_run_details d join cron.job j on j.jobid = d.jobid
                        where j.jobname = 'p4-schedule-runner' and d.status = 'failed' and d.start_time > now() - interval '1 day'))
    $q$ into cr;
  else
    cr := jsonb_build_object('installed', false);
  end if;
  select s.value into secret from app.server_secrets s where s.name = 'public_inquiry_signing';

  out := jsonb_build_object(
    'checked_at', now(),
    'migrations', mig,
    'schedule_runner', cr,
    'schedules', jsonb_build_object(
      'waiting', (select count(*)::int from public.execution_schedules x where x.status = 'scheduled' and x.archived_at is null),
      'overdue_10min', (select count(*)::int from public.execution_schedules x
                         where x.status = 'scheduled' and x.archived_at is null and x.scheduled_at < now() - interval '10 minutes'),
      'due', (select count(*)::int from public.execution_schedules x where x.status = 'due' and x.archived_at is null)),
    'inquiry_signing', jsonb_build_object(
      'db_key_present', secret is not null,
      'fingerprint', case when secret is null then null
                          else left(app.hmac_sha256(convert_to(secret, 'UTF8'), convert_to('ops_status_fingerprint', 'UTF8')), 12) end),
    'inquiry_intake', (select jsonb_build_object('enabled', s.intake_enabled,
                         'has_fallback', s.fallback_phone is not null or s.fallback_email is not null, 'updated_at', s.updated_at)
                         from app.public_inquiry_settings s where s.id = 1),
    'public_inquiries', jsonb_build_object(
      'new', (select count(*)::int from public.public_inquiries q where q.status = 'new'),
      'total', (select count(*)::int from public.public_inquiries q),
      'last_received_at', (select max(q.created_at) from public.public_inquiries q)),
    'accounts', jsonb_build_object(
      'users', (select count(*)::int from auth.users),
      'admins', (select count(*)::int from app.admins),
      'allowlist_pending', (select count(*)::int from public.signup_allowlist a
                             where not exists (select 1 from auth.users u where lower(btrim(u.email)) = a.email)))
  );
  perform app.admin_log(me, 'admin_ops_status', '{}'::jsonb, 1);
  return out;
end $$;
revoke execute on function public.admin_ops_status() from public, anon;
grant execute on function public.admin_ops_status() to authenticated;

-- ─────────────────────────────────────────────
-- 4) ADM-F1 삭제 요청 처리(전화번호 기준)
--    1단계 찾기 → 화면이 목록·개수를 보여 줌 → 2단계 그 목록(id 배열) 그대로일 때만 한 번에 삭제.
--    그 사이 같은 번호로 새 상담이 들어오거나 다른 관리자가 지우면 CONFLICT(아무것도 지우지 않는다).
--    기록: 찾기는 개수만, 삭제는 참조 번호·개수·사유만(전화번호는 남기지 않는다).
-- ─────────────────────────────────────────────
create or replace function app.inquiry_phone_digits(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  d text := regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g');
begin
  if char_length(coalesce(p, '')) > 40 or char_length(d) not between 8 and 15 then
    raise exception 'VALIDATION: phone: 전화번호를 숫자 8~15자리로 입력해 주세요' using errcode = '22023';
  end if;
  return d;
end $$;
revoke execute on function app.inquiry_phone_digits(text) from public, anon, authenticated;

create or replace function public.admin_find_public_inquiries_by_phone(p_phone text)
returns table (id uuid, ref_code text, created_at timestamptz, status text, company_name text)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  d  text := app.inquiry_phone_digits(p_phone);
  n  int;
begin
  return query
    select q.id, q.ref_code, q.created_at, q.status, q.company_name
      from public.public_inquiries q where q.phone_digits = d
     order by q.created_at desc, q.id desc
     limit 500;
  get diagnostics n = row_count;
  perform app.admin_log(me, 'admin_find_public_inquiries_by_phone', jsonb_build_object('action', 'public_inquiry_find_by_phone'), n);
end $$;
revoke execute on function public.admin_find_public_inquiries_by_phone(text) from public, anon;
grant execute on function public.admin_find_public_inquiries_by_phone(text) to authenticated;

create or replace function public.admin_delete_public_inquiries_by_phone(p_phone text, p_expected_ids uuid[], p_reason text default null)
returns table (id uuid, ref_code text)
language plpgsql security definer set search_path = '' as $$
declare
  me       uuid := app.assert_admin();
  d        text := app.inquiry_phone_digits(p_phone);
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  want     uuid[];
  have     uuid[];
  refs     text[];
begin
  if v_reason is not null and char_length(v_reason) > 200 then
    raise exception 'VALIDATION: reason: 삭제 사유는 200자 이하로 입력해 주세요' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct x order by x), array[]::uuid[]) into want from unnest(p_expected_ids) as t(x) where x is not null;
  if cardinality(want) = 0 then
    raise exception 'VALIDATION: ids: 삭제할 상담을 먼저 찾아 주세요' using errcode = '22023';
  end if;
  if cardinality(want) > 500 then
    raise exception 'VALIDATION: ids: 한 번에 500건까지만 삭제할 수 있습니다' using errcode = '22023';
  end if;
  -- 같은 번호의 상담을 잠그고, 지금 목록이 화면이 본 목록과 똑같은지 본다
  perform 1 from public.public_inquiries q where q.phone_digits = d for update;
  select coalesce(array_agg(q.id order by q.id), array[]::uuid[]) into have from public.public_inquiries q where q.phone_digits = d;
  if have <> want then
    raise exception 'CONFLICT: 그사이 상담 목록이 바뀌었습니다. 다시 찾은 뒤 삭제해 주세요' using errcode = 'P0001';
  end if;
  with gone as (
    delete from public.public_inquiries q where q.id = any (want) and q.phone_digits = d returning q.id, q.ref_code
  )
  select array_agg(g.id order by g.ref_code), array_agg(g.ref_code order by g.ref_code) into have, refs from gone g;
  perform app.admin_log(me, 'admin_delete_public_inquiries_by_phone', jsonb_build_object(
    'action', 'public_inquiry_delete_by_phone', 'ref_codes', to_jsonb(refs), 'count', cardinality(refs), 'reason', v_reason),
    cardinality(refs));
  return query select z.i, z.r from unnest(have, refs) as z(i, r);
end $$;
revoke execute on function public.admin_delete_public_inquiries_by_phone(text, uuid[], text) from public, anon;
grant execute on function public.admin_delete_public_inquiries_by_phone(text, uuid[], text) to authenticated;
