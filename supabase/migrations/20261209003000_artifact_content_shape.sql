-- TASK-RESULT-SHAPE-DB-01: 결과 버전 내용(artifact_versions.content) 최소 형식 검사와 작업 종류 묶기
-- 근거: QA-TASK-RESULT-SHAPE-01 D-RS1, 검토 Plan/Claude-Backend-20261209/TASK-RESULT-SHAPE-BACKEND-REVIEW-01.md
--
-- 문제
--   결과를 쓰는 정의자 RPC 3개(record_generation·save_manual_version·save_draft_version)가 p_content 형식을 보지 않았다.
--   로그인 사용자가 자기 작업에 {brief} 같은 내용을 넣으면 작업 상세 화면 전체가 오류로 바뀌었다.
--   또 전략 말고는 종류를 가리지 않아 로고 작업에 견적 내용, 견적 작업에 로고 내용을 넣을 수 있었다.
--
-- 고치는 것
--   1) app.assert_artifact_content(종류, 내용): 화면이 바로 읽는 최상위 칸만 본다(깊은 검사는 화면 zod 몫).
--   2) 종류 묶기: record_generation·save_manual_version 은 logo_brief, save_draft_version 은 quote 만.
--   검사 위치: 로그인·소유 확인, 전략 거절, 취소 확인 다음, 같은 키 재요청·revision 확인 앞.
--
-- 바뀌지 않는 것: 그 밖의 본문은 20261117004000 과 같다(인자·반환·오류 코드·잠금·상태 이동·감사 기록·권한·search_path).
--   기존 행은 검사하지도 고치지도 않는다(옛 내용은 화면이 읽을 때 방어한다). 기존 마이그레이션 파일은 고치지 않았다.
--   표 CHECK·새 트리거는 두지 않는다: 관리 연결(로컬 E2E 옛 형식 시드, 운영 도구)이 새 버전을 직접 넣는 것은 막지 않는다.
--   (이미 있는 버전의 수정·삭제는 원래부터 reject_mutation 트리거가 모든 역할에 막는다. 이번에 바꾸지 않는다.)
--   로그인 사용자는 artifact_versions 직접 쓰기 권한이 없으므로(20261121014000) 이 세 RPC 가 유일한 쓰기 경로다.

