-- ASSET-LIB-02 자료실 개편(2026-12-09 주인님 결정, Plan/Claude-Backend-20261209/ASSET-LIB-02-PLAN.md).
-- 바꾸는 것:
--   1) 올릴 수 있는 형식: PDF·PNG·JPEG·TXT → 이미지·음악·영상·문서·ZIP 18가지(앱 src/domain/assets/file-check.ts 와 같은 목록)
--      SVG·HTML 처럼 스크립트가 돌 수 있는 형식은 넣지 않는다. 앱 서버가 내용 시그니처로 다시 검사한다.
--   2) 한 파일 10MB → 50MB(Supabase 무료 요금제 최대, DEC-22). 업무실 자료 파일 전체 500MB 상한(QUOTA_EXCEEDED).
--   3) source_assets.category: 분류(image·audio·video·document·file)를 DB 가 자동 계산한다. 글(메모)은 문서, 링크는 파일.
--   4) 휴지통: deleted_at(넣은 시각), purged_at(영구 삭제 시각). 두 칸은 아래 RPC 로만 바뀐다(트리거).
--      영구 삭제해도 기록 줄은 지우지 않는다: 전략(artifact_version_refs)·콘텐츠 기획(content_claim_sources) 근거 기록이
--      자료 번호를 꼭 가져야 하기 때문이다. 파일은 저장소에서 지우고(앱 서버가 먼저), 메모 내용은 비운다.
--   5) RPC: rename_source_asset · trash_source_asset · restore_source_asset · purge_source_asset (정의자, 내 업무실만)
--   6) 저장소 source-assets delete 정책: 휴지통에 있고 아직 영구 삭제 전인 내 업무실 파일만(관리자 키는 쓰지 않는다, C05)
-- 바뀌지 않는 것: 기존 행·파일·경로 모양·select 정책·서명 키·예약 20건 제한. 기존 파일은 모두 그대로 올라와 있다.
-- 되돌림: Plan/Claude-Backend-20261209/ASSET-LIB-02/rollback_20261209001000.sql

-- ─────────────────────────────────────────────
-- 1) 형식 → 저장 확장자
-- ─────────────────────────────────────────────
create or replace function app.source_mime_ext(p_mime text) returns text
language sql immutable set search_path = '' as $$
  select case p_mime
    when 'image/png' then 'png'
    when 'image/jpeg' then 'jpg'
    when 'image/gif' then 'gif'
    when 'image/webp' then 'webp'
    when 'audio/mpeg' then 'mp3'
    when 'audio/wav' then 'wav'
    when 'audio/mp4' then 'm4a'
    when 'video/mp4' then 'mp4'
    when 'video/quicktime' then 'mov'
    when 'video/webm' then 'webm'
    when 'application/pdf' then 'pdf'
    when 'text/plain' then 'txt'
    when 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' then 'docx'
    when 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' then 'xlsx'
    when 'application/vnd.openxmlformats-officedocument.presentationml.presentation' then 'pptx'
    when 'application/x-hwp' then 'hwp'
    when 'application/vnd.hancom.hwpx' then 'hwpx'
    when 'application/zip' then 'zip'
  end
$$;

update storage.buckets
   set file_size_limit = 52428800,
       allowed_mime_types = array[
         'image/png', 'image/jpeg', 'image/gif', 'image/webp',
         'audio/mpeg', 'audio/wav', 'audio/mp4',
         'video/mp4', 'video/quicktime', 'video/webm',
         'application/pdf', 'text/plain',
         'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
         'application/vnd.openxmlformats-officedocument.presentationml.presentation',
         'application/x-hwp', 'application/vnd.hancom.hwpx', 'application/zip']
 where id = 'source-assets';

alter table public.source_asset_uploads drop constraint source_asset_uploads_bytes_check;
alter table public.source_asset_uploads add constraint source_asset_uploads_bytes_check check (bytes between 1 and 52428800);

