-- DEV-DOCS-GUIDE-EDIT-02 (주인님 지시, Master 배정 msg_67e5dbae18b4): 지침 본문 관리자 직접 수정 + 저장소 파일과의 양방향 동기화
-- 보고서: Plan/Claude-Backend-20261130/DEV-DOCS-GUIDE-EDIT-02.md
--
-- 두 해시
--   sha256      = 지금 DB 원문(화면이 보여 주는 판). 웹 수정이나 파일 동기화로 바뀐다.
--   file_sha256 = 마지막으로 파일과 맞춘 판(sync 때 파일 원문과 DB 원문이 같아진 판).
--   둘이 같으면 「맞음」, 다르면 「웹 수정이 파일에 아직 안 감」(web_ahead).
-- sync(파일 → DB) 규칙. F = 이번에 읽은 파일 해시
--   F = sha256            : 이미 같다. file_sha256 = F(대기 해소). 원문은 그대로
--   F = file_sha256 ≠ sha256 : 파일은 그대로, 웹만 바뀜 → 덮어쓰지 않는다(이전 원문 sync 가 웹 수정을 지우지 않게)
--   F ≠ file_sha256 = sha256 : 파일만 바뀜 → 지금처럼 반영(file_sha256 = sha256 = F)
--   F ≠ file_sha256 ≠ sha256 : 양쪽이 바뀜 → CONFLICT. 덮어쓰지 않고 파일 판을 이력에 남기고 file_conflict_sha 에 표시
-- pull(DB → 파일, dev_cli_pull_docs): 관리자이면서 master·backend 멤버만. 「맞음」이 아닌 문서의 DB 원문을 돌려준다.
--   CLI 는 로컬 파일이 file_sha256(마지막으로 맞춘 판)과 같을 때만 덮어쓰고, 다르면 보존한다. 쓴 뒤 sync 로 대기를 푼다.
-- 웹 저장(admin_dev_save_doc): app.assert_admin + 프로젝트 멤버. 화면이 본 기준 해시(p_base_sha)가 지금 sha256 과 다르면 CONFLICT.
--   지금 원문과 같은 내용이면 바꾸지 않고 성공(다시 보내기 안전). 이력(dev_doc_versions, source='web')·열람 기록(본문 없음).
-- 기존 20261129002000 의 함수는 같은 시그니처로 교체한다(목록·조회에 칸 추가, sync 규칙 변경). 표는 칸만 더한다.

-- ─────────────────────────────────────────────
-- 1) 칸
-- ─────────────────────────────────────────────
alter table app.dev_docs
  add column file_sha256       text check (file_sha256 is null or file_sha256 ~ '^[0-9a-f]{64}$'),
  add column file_synced_at    timestamptz,
  add column file_conflict_sha text check (file_conflict_sha is null or file_conflict_sha ~ '^[0-9a-f]{64}$'),
  add column file_conflict_at  timestamptz,
  add column web_edited_at     timestamptz,
  add column web_edited_by     uuid references auth.users (id);
-- 지금까지는 sync 로만 원문이 들어왔으므로 DB 원문 = 파일
update app.dev_docs set file_sha256 = sha256, file_synced_at = synced_at where sha256 is not null;

alter table app.dev_doc_versions
  add column source    text not null default 'file' check (source in ('file', 'web')),
  add column edited_by uuid references auth.users (id);

-- 문서 동기화 상태(화면·CLI 공용)
create or replace function app.dev_doc_sync_state(d app.dev_docs) returns text
language sql immutable set search_path = '' as $$
  select case
    when d.sha256 is null then 'empty'
    when d.file_conflict_sha is not null then 'conflict'
    when d.file_sha256 is distinct from d.sha256 then 'web_ahead'
    else 'in_sync'
  end
