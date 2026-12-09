-- STRATEGY-SHAPE-DB-01 전략 저장 형식 검사 보강 (점검 STRATEGY-SHAPE-READONLY-01 G1, G2)
--   1) app.check_strategy_facts: 사실마다 section 이 반드시 있어야 하고 text 는 문자열이어야 한다.
--      (예전에는 section 이 없으면 영역 검사를 건너뛰었다. 생성 경로는 평탄화 때 항상 section 을 채우므로 동작이 같다.)
--      본문은 20261130012200_source_url_host.sql 과 같고, 첫 두 조건만 바뀌었다.
--   2) save_strategy_manual_version: 추정 원소마다 객체, 영역 7개 중 하나, text 1~500자 문자열,
--      rationale 은 없거나 null 이거나 500자 이하 문자열이어야 한다. 본문은 20261117001000 과 같고 검사 1개만 더했다.
--   기존 행은 바꾸지 않는다(새 저장만 막는다). 화면은 이미 틀린 행을 「읽을 수 없습니다」로 보여 준다.
--   남은 것: generate_strategy 입력의 추정 원소 형식(G3)은 앱 zod 가 먼저 막고 화면도 안전해 이번에 다루지 않았다.

create or replace function app.check_strategy_facts(
  p_list            jsonb,
  p_profile_id      uuid,
  p_profile_version integer,
  p_workspace_id    uuid,
  p_project_id      uuid
) returns void
language plpgsql stable set search_path = '' as $$
declare
  f jsonb;
  s jsonb;
begin
  if jsonb_typeof(p_list) is distinct from 'array' then
    raise exception 'VALIDATION: 사실 목록 형식이 올바르지 않습니다' using errcode = '22023';
  end if;
  for f in select x from jsonb_array_elements(p_list) x loop
    if coalesce(f ->> 'section', '') not in ('goals', 'offers', 'audiences', 'positioning', 'problems', 'opportunities', 'priorities') then
      raise exception 'VALIDATION: 알 수 없는 영역입니다' using errcode = '22023';
    end if;
    if jsonb_typeof(f -> 'text') is distinct from 'string' or btrim(f ->> 'text') = '' or length(f ->> 'text') > 500 then
      raise exception 'VALIDATION: 사실 문장은 1~500자여야 합니다' using errcode = '22023';
    end if;
    if jsonb_typeof(f -> 'sources') is distinct from 'array' or jsonb_array_length(f -> 'sources') = 0 then
      raise exception 'VALIDATION: 사실에는 출처가 하나 이상 필요합니다' using errcode = '22023';
    end if;
    for s in select y from jsonb_array_elements(f -> 'sources') y loop
      if s ->> 'kind' = 'profile' then
        if s ->> 'profileId' is distinct from p_profile_id::text or s ->> 'version' is distinct from p_profile_version::text then
          raise exception 'SOURCE_MISMATCH: 참조한 프로필 버전과 다른 프로필 출처입니다' using errcode = 'P0001';
        end if;
      elsif s ->> 'kind' = 'asset' then
        if not exists (
          select 1 from public.source_assets a
           where a.id::text = s ->> 'assetId' and a.workspace_id = p_workspace_id and a.project_id = p_project_id
        ) then
          raise exception 'SOURCE_MISMATCH: 이 프로젝트의 자료가 아닙니다' using errcode = 'P0001';
        end if;
      elsif s ->> 'kind' = 'url' then
        if not coalesce(app.source_url_ok(s ->> 'url'), false) or length(s ->> 'url') > 2000 then
          raise exception 'SOURCE_MISMATCH: 출처 주소는 http(s) 여야 합니다' using errcode = 'P0001';
        end if;
      else
        raise exception 'SOURCE_MISMATCH: 알 수 없는 출처 종류입니다' using errcode = 'P0001';
      end if;
    end loop;
  end loop;
end $$;
revoke execute on function app.check_strategy_facts(jsonb, uuid, integer, uuid, uuid) from public, anon, authenticated;

