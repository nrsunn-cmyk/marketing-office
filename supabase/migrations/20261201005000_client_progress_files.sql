-- CLIENT-PROGRESS-01 P5: 신청 프로젝트 자료함 파일 올리기·받기(주인님 「5 진행」, Master msg_177eae517842)
-- 플랜: C:/nadaum/Plan/Claude-Backend-20261201/CLIENT-PROGRESS-PLAN-01.md
--
-- 원칙
--   1) 저장소: 비공개 버킷 client-progress(50MB, 정해진 형식만. SVG·HTML 처럼 브라우저에서 실행될 수 있는 형식은 받지 않는다).
--   2) 관리자 올리기 = 디자인 자산과 같은 2단계: ① 예약(admin_begin_project_item_upload) → 서버가 서명 올리기 링크 → 브라우저가 올림
--      ② 확정(admin_finish_project_item_upload): 저장소 객체의 크기·형식이 예약과 같을 때만 자료에 붙인다. 예약은 15분 뒤 만료.
--   3) 고객 받기: 접수번호+전화 뒤 4자리 확인(서버 서명, 실패 잠금은 조회와 같은 기록을 쓴다) 뒤, 그 신청의 「고객 공개」 자료 하나에만
--      2분짜리 받기 허가(app.progress_file_grants)를 남긴다. 저장소 읽기 정책이 그 허가를 보고, 서버가 짧은 서명 링크를 만든다.
--      비공개·숨긴 자료, 다른 신청의 자료에는 허가가 생기지 않는다. 서버에 서비스 키가 필요 없다.
--   4) 관리자 받기·지우기: 관리자만(저장소 정책). 자료를 지우거나 파일을 바꾸거나 상담을 지우면 옛 파일 경로를 「지울 파일」 표에 넣고,
--      서버가 저장소에서 지운 뒤 확인한다(개인정보 파기 때 파일이 남지 않게).
--   5) 새 표는 RLS 켜고 권한 0. 읽기·쓰기는 아래 정의자 RPC 로만.

-- ─────────────────────────────────────────────
-- 1) 버킷과 형식
-- ─────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('client-progress', 'client-progress', false, 52428800,
        array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf', 'application/zip', 'text/plain',
              'video/mp4', 'audio/mpeg', 'audio/wav', 'audio/mp4',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'application/vnd.openxmlformats-officedocument.presentationml.presentation',
              'application/x-hwp', 'application/haansofthwp', 'application/vnd.hancom.hwpx'])
on conflict (id) do nothing;

create or replace function app.client_progress_mime_ok(p_mime text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_mime = any (array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf', 'application/zip', 'text/plain',
                                      'video/mp4', 'audio/mpeg', 'audio/wav', 'audio/mp4',
                                      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                                      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                                      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
                                      'application/x-hwp', 'application/haansofthwp', 'application/vnd.hancom.hwpx']), false)
$$;
revoke execute on function app.client_progress_mime_ok(text) from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 2) 표
-- ─────────────────────────────────────────────
create table app.request_project_uploads (
  id              uuid primary key default gen_random_uuid(),
  item_id         uuid not null references app.request_project_items (id) on delete cascade,
  storage_key     text not null unique check (char_length(storage_key) <= 300),
  file_name       text not null check (char_length(file_name) between 1 and 200),
  mime_type       text not null check (char_length(mime_type) <= 100),
  file_size_bytes bigint not null check (file_size_bytes between 1 and 52428800),
  status          text not null default 'pending' check (status in ('pending', 'done', 'cancelled')),
  expires_at      timestamptz not null default now() + interval '15 minutes',
  created_by      uuid not null references auth.users (id) on delete cascade,
  created_at      timestamptz not null default now()
);
create index request_project_uploads_item_idx on app.request_project_uploads (item_id, created_at desc);

-- 저장소에서 지울 파일(서버가 지운 뒤 확인하면 줄을 지운다)
create table app.request_project_file_trash (
  storage_key text primary key check (char_length(storage_key) <= 300),
  reason      text not null check (char_length(reason) <= 40),
  created_at  timestamptz not null default now()
);

