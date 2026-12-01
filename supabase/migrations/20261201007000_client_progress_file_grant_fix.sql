-- CLIENT-PROGRESS-01 P5 보안 수정(Tester 결함 msg_daed926bd026, QA zz-qa-files2.spec.ts H5)
-- 결함: 고객 받기 허가(2분) 동안 저장소 익명 읽기 정책이 「허가된 경로」를 누구에게나 보여 줘서, 접수번호·전화를 모르는 익명이
--       목록(list)으로 경로를 찾아 서명 링크를 만들 수 있었다(허가가 요청한 사람에게 묶여 있지 않음).
-- 수정:
--   1) 익명 읽기 정책·허가 표·허가 판정 함수를 없앤다 → 익명은 버킷을 전혀 못 읽는다(목록 0).
--   2) public_progress_file_grant 는 확인(서명·잠금·접수번호+뒤4자리·고객 공개 자료)만 하고 허가를 남기지 않는다.
--      경로는 서버에만 돌려주고, 서버는 앱 규칙 C05(관리자 키는 앱에서 쓰지 않음)에 대한 주인님 결정이 있기 전까지
--      고객 파일 받기를 「사용할 수 없음」으로 돌려준다(src/features/client-progress/server.ts progressFileLink).
--   3) Tester 경미 지적: 올리기 예약 때 파일 형식과 확장자가 짝이 맞아야 한다(x.exe + text/plain, x.html + text/plain 거절).

drop policy if exists client_progress_objects_grant_select on storage.objects;
drop function if exists app.client_progress_download_ok(text);
drop table if exists app.progress_file_grants;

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
  -- 허가를 남기지 않는다. 경로는 이 함수를 부른 서버만 받는다(익명은 저장소를 읽을 수 없으므로 경로만으로는 받을 수 없다)
  return jsonb_build_object('ok', true, 'storage_key', it.file_key, 'file_name', it.file_name);
end $$;
revoke execute on function public.public_progress_file_grant(text, text, uuid, text, bigint, uuid, text) from public;
grant execute on function public.public_progress_file_grant(text, text, uuid, text, bigint, uuid, text) to anon, authenticated;

-- 형식 ↔ 확장자 짝(확장자가 없으면 거절)
create or replace function app.client_progress_ext_ok(p_mime text, p_ext text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(lower(p_ext) = any (case p_mime
    when 'image/png' then array['png']
    when 'image/jpeg' then array['jpg', 'jpeg']
    when 'image/webp' then array['webp']
    when 'image/gif' then array['gif']
    when 'application/pdf' then array['pdf']
    when 'application/zip' then array['zip']
    when 'text/plain' then array['txt']
    when 'video/mp4' then array['mp4']
    when 'audio/mpeg' then array['mp3']
    when 'audio/wav' then array['wav']
    when 'audio/mp4' then array['m4a']
    when 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' then array['docx']
    when 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' then array['xlsx']
    when 'application/vnd.openxmlformats-officedocument.presentationml.presentation' then array['pptx']
    when 'application/x-hwp' then array['hwp']
    when 'application/haansofthwp' then array['hwp']
    when 'application/vnd.hancom.hwpx' then array['hwpx']
    else array[]::text[] end), false)
$$;
revoke execute on function app.client_progress_ext_ok(text, text) from public, anon, authenticated;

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
  ext := lower(substring(nm from '\.([A-Za-z0-9]{1,8})$'));
  if not app.client_progress_ext_ok(p_mime, ext) then
    raise exception 'VALIDATION: file_name: 파일 이름의 확장자가 형식과 맞지 않습니다' using errcode = '22023';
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
  k := it.project_id::text || '/' || it.id::text || '/' || uid::text || '.' || ext;
  insert into app.request_project_uploads (id, item_id, storage_key, file_name, mime_type, file_size_bytes, created_by)
  values (uid, it.id, k, nm, p_mime, p_size, me) returning * into u;
  perform app.admin_log(me, 'admin_begin_project_item_upload', jsonb_build_object('item_id', it.id, 'upload_id', uid, 'mime', p_mime, 'size', p_size), 1);
  return jsonb_build_object('upload_id', u.id, 'storage_key', u.storage_key, 'expires_at', u.expires_at);
end $$;
revoke execute on function public.admin_begin_project_item_upload(uuid, text, text, bigint) from public, anon;
grant execute on function public.admin_begin_project_item_upload(uuid, text, text, bigint) to authenticated;