create or replace function public.save_strategy_manual_version(
  p_artifact_id       uuid,
  p_expected_revision integer,
  p_content           jsonb
) returns table (version_id uuid, version integer)
language plpgsql security definer set search_path = '' as $$
declare
  uid  uuid := auth.uid();
  a    public.artifacts%rowtype;
  base public.artifact_versions%rowtype;
  st   text;
  v_id uuid;
  v_no integer;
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
  if a.type <> 'strategy' then
    raise exception 'VALIDATION: 전략 결과물이 아닙니다' using errcode = '22023';
  end if;
  if a.revision <> p_expected_revision then
    raise exception 'CONFLICT: 다른 곳에서 먼저 수정되었습니다' using errcode = 'P0001';
  end if;
  select * into base from public.artifact_versions where id = a.current_draft_version_id;
  if not found then
    raise exception 'NOT_FOUND: 고칠 초안이 없습니다' using errcode = 'P0002';
  end if;
  if p_content is null or jsonb_typeof(p_content) <> 'object'
     or p_content ->> 'projectId' is distinct from base.content ->> 'projectId'
     or p_content -> 'profileRef' is distinct from base.content -> 'profileRef' then
    raise exception 'CONTENT_MISMATCH: 프로젝트·프로필 참조는 바꿀 수 없습니다. 새로 만들어 주세요' using errcode = 'P0001';
  end if;
  -- R1: 고친 사실도 출처 규칙을 지켜야 한다(다른 프로젝트 자료·다른 프로필·http(s) 아닌 주소·출처 없음 거절)
  perform app.check_strategy_facts(
    case when jsonb_typeof(p_content -> 'facts') = 'array' then p_content -> 'facts' else '[]'::jsonb end,
    (base.content #>> '{profileRef,id}')::uuid, (base.content #>> '{profileRef,version}')::integer,
    a.workspace_id, a.project_id);
  if jsonb_typeof(p_content -> 'facts') is distinct from 'array' or jsonb_typeof(p_content -> 'inferences') is distinct from 'array' then
    raise exception 'VALIDATION: 사실·추정 목록 형식이 올바르지 않습니다' using errcode = '22023';
  end if;
  -- G2: 추정 원소도 화면 계약(strategyInferenceSchema)과 같은 최소 형식이어야 한다
  if exists (
    select 1 from jsonb_array_elements(p_content -> 'inferences') i
     where jsonb_typeof(i) is distinct from 'object'
        or coalesce(i ->> 'section', '') not in ('goals', 'offers', 'audiences', 'positioning', 'problems', 'opportunities', 'priorities')
        or jsonb_typeof(i -> 'text') is distinct from 'string' or btrim(i ->> 'text') = '' or length(i ->> 'text') > 500
        or (jsonb_typeof(i -> 'rationale') is not null and jsonb_typeof(i -> 'rationale') <> 'null'
            and (jsonb_typeof(i -> 'rationale') <> 'string' or length(i ->> 'rationale') > 500))
  ) then
    raise exception 'VALIDATION: 추정 형식이 올바르지 않습니다' using errcode = '22023';
  end if;

  select coalesce(max(av.version), 0) + 1 into v_no from public.artifact_versions av where av.artifact_id = a.id;
  insert into public.artifact_versions (workspace_id, artifact_id, version, content, input_snapshot_id, generator, template_id, created_by)
  values (a.workspace_id, a.id, v_no, p_content, base.input_snapshot_id, 'manual', base.template_id, uid)
  returning id into v_id;

  insert into public.artifact_version_refs (workspace_id, project_id, from_version_id, ref_kind, company_profile_version_id, source_asset_id, to_version_id)
  select r.workspace_id, r.project_id, v_id, r.ref_kind, r.company_profile_version_id, r.source_asset_id, r.to_version_id
    from public.artifact_version_refs r where r.from_version_id = base.id;

  update public.artifacts set current_draft_version_id = v_id where id = a.id;
  select k.status into st from public.tasks k where k.id = a.task_id for update;
  if st <> 'completed' then
    perform app.move_task(a.task_id, array['ready', 'review']);
  end if;

  insert into public.audit_events (workspace_id, entity_type, entity_id, actor_id, action, revision, details)
  values (a.workspace_id, 'artifact', a.id, uid, 'edit', v_no, jsonb_build_object('version_id', v_id));
  return query select v_id, v_no;
end $$;
revoke execute on function public.save_strategy_manual_version(uuid, integer, jsonb) from public, anon;
grant execute on function public.save_strategy_manual_version(uuid, integer, jsonb) to authenticated;