-- 고객 받기 허가(2분). 오래된 줄은 허가 함수가 지운다
create table app.progress_file_grants (
  id          bigint generated always as identity primary key,
  storage_key text not null check (char_length(storage_key) <= 300),
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now()
);
create index progress_file_grants_key_idx on app.progress_file_grants (storage_key, expires_at);

do $$
declare t text;
begin
  foreach t in array array['request_project_uploads', 'request_project_file_trash', 'progress_file_grants'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- 자료 줄이 지워지면(상담 파기로 함께 지워질 때 포함) 붙은 파일과 확정 안 된 예약 경로를 지울 파일로 넣는다(표마다 함수 하나)
create or replace function app.request_project_item_file_to_trash() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.file_key is not null then
    insert into app.request_project_file_trash (storage_key, reason) values (old.file_key, 'item_deleted') on conflict do nothing;
  end if;
  return old;
end $$;
revoke execute on function app.request_project_item_file_to_trash() from public, anon, authenticated;
create trigger request_project_items_file_trash before delete on app.request_project_items
  for each row execute function app.request_project_item_file_to_trash();

create or replace function app.request_project_upload_to_trash() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.status <> 'done' then
    insert into app.request_project_file_trash (storage_key, reason) values (old.storage_key, 'upload_unfinished') on conflict do nothing;
  end if;
  return old;
end $$;
revoke execute on function app.request_project_upload_to_trash() from public, anon, authenticated;
create trigger request_project_uploads_file_trash before delete on app.request_project_uploads
  for each row execute function app.request_project_upload_to_trash();

-- ─────────────────────────────────────────────
-- 3) 저장소 정책
-- ─────────────────────────────────────────────
create or replace function app.client_progress_admin_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_admin()
$$;
revoke execute on function app.client_progress_admin_ok() from public, anon;
grant execute on function app.client_progress_admin_ok() to authenticated;

create or replace function app.client_progress_upload_key_ok(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_admin() and exists (
    select 1 from app.request_project_uploads u
     where u.storage_key = p_name and u.status = 'pending' and u.expires_at > now() and u.created_by = auth.uid())
$$;
revoke execute on function app.client_progress_upload_key_ok(text) from public, anon;
grant execute on function app.client_progress_upload_key_ok(text) to authenticated;

create or replace function app.client_progress_download_ok(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.progress_file_grants g where g.storage_key = p_name and g.expires_at > now())
$$;
revoke execute on function app.client_progress_download_ok(text) from public;
grant execute on function app.client_progress_download_ok(text) to anon, authenticated;

create policy client_progress_objects_admin_select on storage.objects
  for select to authenticated
  using (bucket_id = 'client-progress' and app.client_progress_admin_ok());
create policy client_progress_objects_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'client-progress' and app.client_progress_upload_key_ok(name));
create policy client_progress_objects_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'client-progress' and app.client_progress_admin_ok());
create policy client_progress_objects_grant_select on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'client-progress' and app.client_progress_download_ok(name));

-- ─────────────────────────────────────────────
-- 4) 관리자 RPC
-- ─────────────────────────────────────────────
-- 올리기 예약. 경로 = 프로젝트 id/자료 id/예약 id + 확장자
create or replace function public.admin_begin_project_item_upload(p_item_id uuid, p_file_name text, p_mime text, p_size bigint)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me   uuid := app.assert_admin();
  it   app.request_project_items;
  nm   text := btrim(coalesce(p_file_name, ''));
  ext  text;
  uid  uuid := gen_random_uuid();
  k    text;
  u    app.request_project_uploads;