-- ─────────────────────────────────────────────
-- 2) 분류·휴지통 칸
-- ─────────────────────────────────────────────
alter table public.source_assets
  add column category text generated always as (
    case
      when kind = 'text' then 'document'
      when kind = 'url' then 'file'
      when mime like 'image/%' then 'image'
      when mime like 'audio/%' then 'audio'
      when mime like 'video/%' then 'video'
      when mime in ('application/pdf', 'text/plain',
                    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
                    'application/x-hwp', 'application/vnd.hancom.hwpx') then 'document'
      else 'file'
    end) stored,
  add column deleted_at timestamptz,
  add column purged_at timestamptz,
  add constraint source_assets_purge_after_trash check (purged_at is null or deleted_at is not null);

create index source_assets_trash_idx on public.source_assets (workspace_id, deleted_at) where deleted_at is not null;

-- 휴지통·영구 삭제 칸은 아래 RPC 로만 바꾼다. 로그인 사용자는 이 표를 직접 insert·update 할 수 있으므로(업로드 상태 갱신용) 트리거로 막는다.
-- 영구 삭제한 줄은 어떤 경로로도 다시 바꾸지 않는다.
create or replace function app.source_assets_lifecycle_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  via_rpc boolean := coalesce(current_setting('app.source_lifecycle', true), '') = 'on';
begin
  if tg_op = 'INSERT' then
    if (new.deleted_at is not null or new.purged_at is not null) and not via_rpc then
      raise exception 'FORBIDDEN: 휴지통은 정해진 기능으로만 쓸 수 있습니다' using errcode = '42501';
    end if;
    return new;
  end if;
  if old.purged_at is not null and not via_rpc then
    raise exception 'INVALID_TRANSITION: 영구 삭제한 자료는 바꿀 수 없습니다' using errcode = 'P0001';
  end if;
  if (new.deleted_at is distinct from old.deleted_at or new.purged_at is distinct from old.purged_at) and not via_rpc then
    raise exception 'FORBIDDEN: 휴지통은 정해진 기능으로만 쓸 수 있습니다' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function app.source_assets_lifecycle_guard() from public, anon, authenticated;

create trigger source_assets_lifecycle before insert or update on public.source_assets
  for each row execute function app.source_assets_lifecycle_guard();

