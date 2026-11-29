-- ADM-A1 (ADMIN-ROADMAP-01 관리자 2차 ①): 공개 상담 메모·다음 연락일
-- 보고서: Plan/Claude-Backend-20261130/ADM-A1-INQUIRY-NOTES.md
--
-- 원칙
--   1) 기존 표·함수(20261123010000 이후)는 바꾸지 않는다. 표 2개와 관리자 RPC 5개만 더한다.
--   2) 표는 app 스키마(앱이 직접 못 읽음) + 권한 0. 읽고 쓰기는 관리자 정의자 RPC 로만(app.assert_admin, 아니면 FORBIDDEN).
--   3) 메모는 고칠 수 없다(트리거). 지우기는 관리자 RPC(admin_delete_public_inquiry_note)로만 하고 기록을 남긴다
--      (주인님 결정 2026-11-30 "지우기도 할 수 있게"). 그 밖의 직접 delete·truncate 는 트리거로 막는다.
--      상담을 지우면(건별·전화번호 일괄 삭제 = 개인정보 파기) 그 메모도 외래 키 cascade 로 함께 지워진다.
--   4) 다음 연락일은 상담마다 한 값. 화면이 본 값(p_expected)과 지금 값이 다르면 CONFLICT(다른 관리자가 먼저 바꿈).
--   5) 열람 기록(admin_access_log)에는 상담 id·글자 수·날짜만 남긴다. 메모 본문·이름·연락처는 남기지 않는다.
--   6) "오늘"은 한국 날짜(Asia/Seoul)다.

-- ─────────────────────────────────────────────
-- 1) 표
-- ─────────────────────────────────────────────
create table app.public_inquiry_notes (
  id          uuid primary key default gen_random_uuid(),
  inquiry_id  uuid not null references public.public_inquiries (id) on delete cascade,
  body        text not null check (char_length(body) between 1 and 1000),
  created_by  uuid not null references auth.users (id),
  created_at  timestamptz not null default now()
);
create index public_inquiry_notes_inquiry_idx on app.public_inquiry_notes (inquiry_id, created_at desc, id desc);
alter table app.public_inquiry_notes enable row level security;
revoke all on app.public_inquiry_notes from public, anon, authenticated;

create table app.public_inquiry_followups (
  inquiry_id      uuid primary key references public.public_inquiries (id) on delete cascade,
  next_contact_on date not null,
  updated_by      uuid not null references auth.users (id),
  updated_at      timestamptz not null default now()
);
create index public_inquiry_followups_due_idx on app.public_inquiry_followups (next_contact_on, inquiry_id);
alter table app.public_inquiry_followups enable row level security;
revoke all on app.public_inquiry_followups from public, anon, authenticated;

-- 메모는 고칠 수 없다. 직접 지우기도 막는다(트리거 깊이 1 = 직접 delete).
-- 통과하는 경우 두 가지:
--   · 상담 삭제의 cascade: 외래 키 트리거 안에서 돌아 깊이가 2 이상
--   · 관리자 메모 삭제 RPC: 그 트랜잭션 안에서만 app.inquiry_note_delete = 'on' 을 켜고 지운 뒤 바로 끈다
create or replace function app.public_inquiry_note_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'IMMUTABLE_ROW: 상담 메모는 고칠 수 없습니다. 새 메모를 더해 주세요' using errcode = 'P0001';
  end if;
  if pg_trigger_depth() < 2 and coalesce(current_setting('app.inquiry_note_delete', true), '') <> 'on' then
    raise exception 'IMMUTABLE_ROW: 상담 메모는 관리자 화면에서만 지울 수 있습니다' using errcode = 'P0001';
  end if;
  return old;
end;
$$;
revoke execute on function app.public_inquiry_note_immutable() from public, anon, authenticated;
create trigger public_inquiry_notes_immutable
  before update or delete on app.public_inquiry_notes
  for each row execute function app.public_inquiry_note_immutable();
create trigger public_inquiry_notes_no_truncate
  before truncate on app.public_inquiry_notes
  for each statement execute function app.public_inquiry_note_immutable();

-- 한국 날짜 오늘
create or replace function app.kst_today() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Seoul')::date
$$;
revoke execute on function app.kst_today() from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 2) 관리자 RPC
-- ─────────────────────────────────────────────