$$;
revoke execute on function app.dev_doc_sync_state(app.dev_docs) from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 2) 목록·조회(칸 추가)
-- ─────────────────────────────────────────────
create or replace function public.admin_dev_list_docs(p_project text, p_q text default null, p_layer text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); pid uuid := app.dev_project_for(p_project, me); r jsonb; n integer;
begin
  if p_q is not null and length(p_q) > 100 then raise exception 'VALIDATION: q: 검색어는 100자 이하로 입력해 주세요' using errcode = 'P0001'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'path', d.path, 'layer', d.layer, 'title', d.title, 'program', d.program_code, 'role', d.role_code, 'ownerRole', d.owner_role,
           'appliesTo', d.applies_to, 'sha256', d.sha256, 'sourceVersion', d.source_version, 'syncedAt', d.synced_at,
           'fetchError', d.fetch_error, 'fetchErrorAt', d.fetch_error_at, 'needsFill', (d.owner_role is null or nullif(btrim(coalesce(d.applies_to, '')), '') is null),
           'openRevisions', (select count(*) from app.dev_requests q where q.project_id = pid and q.kind = 'doc_revision' and q.doc_path = d.path and q.status in ('open', 'in_progress', 'conflict', 'on_hold')),
           'fileSha256', d.file_sha256, 'syncState', app.dev_doc_sync_state(d), 'webEditedAt', d.web_edited_at)
         order by array_position(array['common', 'domain', 'program', 'role'], d.layer), d.path), '[]'::jsonb), count(*)
    into r, n
  from app.dev_docs d
  where d.project_id = pid and (p_layer is null or d.layer = p_layer)
    and (p_q is null or btrim(p_q) = '' or strpos(lower(d.path || ' ' || d.title || ' ' || coalesce(d.content, '')), lower(btrim(p_q))) > 0);
  perform app.admin_log(me, 'admin_dev_list_docs', jsonb_build_object('project', p_project, 'layer', p_layer, 'q', p_q is not null), n);
  return r;
end $$;

create or replace function public.admin_dev_get_doc(p_project text, p_path text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); pid uuid := app.dev_project_for(p_project, me); d app.dev_docs; r jsonb;
begin
  select * into d from app.dev_docs where project_id = pid and path = p_path;
  if d.id is null then raise exception 'NOT_FOUND: 문서를 찾을 수 없습니다' using errcode = 'P0001'; end if;
  r := jsonb_build_object('path', d.path, 'layer', d.layer, 'title', d.title, 'program', d.program_code, 'role', d.role_code, 'ownerRole', d.owner_role,
         'appliesTo', d.applies_to, 'content', d.content, 'sha256', d.sha256, 'sourceVersion', d.source_version, 'syncedAt', d.synced_at,
         'fetchError', d.fetch_error, 'fetchErrorAt', d.fetch_error_at,
         'fileSha256', d.file_sha256, 'fileSyncedAt', d.file_synced_at, 'fileConflictSha', d.file_conflict_sha, 'fileConflictAt', d.file_conflict_at,
         'webEditedAt', d.web_edited_at,
         'webEditedBy', (select u.email::text from auth.users u where u.id = d.web_edited_by),
         'syncState', app.dev_doc_sync_state(d),
         'versions', (select coalesce(jsonb_agg(jsonb_build_object('sha256', v.sha256, 'sourceVersion', v.source_version, 'syncedAt', v.synced_at, 'source', v.source) order by v.synced_at desc), '[]'::jsonb)
                      from app.dev_doc_versions v where v.doc_id = d.id),
         'revisions', (select coalesce(jsonb_agg(app.dev_request_json(q) order by q.created_at desc), '[]'::jsonb)
                       from app.dev_requests q where q.project_id = pid and q.kind = 'doc_revision' and q.doc_path = d.path));
  perform app.admin_log(me, 'admin_dev_get_doc', jsonb_build_object('project', p_project, 'path', p_path), 1);
  return r;
end $$;

-- 미처리 수정안에 「기준 판 이후 원문이 바뀜」 근거(웹 저장·파일 반영 공용)
create or replace function app.dev_note_doc_changed(p_project uuid, p_path text, p_old text, p_new text, p_actor text) returns void
language plpgsql security definer set search_path = '' as $$
declare q record;
begin
  if p_old is null or p_old = p_new then return; end if;
  for q in select r.id from app.dev_requests r
           where r.project_id = p_project and r.kind = 'doc_revision' and r.doc_path = p_path and r.status in ('open', 'in_progress', 'on_hold') and r.base_sha <> p_new loop
    insert into app.dev_request_events (request_id, kind, actor, note)
    values (q.id, 'note', p_actor, '기준 판 이후 원문이 바뀜(' || left(p_old, 12) || ' → ' || left(p_new, 12) || '): 반영 전 「원문과 충돌 확인」 필요');
  end loop;