-- ─────────────────────────────────────────────
-- 3) 예약: 50MB, 업무실 500MB
-- ─────────────────────────────────────────────
create or replace function public.reserve_source_upload(
  p_client_id  uuid,
  p_project_id uuid,
  p_file_name  text,
  p_size       bigint,
  p_mime       text,
  p_signed_at  bigint,
  p_signature  text
) returns table (upload_id uuid, object_key text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  ws  uuid;
  cid uuid := p_client_id;
  pc  uuid;
  u   uuid := gen_random_uuid();
  k   text;
  ex  timestamptz := now() + interval '1 hour';
begin
  if uid is null then
    raise exception 'NOT_AUTHENTICATED: 로그인 정보가 없습니다' using errcode = '42501';
  end if;
  perform app.assert_source_signature('source_reserve',
    concat_ws('|', coalesce(p_client_id::text, ''), coalesce(p_project_id::text, ''), p_size::text, p_mime, p_file_name), p_signed_at, p_signature);
  select w.id into ws from public.workspaces w where w.owner_user_id = uid;
  if ws is null then
    raise exception 'NOT_FOUND: 업무실을 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if p_project_id is not null then
    select p.client_id into pc from public.projects p where p.id = p_project_id and p.workspace_id = ws;
    if not found then
      raise exception 'NOT_FOUND: 프로젝트를 찾을 수 없습니다' using errcode = 'P0002';
    end if;
    if p_client_id is not null and p_client_id is distinct from pc then
      raise exception 'VALIDATION: 다른 고객의 프로젝트에는 자료를 붙일 수 없습니다' using errcode = '22023';
    end if;
    cid := pc;
  elsif p_client_id is not null then
    if not exists (select 1 from public.clients c where c.id = p_client_id and c.workspace_id = ws) then
      raise exception 'NOT_FOUND: 고객을 찾을 수 없습니다' using errcode = 'P0002';
    end if;
  else
    raise exception 'VALIDATION: 자료를 붙일 고객이나 프로젝트를 정해 주세요' using errcode = '22023';
  end if;
  if app.source_mime_ext(p_mime) is null then
    raise exception 'UNSUPPORTED_TYPE: 올릴 수 없는 형식입니다' using errcode = '22023';
  end if;
  if p_size is null or p_size < 1 then
    raise exception 'EMPTY: 빈 파일은 올릴 수 없습니다' using errcode = '22023';
  end if;
  if p_size > 52428800 then
    raise exception 'TOO_LARGE: 파일은 50MB까지 올릴 수 있습니다' using errcode = '22023';
  end if;
  if not app.source_file_name_ok(p_file_name, p_mime) then
    raise exception 'TYPE_MISMATCH: 파일 이름(확장자)이 형식과 맞지 않습니다' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(32001, hashtext(ws::text)); -- 이름공간 32001(자료 업로드 예약) + 업무실
  if (select count(*) from public.source_asset_uploads x where x.workspace_id = ws and x.status = 'pending' and x.expires_at > now()) >= 20 then
    raise exception 'LIMIT_REACHED: 진행 중인 업로드가 너무 많습니다. 잠시 후 다시 시도해 주세요' using errcode = 'P0001';
  end if;
  -- 저장소에 남아 있는 파일(휴지통 포함, 영구 삭제 전) + 진행 중 예약 + 이번 파일
  if (select coalesce(sum(s.bytes), 0) from public.source_assets s where s.workspace_id = ws and s.kind = 'file' and s.purged_at is null)
     + (select coalesce(sum(x.bytes), 0) from public.source_asset_uploads x where x.workspace_id = ws and x.status = 'pending' and x.expires_at > now())
     + p_size > 524288000 then
    raise exception 'QUOTA_EXCEEDED: 자료실 용량(500MB)이 가득 찼습니다' using errcode = 'P0001';
  end if;
  k := ws::text || '/' || u::text || '/original.' || app.source_mime_ext(p_mime);
  insert into public.source_asset_uploads (id, workspace_id, client_id, project_id, object_key, file_name, mime, bytes, expires_at, created_by)
  values (u, ws, cid, p_project_id, k, p_file_name, p_mime, p_size, ex, uid);
  return query select u, k, ex;
end $$;

-- ─────────────────────────────────────────────
-- 4) 이름 바꾸기·휴지통·되살리기·영구 삭제
-- ─────────────────────────────────────────────
-- 내 업무실 자료 한 줄을 잠가 읽는다
create or replace function app.lock_my_source_asset(p_id uuid) returns public.source_assets
language plpgsql security definer set search_path = '' as $$
declare
  a public.source_assets%rowtype;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED: 로그인 정보가 없습니다' using errcode = '42501';
  end if;
  select s.* into a
    from public.source_assets s join public.workspaces w on w.id = s.workspace_id
   where s.id = p_id and w.owner_user_id = auth.uid()
     for update of s;
  if not found then
    raise exception 'NOT_FOUND: 자료를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  return a;
end $$;
revoke execute on function app.lock_my_source_asset(uuid) from public, anon, authenticated;