-- 상담 1건의 메모(최신 순, 최대 200개)와 다음 연락일
create or replace function public.admin_public_inquiry_followup(p_inquiry_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me    uuid := app.assert_admin();
  nxt   date;
  notes jsonb;
  n     int;
begin
  if p_inquiry_id is null or not exists (select 1 from public.public_inquiries q where q.id = p_inquiry_id) then
    raise exception 'NOT_FOUND: 상담 접수를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  select f.next_contact_on into nxt from app.public_inquiry_followups f where f.inquiry_id = p_inquiry_id;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'body', x.body, 'createdAt', x.created_at, 'authorEmail', x.email) order by x.created_at desc, x.id desc), '[]'::jsonb),
         count(*)::int
    into notes, n
    from (select m.id, m.body, m.created_at, u.email::text as email
            from app.public_inquiry_notes m
            left join auth.users u on u.id = m.created_by
           where m.inquiry_id = p_inquiry_id
           order by m.created_at desc, m.id desc
           limit 200) x;
  perform app.admin_log(me, 'admin_public_inquiry_followup', jsonb_build_object('id', p_inquiry_id), n);
  return jsonb_build_object('nextContactOn', nxt, 'notes', notes);
end;
$$;
revoke execute on function public.admin_public_inquiry_followup(uuid) from public, anon;
grant execute on function public.admin_public_inquiry_followup(uuid) to authenticated;

-- 메모 더하기(줄바꿈 CRLF·CR → LF, 앞뒤 공백 뗌, 1~1000자). 브라우저 폼은 줄바꿈을 CRLF 로 보낸다(QA-ADM-A1-NOTES-01 D1)
create or replace function public.admin_add_public_inquiry_note(p_inquiry_id uuid, p_body text)
returns table (id uuid, created_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  me   uuid := app.assert_admin();
  v    text := btrim(replace(replace(coalesce(p_body, ''), E'\r\n', E'\n'), E'\r', E'\n'));
  nid  uuid := gen_random_uuid();
  v_at timestamptz := now();
begin
  if v = '' then
    raise exception 'VALIDATION: 메모 내용을 입력해 주세요' using errcode = '22023';
  end if;
  if char_length(v) > 1000 then
    raise exception 'VALIDATION: 메모는 1000자 이하로 입력해 주세요' using errcode = '22023';
  end if;
  -- 메모를 더하는 동안 상담이 지워지지 않게 잠근다
  perform 1 from public.public_inquiries q where q.id = p_inquiry_id for share;
  if not found then
    raise exception 'NOT_FOUND: 상담 접수를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  insert into app.public_inquiry_notes (id, inquiry_id, body, created_by, created_at) values (nid, p_inquiry_id, v, me, v_at);
  perform app.admin_log(me, 'admin_add_public_inquiry_note', jsonb_build_object('id', p_inquiry_id, 'length', char_length(v)), 1);
  return query select nid, v_at;
end;
$$;
revoke execute on function public.admin_add_public_inquiry_note(uuid, text) from public, anon;
grant execute on function public.admin_add_public_inquiry_note(uuid, text) to authenticated;

-- 다음 연락일 정하기·지우기(p_date null = 지움). 오늘(한국)부터 2년 안만.
-- p_expected = 화면이 본 값(없었으면 null). 지금 값과 다르면 CONFLICT.
create or replace function public.admin_set_public_inquiry_next_contact(p_inquiry_id uuid, p_date date, p_expected date)
returns table (next_contact_on date)
language plpgsql security definer set search_path = '' as $$
declare
  me    uuid := app.assert_admin();
  cur   date;
  today date := app.kst_today();
begin
  if p_date is not null and (p_date < today or p_date > today + 730) then
    raise exception 'VALIDATION: 다음 연락일은 오늘부터 2년 안의 날짜로 골라 주세요' using errcode = '22023';
  end if;
  perform 1 from public.public_inquiries q where q.id = p_inquiry_id for update;
  if not found then
    raise exception 'NOT_FOUND: 상담 접수를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  select f.next_contact_on into cur from app.public_inquiry_followups f where f.inquiry_id = p_inquiry_id;
  if p_expected is distinct from cur then
    raise exception 'CONFLICT: 다른 관리자가 먼저 다음 연락일을 바꿨습니다. 새로 고친 뒤 다시 시도해 주세요' using errcode = 'P0001';
  end if;
  if p_date is null then
    delete from app.public_inquiry_followups f where f.inquiry_id = p_inquiry_id;
  elsif cur is distinct from p_date then
    insert into app.public_inquiry_followups as f (inquiry_id, next_contact_on, updated_by, updated_at)
    values (p_inquiry_id, p_date, me, now())
    on conflict (inquiry_id) do update set next_contact_on = excluded.next_contact_on, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  end if;
  perform app.admin_log(me, 'admin_set_public_inquiry_next_contact', jsonb_build_object('id', p_inquiry_id, 'from', cur, 'to', p_date), 1);
  return query select p_date;
end;
$$;
revoke execute on function public.admin_set_public_inquiry_next_contact(uuid, date, date) from public, anon;
grant execute on function public.admin_set_public_inquiry_next_contact(uuid, date, date) to authenticated;

-- 메모 1개 지우기(되돌릴 수 없음). 이미 없으면 NOT_FOUND. 기록에는 메모·상담 id 와 글자 수만(본문 없음)
create or replace function public.admin_delete_public_inquiry_note(p_note_id uuid)
returns table (id uuid, inquiry_id uuid)
language plpgsql security definer set search_path = '' as $$
declare
  me  uuid := app.assert_admin();
  inq uuid;
  len int;
begin
  if p_note_id is null then
    raise exception 'NOT_FOUND: 메모를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  perform set_config('app.inquiry_note_delete', 'on', true);
  delete from app.public_inquiry_notes m where m.id = p_note_id
    returning m.inquiry_id, char_length(m.body) into inq, len;
  perform set_config('app.inquiry_note_delete', 'off', true);
  if inq is null then
    raise exception 'NOT_FOUND: 메모를 찾을 수 없습니다. 이미 지워졌을 수 있습니다' using errcode = 'P0002';
  end if;
  perform app.admin_log(me, 'admin_delete_public_inquiry_note', jsonb_build_object('id', inq, 'note_id', p_note_id, 'length', len), 1);
  return query select p_note_id, inq;
end;
$$;
revoke execute on function public.admin_delete_public_inquiry_note(uuid) from public, anon;
grant execute on function public.admin_delete_public_inquiry_note(uuid) to authenticated;

-- 오늘(한국)까지 연락할 상담: 다음 연락일이 오늘 이전·오늘이고 종료가 아닌 건. 연락일 이른 순, 최대 200건.
-- 열은 admin_list_public_inquiries 와 같고 next_contact_on·note_count 를 더한다.
create or replace function public.admin_list_public_inquiries_due(p_limit integer default 100)
returns table (
  id uuid, ref_code text, created_at timestamptz, status text,
  company_name text, contact_name text, phone text, services text[], other_service text, message text,
  reference_url text, desired_timeline text, budget_range text,
  privacy_consent_at timestamptz, consent_version text, status_changed_at timestamptz, updated_at timestamptz,
  next_contact_on date, note_count integer
)
language plpgsql security definer set search_path = '' as $$
declare
  me    uuid := app.assert_admin();
  lim   int := least(200, greatest(1, coalesce(p_limit, 100)));
  today date := app.kst_today();
  n     int;
begin
  return query
    select q.id, q.ref_code, q.created_at, q.status,
           q.company_name, q.contact_name, q.phone, q.services, q.other_service, q.message,
           q.reference_url, q.desired_timeline, q.budget_range,
           q.privacy_consent_at, q.consent_version, q.status_changed_at, q.updated_at,
           f.next_contact_on,
           (select count(*)::int from app.public_inquiry_notes m where m.inquiry_id = q.id)
      from app.public_inquiry_followups f
      join public.public_inquiries q on q.id = f.inquiry_id
     where f.next_contact_on <= today and q.status <> 'closed'
     order by f.next_contact_on, q.created_at, q.id
     limit lim;
  get diagnostics n = row_count;
  perform app.admin_log(me, 'admin_list_public_inquiries_due', jsonb_build_object('limit', lim, 'today', today), n);
end;
$$;
revoke execute on function public.admin_list_public_inquiries_due(integer) from public, anon;
grant execute on function public.admin_list_public_inquiries_due(integer) to authenticated;