begin
  if nm = '' or char_length(nm) > 200 or nm ~ '[/\\[:cntrl:]]' then
    raise exception 'VALIDATION: file_name: 파일 이름을 확인해 주세요(200자 이하, / \ 없음)' using errcode = '22023';
  end if;
  if not app.client_progress_mime_ok(p_mime) then
    raise exception 'VALIDATION: mime: 올릴 수 없는 파일 형식입니다' using errcode = '22023';
  end if;
  if p_size is null or p_size < 1 or p_size > 52428800 then
    raise exception 'VALIDATION: size: 파일은 50MB 이하만 올릴 수 있습니다' using errcode = '22023';
  end if;
  select * into it from app.request_project_items i where i.id = p_item_id and i.hidden_at is null;
  if not found then
    raise exception 'NOT_FOUND: 자료를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if (select count(*) from app.request_project_uploads x where x.item_id = p_item_id and x.status = 'pending' and x.expires_at > now()) >= 5 then
    raise exception 'VALIDATION: 진행 중인 올리기가 너무 많습니다. 잠시 후 다시 시도해 주세요' using errcode = '22023';
  end if;
  ext := lower(substring(nm from '(\.[A-Za-z0-9]{1,8})$'));
  k := it.project_id::text || '/' || it.id::text || '/' || uid::text || coalesce(ext, '');
  insert into app.request_project_uploads (id, item_id, storage_key, file_name, mime_type, file_size_bytes, created_by)
  values (uid, it.id, k, nm, p_mime, p_size, me) returning * into u;
  perform app.admin_log(me, 'admin_begin_project_item_upload', jsonb_build_object('item_id', it.id, 'upload_id', uid, 'mime', p_mime, 'size', p_size), 1);
  return jsonb_build_object('upload_id', u.id, 'storage_key', u.storage_key, 'expires_at', u.expires_at);
end $$;
revoke execute on function public.admin_begin_project_item_upload(uuid, text, text, bigint) from public, anon;
grant execute on function public.admin_begin_project_item_upload(uuid, text, text, bigint) to authenticated;

-- 확정: 저장소 객체가 예약과 같은 크기·형식이면 자료에 붙인다. 링크는 지우고, 옛 파일은 지울 파일로
create or replace function public.admin_finish_project_item_upload(p_upload_id uuid, p_sha256 text, p_expected_revision integer)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me  uuid := app.assert_admin();
  u   app.request_project_uploads;
  it  app.request_project_items;
  md  jsonb;
  sha text := lower(nullif(btrim(coalesce(p_sha256, '')), ''));
begin
  if sha is not null and sha !~ '^[0-9a-f]{64}$' then
    raise exception 'VALIDATION: sha256: 파일 확인 값 형식이 틀립니다' using errcode = '22023';
  end if;
  select * into u from app.request_project_uploads x where x.id = p_upload_id and x.created_by = me for update;
  if not found then
    raise exception 'NOT_FOUND: 올리기 예약을 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if u.status <> 'pending' then
    raise exception 'VALIDATION: 이미 끝난 올리기입니다' using errcode = '22023';
  end if;
  if u.expires_at <= now() then
    raise exception 'VALIDATION: 올리기 유효 시간(15분)이 지났습니다. 다시 올려 주세요' using errcode = '22023';
  end if;
  select o.metadata into md from storage.objects o where o.bucket_id = 'client-progress' and o.name = u.storage_key;
  if not found then
    raise exception 'VALIDATION: 저장소에 올린 파일이 없습니다. 다시 올려 주세요' using errcode = '22023';
  end if;
  if (md ->> 'size') is distinct from u.file_size_bytes::text
     or btrim(split_part(md ->> 'mimetype', ';', 1)) is distinct from u.mime_type then
    raise exception 'VALIDATION: 올린 파일의 크기·형식이 예약과 다릅니다' using errcode = '22023';
  end if;
  select * into it from app.request_project_items i where i.id = u.item_id and i.hidden_at is null for update;
  if not found then
    raise exception 'NOT_FOUND: 자료를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if p_expected_revision is distinct from it.revision then
    raise exception 'CONFLICT: 다른 관리자가 먼저 고쳤습니다. 새로 고친 뒤 다시 시도해 주세요' using errcode = 'P0001';
  end if;
  if it.file_key is not null and it.file_key <> u.storage_key then
    insert into app.request_project_file_trash (storage_key, reason) values (it.file_key, 'replaced') on conflict do nothing;
  end if;
  update app.request_project_items i
     set file_key = u.storage_key, file_name = u.file_name, file_mime = u.mime_type, file_bytes = u.file_size_bytes, file_sha256 = sha,
         link_url = null, revision = i.revision + 1, updated_at = now()
   where i.id = it.id;
  update app.request_project_uploads x set status = 'done' where x.id = u.id;
  update app.request_projects p set updated_at = now() where p.id = it.project_id;
  perform app.admin_log(me, 'admin_finish_project_item_upload', jsonb_build_object('item_id', it.id, 'upload_id', u.id, 'replaced', it.file_key is not null), 1);
  return (select jsonb_build_object('id', i.id, 'revision', i.revision, 'file_name', i.file_name, 'file_bytes', i.file_bytes)
            from app.request_project_items i where i.id = it.id);