end $$;
revoke execute on function app.dev_note_doc_changed(uuid, text, text, text, text) from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 3) 웹 저장
-- ─────────────────────────────────────────────
create or replace function public.admin_dev_save_doc(p_project text, p_path text, p_base_sha text, p_content text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); pid uuid := app.dev_project_for(p_project, me); d app.dev_docs; sh text; old_sha text;
begin
  if p_content is null or length(p_content) > 200000 then
    raise exception 'VALIDATION: content: 지침 원문은 200,000자 이하로 입력해 주세요' using errcode = 'P0001';
  end if;
  if btrim(p_content) = '' then
    raise exception 'VALIDATION: content: 지침 원문을 비울 수 없습니다' using errcode = 'P0001';
  end if;
  select * into d from app.dev_docs where project_id = pid and path = p_path for update;
  if d.id is null then raise exception 'NOT_FOUND: 문서를 찾을 수 없습니다' using errcode = 'P0001'; end if;
  sh := encode(sha256(convert_to(p_content, 'UTF8')), 'hex');
  -- 지금 원문과 같으면 아무것도 바꾸지 않는다(같은 저장을 다시 보내도 안전)
  if sh = d.sha256 then
    perform app.admin_log(me, 'admin_dev_save_doc', jsonb_build_object('project', p_project, 'path', p_path, 'sha', left(sh, 12), 'length', length(p_content), 'changed', false), 0);
    return jsonb_build_object('path', d.path, 'sha256', sh, 'changed', false, 'syncState', app.dev_doc_sync_state(d));
  end if;
  if p_base_sha is distinct from d.sha256 then
    raise exception 'CONFLICT: 화면을 연 뒤 원문이 바뀌었습니다' using errcode = 'P0001';
  end if;
  old_sha := d.sha256;
  update app.dev_docs set content = p_content, sha256 = sh, web_edited_at = now(), web_edited_by = me
   where id = d.id returning * into d;
  insert into app.dev_doc_versions (doc_id, sha256, content, source_version, source, edited_by)
  values (d.id, sh, p_content, null, 'web', me) on conflict do nothing;
  perform app.dev_note_doc_changed(pid, d.path, old_sha, sh, 'admin');
  perform app.admin_log(me, 'admin_dev_save_doc',
    jsonb_build_object('project', p_project, 'path', p_path, 'from', left(old_sha, 12), 'sha', left(sh, 12), 'length', length(p_content), 'changed', true), 1);
  return jsonb_build_object('path', d.path, 'sha256', sh, 'changed', true, 'syncState', app.dev_doc_sync_state(d));
end $$;