-- 이름 바꾸기. 파일은 형식과 맞는 확장자를 지킨다(빠지면 원래 확장자를 붙인다, 내려받은 파일이 열리도록).
-- 링크·메모는 빈 이름이면 원래 표시(주소·메모 앞부분)로 돌아간다. 돌려주는 값 = 새 표시 이름
create or replace function public.rename_source_asset(p_id uuid, p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  a public.source_assets%rowtype := app.lock_my_source_asset(p_id);
  n text := btrim(coalesce(p_name, ''));
  out_name text;
begin
  if a.deleted_at is not null then
    raise exception 'INVALID_TRANSITION: 휴지통에 있는 자료는 이름을 바꿀 수 없습니다' using errcode = 'P0001';
  end if;
  if n ~ '[\\/]' or n ~ '[[:cntrl:]]' then
    raise exception 'VALIDATION: 이름에는 / \ 와 줄바꿈을 쓸 수 없습니다' using errcode = '22023';
  end if;
  if a.kind = 'file' then
    if n = '' then
      raise exception 'VALIDATION: 파일 이름을 적어 주세요' using errcode = '22023';
    end if;
    if app.source_mime_ext(a.mime) is not null and not app.source_file_name_ok(n, a.mime) then
      n := n || '.' || app.source_mime_ext(a.mime);
    end if;
  end if;
  if char_length(n) > 200 then
    raise exception 'VALIDATION: 이름은 200자까지 쓸 수 있습니다' using errcode = '22023';
  end if;
  update public.source_assets set file_name = nullif(n, ''), updated_at = now() where id = a.id
  returning display_name into out_name;
  return out_name;
end $$;

create or replace function public.trash_source_asset(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.source_assets%rowtype := app.lock_my_source_asset(p_id);
begin
  if a.deleted_at is not null then
    raise exception 'INVALID_TRANSITION: 이미 휴지통에 있습니다' using errcode = 'P0001';
  end if;
  perform set_config('app.source_lifecycle', 'on', true);
  update public.source_assets set deleted_at = now(), updated_at = now() where id = a.id;
  perform set_config('app.source_lifecycle', '', true);
end $$;

create or replace function public.restore_source_asset(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.source_assets%rowtype := app.lock_my_source_asset(p_id);
begin
  if a.deleted_at is null or a.purged_at is not null then
    raise exception 'INVALID_TRANSITION: 되살릴 수 있는 자료가 아닙니다' using errcode = 'P0001';
  end if;
  perform set_config('app.source_lifecycle', 'on', true);
  update public.source_assets set deleted_at = null, updated_at = now() where id = a.id;
  perform set_config('app.source_lifecycle', '', true);
end $$;

-- 영구 삭제. 휴지통에 있는 것만. 파일은 앱 서버가 저장소에서 먼저 지워야 한다(남아 있으면 거절해 고아 파일이 생기지 않게).
-- 기록 줄은 남기고 메모 내용만 비운다(근거 기록이 자료 번호를 가리킨다)
create or replace function public.purge_source_asset(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.source_assets%rowtype := app.lock_my_source_asset(p_id);
begin
  if a.deleted_at is null or a.purged_at is not null then
    raise exception 'INVALID_TRANSITION: 휴지통에 있는 자료만 영구 삭제할 수 있습니다' using errcode = 'P0001';
  end if;
  if a.kind = 'file' and exists (select 1 from storage.objects o where o.bucket_id = 'source-assets' and o.name = a.object_key) then
    raise exception 'STORAGE_REMAINS: 저장소 파일을 먼저 지워야 합니다' using errcode = 'P0001';
  end if;
  perform set_config('app.source_lifecycle', 'on', true);
  update public.source_assets
     set purged_at = now(), updated_at = now(),
         text_content = case when kind = 'text' then '' else text_content end
   where id = a.id;
  perform set_config('app.source_lifecycle', '', true);
end $$;

revoke execute on function public.rename_source_asset(uuid, text) from public, anon;
revoke execute on function public.trash_source_asset(uuid) from public, anon;
revoke execute on function public.restore_source_asset(uuid) from public, anon;
revoke execute on function public.purge_source_asset(uuid) from public, anon;
grant execute on function public.rename_source_asset(uuid, text) to authenticated;
grant execute on function public.trash_source_asset(uuid) to authenticated;
grant execute on function public.restore_source_asset(uuid) to authenticated;
grant execute on function public.purge_source_asset(uuid) to authenticated;

-- ─────────────────────────────────────────────
-- 5) 저장소 delete 정책: 휴지통에 있는 내 파일만
-- ─────────────────────────────────────────────
create or replace function app.source_trash_key_ok(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.source_assets s join public.workspaces w on w.id = s.workspace_id
     where s.object_key = p_name and s.kind = 'file' and s.deleted_at is not null and s.purged_at is null
       and w.owner_user_id = auth.uid())
$$;
revoke execute on function app.source_trash_key_ok(text) from public, anon;
grant execute on function app.source_trash_key_ok(text) to authenticated;

create policy source_assets_objects_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'source-assets' and app.source_trash_key_ok(name));