-- ─────────────────────────────────────────────
-- 1) 최소 형식 검사(내부 함수, 정의자 아님, 로그인 사용자는 직접 못 부른다)
-- ─────────────────────────────────────────────
create or replace function app.assert_artifact_content(p_type text, p_content jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare
  ok boolean;
begin
  if p_content is null or jsonb_typeof(p_content) <> 'object' then
    raise exception 'VALIDATION: 결과 형식이 올바르지 않습니다' using errcode = '22023';
  end if;
  if p_type = 'logo_brief' then
    ok := jsonb_typeof(p_content -> 'brief') = 'string'
      and jsonb_typeof(p_content -> 'imagePrompt') = 'string'
      and jsonb_typeof(p_content -> 'constraints') = 'array'
      and jsonb_typeof(p_content -> 'missingInformation') = 'array'
      and jsonb_typeof(p_content -> 'input') = 'object'
      and jsonb_typeof(p_content -> 'generator') = 'object';
    if ok then
      -- 화면이 missingInformation 원소의 label 을 읽는다
      ok := not exists (
        select 1 from jsonb_array_elements(p_content -> 'missingInformation') m
         where jsonb_typeof(m) <> 'object' or jsonb_typeof(m -> 'label') is distinct from 'string');
    end if;
  elsif p_type = 'quote' then
    ok := jsonb_typeof(p_content -> 'form') = 'object'
      and jsonb_typeof(p_content #> '{form,items}') = 'array'
      and jsonb_typeof(p_content -> 'totals') = 'object'
      and jsonb_typeof(p_content #> '{totals,subtotalWon}') = 'number'
      and jsonb_typeof(p_content #> '{totals,taxWon}') = 'number'
      and jsonb_typeof(p_content #> '{totals,totalWon}') = 'number'
      and jsonb_typeof(p_content #> '{totals,isFinalizable}') = 'boolean'
      and jsonb_typeof(p_content -> 'customer') = 'object'
      and jsonb_typeof(p_content #> '{customer,name}') = 'string';
  else
    ok := false;
  end if;
  -- 빠진 칸은 jsonb_typeof 가 null 이라 ok 가 null 이 된다 → is not true 로 함께 거절
  if ok is not true then
    raise exception 'VALIDATION: 결과 형식이 올바르지 않습니다' using errcode = '22023';
  end if;
end $$;

revoke execute on function app.assert_artifact_content(text, jsonb) from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 2) record_generation (본문 규칙: 20261113000600)
-- ─────────────────────────────────────────────
create or replace function public.record_generation(
  p_task_id          uuid,
  p_idempotency_key  text,
  p_input_hash       text,
  p_profile_snapshot jsonb,
  p_extra_inputs     jsonb,
  p_source_refs      jsonb,
  p_content          jsonb,
  p_mode             text
) returns table (artifact_id uuid, version_id uuid, version integer, reused boolean)
language plpgsql security definer set search_path = '' as $$
declare
  uid         uuid := auth.uid();
  t           public.tasks%rowtype;
  existing    public.generation_runs%rowtype;
  snap_id     uuid;
  run_id      uuid;
  a_id        uuid;
  v_id        uuid;
  v_no        integer;
begin
  if uid is null then
    raise exception 'NOT_AUTHENTICATED: 로그인 정보가 없습니다' using errcode = '42501';
  end if;
  select x.* into t
    from public.tasks x
   where x.id = p_task_id
     and exists (select 1 from public.workspaces w where w.id = x.workspace_id and w.owner_user_id = uid)
     for update of x;
  if not found then
    raise exception 'NOT_FOUND: 작업을 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if t.type = 'strategy' then
    raise exception 'DIRECT_WRITE_FORBIDDEN: 전략 자료는 정해진 기능(RPC)으로만 저장할 수 있습니다' using errcode = '42501';
  end if;
  if t.status = 'cancelled' then
    raise exception 'INVALID_TRANSITION: 취소된 작업입니다' using errcode = 'P0001';
  end if;
  if p_mode <> 'template' then
    raise exception 'VALIDATION: 지원하지 않는 생성 방식입니다' using errcode = '22023';
  end if;
  if t.type <> 'logo_brief' then
    raise exception 'VALIDATION: 이 작업에 쓸 수 없는 기능입니다' using errcode = '22023';
  end if;
  perform app.assert_artifact_content(t.type, p_content);

  -- 같은 키 재요청: 내용이 같으면 기존 결과, 다르면 충돌
  select * into existing from public.generation_runs g
   where g.task_id = p_task_id and g.action = 'generate' and g.idempotency_key = p_idempotency_key;
  if found then
    if existing.input_hash <> p_input_hash then
      raise exception 'IDEMPOTENCY_MISMATCH: 같은 요청 키로 다른 내용이 들어왔습니다' using errcode = 'P0001';
    end if;
    return query
      select av.artifact_id, av.id, av.version, true
        from public.artifact_versions av where av.id = existing.artifact_version_id;
    return;
  end if;

  insert into public.task_input_snapshots (workspace_id, task_id, profile_snapshot, extra_inputs, source_version_refs, input_hash)
  values (t.workspace_id, t.id, p_profile_snapshot, p_extra_inputs, p_source_refs, p_input_hash)
  returning id into snap_id;

  insert into public.generation_runs (workspace_id, task_id, action, idempotency_key, input_hash, status, mode, started_at)
  values (t.workspace_id, t.id, 'generate', p_idempotency_key, p_input_hash, 'running', p_mode, now())
  returning id into run_id;

  select a.id into a_id from public.artifacts a where a.task_id = t.id for update;
  if not found then
    insert into public.artifacts (workspace_id, project_id, task_id, type)
    values (t.workspace_id, t.project_id, t.id, t.type)
    returning id into a_id;
  end if;

  select coalesce(max(av.version), 0) + 1 into v_no from public.artifact_versions av where av.artifact_id = a_id;
  insert into public.artifact_versions (workspace_id, artifact_id, version, content, input_snapshot_id, generator, template_id, created_by)
  values (t.workspace_id, a_id, v_no, p_content, snap_id, p_mode, t.template_id, uid)
  returning id into v_id;

  update public.artifacts set current_draft_version_id = v_id where id = a_id;
  update public.generation_runs set status = 'succeeded', finished_at = now(), artifact_version_id = v_id where id = run_id;

  if t.status <> 'completed' then
    perform app.move_task(t.id, array['ready', 'review']);
  end if;

  insert into public.audit_events (workspace_id, entity_type, entity_id, actor_id, action, revision, details)
  values (t.workspace_id, 'artifact', a_id, uid, 'generate', v_no, jsonb_build_object('mode', p_mode, 'version_id', v_id));

  return query select a_id, v_id, v_no, false;
end $$;

revoke execute on function public.record_generation(uuid, text, text, jsonb, jsonb, jsonb, jsonb, text) from public, anon;
grant execute on function public.record_generation(uuid, text, text, jsonb, jsonb, jsonb, jsonb, text) to authenticated;

-- ─────────────────────────────────────────────
-- 3) save_manual_version (본문 규칙: 20261116003000)
-- ─────────────────────────────────────────────
create or replace function public.save_manual_version(
  p_artifact_id       uuid,
  p_expected_revision integer,
  p_content           jsonb
) returns table (version_id uuid, version integer)
language plpgsql security definer set search_path = '' as $$
declare
  uid    uuid := auth.uid();
  a      public.artifacts%rowtype;
  base   public.artifact_versions%rowtype;
  st     text;
  v_id   uuid;
  v_no   integer;
begin
  if uid is null then
    raise exception 'NOT_AUTHENTICATED: 로그인 정보가 없습니다' using errcode = '42501';
  end if;
  select x.* into a
    from public.artifacts x
   where x.id = p_artifact_id
     and exists (select 1 from public.workspaces w where w.id = x.workspace_id and w.owner_user_id = uid)
     for update of x;
  if not found then
    raise exception 'NOT_FOUND: 결과물을 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if a.type = 'strategy' then
    raise exception 'DIRECT_WRITE_FORBIDDEN: 전략 자료는 정해진 기능(RPC)으로만 저장할 수 있습니다' using errcode = '42501';
  end if;
  if a.type <> 'logo_brief' then
    raise exception 'VALIDATION: 이 작업에 쓸 수 없는 기능입니다' using errcode = '22023';
  end if;
  perform app.assert_artifact_content(a.type, p_content);
  if a.revision <> p_expected_revision then
    raise exception 'CONFLICT: 다른 곳에서 먼저 수정되었습니다' using errcode = 'P0001';
  end if;

  select * into base from public.artifact_versions where id = a.current_draft_version_id;
  select coalesce(max(av.version), 0) + 1 into v_no from public.artifact_versions av where av.artifact_id = a.id;

  insert into public.artifact_versions (workspace_id, artifact_id, version, content, input_snapshot_id, generator, template_id, created_by)
  values (a.workspace_id, a.id, v_no, p_content, base.input_snapshot_id, 'manual', base.template_id, uid)
  returning id into v_id;

  update public.artifacts set current_draft_version_id = v_id where id = a.id;

  select t.status into st from public.tasks t where t.id = a.task_id for update;
  if st <> 'completed' then
    perform app.move_task(a.task_id, array['ready', 'review']);
  end if;

  insert into public.audit_events (workspace_id, entity_type, entity_id, actor_id, action, revision, details)
  values (a.workspace_id, 'artifact', a.id, uid, 'edit', v_no, jsonb_build_object('version_id', v_id));

  return query select v_id, v_no;
end $$;

revoke execute on function public.save_manual_version(uuid, integer, jsonb) from public, anon;
grant execute on function public.save_manual_version(uuid, integer, jsonb) to authenticated;

-- ─────────────────────────────────────────────
-- 4) save_draft_version (본문 규칙: 20261113000700)
-- ─────────────────────────────────────────────
create or replace function public.save_draft_version(
  p_task_id           uuid,
  p_expected_revision integer,
  p_input_hash        text,
  p_snapshot          jsonb,
  p_content           jsonb
) returns table (artifact_id uuid, version_id uuid, version integer)
language plpgsql security definer set search_path = '' as $$
declare
  uid    uuid := auth.uid();
  t      public.tasks%rowtype;
  a      public.artifacts%rowtype;
  snap   uuid;
  v_id   uuid;
  v_no   integer;
begin
  if uid is null then
    raise exception 'NOT_AUTHENTICATED: 로그인 정보가 없습니다' using errcode = '42501';
  end if;
  select x.* into t
    from public.tasks x
   where x.id = p_task_id
     and exists (select 1 from public.workspaces w where w.id = x.workspace_id and w.owner_user_id = uid)
     for update of x;
  if not found then
    raise exception 'NOT_FOUND: 작업을 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if t.type = 'strategy' then
    raise exception 'DIRECT_WRITE_FORBIDDEN: 전략 자료는 정해진 기능(RPC)으로만 저장할 수 있습니다' using errcode = '42501';
  end if;
  if t.status = 'cancelled' then
    raise exception 'INVALID_TRANSITION: 취소된 작업입니다' using errcode = 'P0001';
  end if;
  if t.type <> 'quote' then
    raise exception 'VALIDATION: 이 작업에 쓸 수 없는 기능입니다' using errcode = '22023';
  end if;
  perform app.assert_artifact_content(t.type, p_content);

  select * into a from public.artifacts where task_id = t.id for update;
  if found then
    if p_expected_revision is null or a.revision <> p_expected_revision then
      raise exception 'CONFLICT: 다른 곳에서 먼저 수정되었습니다' using errcode = 'P0001';
    end if;
  else
    if p_expected_revision is not null then
      raise exception 'CONFLICT: 다른 곳에서 먼저 수정되었습니다' using errcode = 'P0001';
    end if;
    insert into public.artifacts (workspace_id, project_id, task_id, type)
    values (t.workspace_id, t.project_id, t.id, t.type)
    returning * into a;
  end if;

  insert into public.task_input_snapshots (workspace_id, task_id, profile_snapshot, extra_inputs, input_hash)
  values (t.workspace_id, t.id, p_snapshot, '{}'::jsonb, p_input_hash)
  returning id into snap;

  select coalesce(max(av.version), 0) + 1 into v_no from public.artifact_versions av where av.artifact_id = a.id;
  insert into public.artifact_versions (workspace_id, artifact_id, version, content, input_snapshot_id, generator, template_id, created_by)
  values (t.workspace_id, a.id, v_no, p_content, snap, 'manual', t.template_id, uid)
  returning id into v_id;

  update public.artifacts set current_draft_version_id = v_id where id = a.id;
  if t.status <> 'completed' then
    perform app.move_task(t.id, array['ready', 'review']);
  end if;

  insert into public.audit_events (workspace_id, entity_type, entity_id, actor_id, action, revision)
  values (t.workspace_id, 'artifact', a.id, uid, 'save_draft', v_no);

  return query select a.id, v_id, v_no;
end $$;

revoke execute on function public.save_draft_version(uuid, integer, text, jsonb, jsonb) from public, anon;
grant execute on function public.save_draft_version(uuid, integer, text, jsonb, jsonb) to authenticated;