-- ─────────────────────────────────────────────
-- 4) sync(파일 → DB) 규칙 교체
-- ─────────────────────────────────────────────
create or replace function public.dev_cli_sync_doc(p_project text, p_doc jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; d app.dev_docs; p text := p_doc ->> 'path'; c text := p_doc ->> 'content'; f text; err text := nullif(p_doc ->> 'error', ''); old_sha text; st text;
begin
  select * into a from app.dev_member(p_project);
  if a.role_code not in ('master', 'backend') then raise exception 'FORBIDDEN: 문서 동기화는 master·backend 역할만 합니다' using errcode = '42501'; end if;
  if p is null or p ~ '\.\.' or p ~ '^/' or p ~ '\\' or not exists (select 1 from app.dev_doc_roots r where r.project_id = a.project_id and starts_with(p, r.prefix)) then
    raise exception 'VALIDATION: path: 승인된 문서 경로가 아닙니다' using errcode = 'P0001';
  end if;
  if coalesce(p_doc ->> 'layer', '') not in ('common', 'domain', 'program', 'role') then raise exception 'VALIDATION: layer: 문서 층을 골라 주세요' using errcode = 'P0001'; end if;
  select * into d from app.dev_docs where project_id = a.project_id and path = p for update;
  if err is not null then
    if d.id is null then
      insert into app.dev_docs (project_id, path, layer, title, fetch_error, fetch_error_at)
      values (a.project_id, p, p_doc ->> 'layer', coalesce(nullif(p_doc ->> 'title', ''), p), left(err, 500), now()) returning * into d;
    else
      update app.dev_docs set fetch_error = left(err, 500), fetch_error_at = now() where id = d.id returning * into d;
    end if;
    return jsonb_build_object('path', d.path, 'sha256', d.sha256, 'changed', false, 'error', true, 'state', app.dev_doc_sync_state(d));
  end if;
  if c is null then raise exception 'VALIDATION: content: 문서 원문이 필요합니다' using errcode = 'P0001'; end if;
  f := encode(sha256(convert_to(c, 'UTF8')), 'hex');
  old_sha := d.sha256;

  if d.id is null then
    insert into app.dev_docs (project_id, path, layer, title, program_code, role_code, owner_role, applies_to, content, sha256, source_version, synced_at, file_sha256, file_synced_at)
    values (a.project_id, p, p_doc ->> 'layer', coalesce(nullif(p_doc ->> 'title', ''), p), nullif(p_doc ->> 'program', ''), nullif(p_doc ->> 'role', ''),
            nullif(p_doc ->> 'ownerRole', ''), nullif(p_doc ->> 'appliesTo', ''), c, f, nullif(p_doc ->> 'sourceVersion', ''), now(), f, now())
    returning * into d;
    insert into app.dev_doc_versions (doc_id, sha256, content, source_version, source) values (d.id, f, c, d.source_version, 'file') on conflict do nothing;
    return jsonb_build_object('path', d.path, 'sha256', f, 'changed', true, 'error', false, 'state', 'in_sync');
  end if;

  -- 색인 정보(제목·담당·적용 범위)는 늘 맞춘다. 원문은 아래 규칙대로
  update app.dev_docs set layer = p_doc ->> 'layer', title = coalesce(nullif(p_doc ->> 'title', ''), title),
    program_code = nullif(p_doc ->> 'program', ''), role_code = nullif(p_doc ->> 'role', ''), owner_role = nullif(p_doc ->> 'ownerRole', ''),
    applies_to = nullif(p_doc ->> 'appliesTo', ''), fetch_error = null, fetch_error_at = null
  where id = d.id returning * into d;

  if f = d.sha256 then
    -- 이미 같다(웹 수정이 파일에 반영된 경우 포함): 대기·충돌 해소
    update app.dev_docs set file_sha256 = f, file_synced_at = now(), file_conflict_sha = null, file_conflict_at = null,
      source_version = coalesce(nullif(p_doc ->> 'sourceVersion', ''), source_version), synced_at = now()
    where id = d.id returning * into d;
    st := 'in_sync';
  elsif d.file_sha256 is not null and f = d.file_sha256 then
    -- 파일은 마지막으로 맞춘 판 그대로, 웹만 바뀜: 덮어쓰지 않는다(이전 원문 sync 가 웹 수정을 지우지 않게)
    update app.dev_docs set file_conflict_sha = null, file_conflict_at = null where id = d.id returning * into d;
    st := 'web_ahead';
  elsif d.file_sha256 is null or d.file_sha256 = d.sha256 then
    -- 파일만 바뀜: 반영
    update app.dev_docs set content = c, sha256 = f, source_version = nullif(p_doc ->> 'sourceVersion', ''), synced_at = now(),
      file_sha256 = f, file_synced_at = now(), file_conflict_sha = null, file_conflict_at = null
    where id = d.id returning * into d;
    insert into app.dev_doc_versions (doc_id, sha256, content, source_version, source) values (d.id, f, c, d.source_version, 'file') on conflict do nothing;
    perform app.dev_note_doc_changed(a.project_id, p, old_sha, f, a.role_code);
    st := 'in_sync';
  else
    -- 양쪽이 바뀜: 덮어쓰지 않는다. 파일 판은 이력에 남겨 화면에서 비교·선택할 수 있게
    insert into app.dev_doc_versions (doc_id, sha256, content, source_version, source) values (d.id, f, c, nullif(p_doc ->> 'sourceVersion', ''), 'file') on conflict do nothing;
    update app.dev_docs set file_conflict_sha = f, file_conflict_at = now() where id = d.id returning * into d;
    st := 'conflict';
  end if;
  return jsonb_build_object('path', d.path, 'sha256', d.sha256, 'fileSha256', f, 'changed', old_sha is distinct from d.sha256, 'error', false,
                            'state', st, 'conflict', st = 'conflict');
end $$;

-- ─────────────────────────────────────────────
-- 5) pull(DB → 파일): 관리자이면서 master·backend 멤버만
-- ─────────────────────────────────────────────
create or replace function public.dev_cli_pull_docs(p_project text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; me uuid; r jsonb; n integer;
begin
  select * into a from app.dev_member(p_project);
  if a.role_code not in ('master', 'backend') then raise exception 'FORBIDDEN: 문서 내려받기는 master·backend 역할만 합니다' using errcode = '42501'; end if;
  me := app.assert_admin();
  select coalesce(jsonb_agg(jsonb_build_object('path', d.path, 'layer', d.layer, 'content', d.content, 'sha256', d.sha256, 'fileSha256', d.file_sha256,
                                               'state', app.dev_doc_sync_state(d)) order by d.path), '[]'::jsonb), count(*)
    into r, n
  from app.dev_docs d
  where d.project_id = a.project_id and d.content is not null and app.dev_doc_sync_state(d) in ('web_ahead', 'conflict');
  perform app.admin_log(me, 'dev_cli_pull_docs', jsonb_build_object('project', p_project), n);
  return jsonb_build_object('docs', r);
end $$;

-- ─────────────────────────────────────────────
-- 6) 권한
-- ─────────────────────────────────────────────
revoke execute on function public.admin_dev_save_doc(text, text, text, text) from public, anon;
grant execute on function public.admin_dev_save_doc(text, text, text, text) to authenticated;
revoke execute on function public.dev_cli_pull_docs(text) from public, anon;
grant execute on function public.dev_cli_pull_docs(text) to authenticated;