end $$;
revoke execute on function public.admin_finish_project_item_upload(uuid, text, integer) from public, anon;
grant execute on function public.admin_finish_project_item_upload(uuid, text, integer) to authenticated;

-- 자료에서 파일 떼기(파일은 지울 파일로)
create or replace function public.admin_remove_project_item_file(p_item_id uuid, p_expected_revision integer)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  it app.request_project_items;
begin
  select * into it from app.request_project_items i where i.id = p_item_id and i.hidden_at is null for update;
  if not found or it.file_key is null then
    raise exception 'NOT_FOUND: 붙은 파일이 없습니다' using errcode = 'P0002';
  end if;
  if p_expected_revision is distinct from it.revision then
    raise exception 'CONFLICT: 다른 관리자가 먼저 고쳤습니다. 새로 고친 뒤 다시 시도해 주세요' using errcode = 'P0001';
  end if;
  insert into app.request_project_file_trash (storage_key, reason) values (it.file_key, 'removed') on conflict do nothing;
  update app.request_project_items i
     set file_key = null, file_name = null, file_mime = null, file_bytes = null, file_sha256 = null, revision = i.revision + 1, updated_at = now()
   where i.id = it.id;
  perform app.admin_log(me, 'admin_remove_project_item_file', jsonb_build_object('item_id', it.id), 1);
  return jsonb_build_object('id', it.id, 'revision', it.revision + 1);
end $$;
revoke execute on function public.admin_remove_project_item_file(uuid, integer) from public, anon;
grant execute on function public.admin_remove_project_item_file(uuid, integer) to authenticated;

-- 관리자 받기용: 자료의 저장 경로·이름(서버가 관리자 권한으로 서명 링크를 만든다)
create or replace function public.admin_project_item_file(p_item_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  it app.request_project_items;
begin
  select * into it from app.request_project_items i where i.id = p_item_id;
  if not found or it.file_key is null then
    raise exception 'NOT_FOUND: 붙은 파일이 없습니다' using errcode = 'P0002';
  end if;
  perform app.admin_log(me, 'admin_project_item_file', jsonb_build_object('item_id', it.id), 1);
  return jsonb_build_object('storage_key', it.file_key, 'file_name', it.file_name);
end $$;
revoke execute on function public.admin_project_item_file(uuid) from public, anon;
grant execute on function public.admin_project_item_file(uuid) to authenticated;

-- 지울 파일 목록(서버가 저장소에서 지운 뒤 admin_confirm_progress_file_trash 로 확인)
create or replace function public.admin_list_progress_file_trash(p_limit integer default 100) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  r  jsonb;
begin
  select coalesce(jsonb_agg(t.storage_key order by t.created_at), '[]'::jsonb) into r
    from (select x.storage_key, x.created_at from app.request_project_file_trash x order by x.created_at limit least(500, greatest(1, coalesce(p_limit, 100)))) t;
  return r;
end $$;
revoke execute on function public.admin_list_progress_file_trash(integer) from public, anon;
grant execute on function public.admin_list_progress_file_trash(integer) to authenticated;

create or replace function public.admin_confirm_progress_file_trash(p_keys text[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  n  int;
begin
  -- 저장소에 아직 남은 것은 지우지 않는다(서버가 실제로 지운 것만 확인)
  delete from app.request_project_file_trash x
   where x.storage_key = any (coalesce(p_keys, '{}'))
     and not exists (select 1 from storage.objects o where o.bucket_id = 'client-progress' and o.name = x.storage_key);
  get diagnostics n = row_count;
  -- 저장소에서 사라진 예약 줄도 정리
  delete from app.request_project_uploads u where u.status <> 'done' and u.expires_at < now() - interval '1 day';
  perform app.admin_log(me, 'admin_confirm_progress_file_trash', jsonb_build_object('confirmed', n), n);
  return n;
end $$;
revoke execute on function public.admin_confirm_progress_file_trash(text[]) from public, anon;
grant execute on function public.admin_confirm_progress_file_trash(text[]) to authenticated;

-- ─────────────────────────────────────────────
-- 5) 고객 받기 허가(익명). 서명 = HMAC(상담 서명 키,
--    'public_progress_file|' || 서명시각 || '|' || 일회용번호 || '|' || client_hash || '|' || 접수번호 || '|' || 뒤4자리 || '|' || 자료 id)
--    접수번호·전화 불일치는 조회와 같은 실패 기록·잠금을 쓴다. 자료가 없거나 비공개면 NOT_FOUND(실패로 세지 않음: 본인 신청 안의 일)
-- ─────────────────────────────────────────────
create or replace function public.public_progress_file_grant(
  p_ref_code text, p_phone_last4 text, p_item_id uuid, p_client_hash text, p_signed_at bigint, p_nonce uuid, p_signature text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  secret text;
  now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  rc     text := upper(btrim(coalesce(p_ref_code, '')));
  l4     text := btrim(coalesce(p_phone_last4, ''));
  qid    uuid;
  it     app.request_project_items;
  n      int;
begin
  select s.value into secret from app.server_secrets s where s.name = 'public_inquiry_signing';
  if secret is null then
    raise exception 'NOT_CONFIGURED: 서명 키가 DB 에 없습니다' using errcode = 'P0001';
  end if;
  if p_client_hash is null or p_signed_at is null or p_nonce is null or p_signature is null or p_ref_code is null or p_phone_last4 is null or p_item_id is null
     or lower(p_signature) <> app.hmac_sha256(convert_to(secret, 'UTF8'),
          convert_to('public_progress_file|' || p_signed_at || '|' || p_nonce || '|' || p_client_hash || '|' || p_ref_code || '|' || p_phone_last4 || '|' || p_item_id, 'UTF8')) then
    raise exception 'BAD_SIGNATURE: 서버 서명이 맞지 않습니다' using errcode = '42501';
  end if;
  if abs(now_ms - p_signed_at) > 300000 then
    raise exception 'BAD_SIGNATURE: 서명 시각이 너무 오래되었습니다' using errcode = '42501';
  end if;
  if p_client_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'VALIDATION: 접속 구분 값이 올바르지 않습니다' using errcode = '22023';
  end if;
  if rc !~ '^ND-[0-9]{6}-[0-9A-F]{6}$' or l4 !~ '^[0-9]{4}$' then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;

  if app.progress_lookup_gate(rc, p_client_hash) <> 'OK' then
    return jsonb_build_object('ok', false, 'error', 'RATE_LIMITED');
  end if;

  select i.id into qid from public.public_inquiries i where i.ref_code = rc and right(i.phone_digits, 4) = l4;
  if qid is null then
    insert into app.progress_lookup_attempts (ref_code, client_hash, ok) values (rc, p_client_hash, false);
    return jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  end if;

  select i.* into it
    from app.request_project_items i join app.request_projects p on p.id = i.project_id
   where i.id = p_item_id and p.inquiry_id = qid and i.hidden_at is null and i.client_visible and i.file_key is not null;
  if it.id is null then
    return jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  end if;
  delete from app.progress_file_grants g where g.expires_at < now() - interval '1 hour';
  insert into app.progress_file_grants (storage_key, expires_at) values (it.file_key, now() + interval '2 minutes');
  return jsonb_build_object('ok', true, 'storage_key', it.file_key, 'file_name', it.file_name);
end $$;
revoke execute on function public.public_progress_file_grant(text, text, uuid, text, bigint, uuid, text) from public;
grant execute on function public.public_progress_file_grant(text, text, uuid, text, bigint, uuid, text) to anon, authenticated;
