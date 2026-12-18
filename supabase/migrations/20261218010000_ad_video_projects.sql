-- AGENCY-P3-STORAGE-01: 광고 영상 0~5단계 저장(표 3개, RPC 5개, 진행 상태 view 1개)
-- 설계: Plan/Claude-Backend-20261218/AGENCY-P3-STORAGE/보고.md(확정본). 검수: Plan/Claude-Tester-20261218/QA-AGENCY-P3-STORAGE/검수계획.md
-- 파일은 기존 자료실(source_assets)을 가리키기만 한다. 기존 자료실·video_plans·기존 함수는 바꾸지 않는다
-- 외부 생성 호출·비용 기록 없음. 쓰기는 정의자 RPC만, 읽기는 업무실 주인만(app.owns_workspace, 정지 계정 제외)

-- ─────────────────────────────────────────────
-- 1) 표
-- ─────────────────────────────────────────────
create table public.ad_video_projects (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id),
  project_id   uuid not null,
  title        text not null check (char_length(title) between 1 and 200 and title = btrim(title)),
  status       text not null default 'active' check (status in ('active', 'archived')),
  archived_at  timestamptz,
  created_by   uuid not null references auth.users (id),
  created_at   timestamptz not null default now(),
  check ((status = 'archived') = (archived_at is not null)),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id),
  unique (workspace_id, id)
);
create index ad_video_projects_ws on public.ad_video_projects (workspace_id, project_id);

-- 단계별 판. 추가 전용. asset_ids 는 payload 가 가리키는 자료실 파일(저장 RPC 가 계산)
create table public.ad_video_stage_versions (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  ad_video_id  uuid not null,
  stage        smallint not null check (stage between 0 and 5),
  version_no   integer not null check (version_no between 1 and 50),
  kind         text not null check (kind in ('draft', 'proposal', 'imported', 'skip')),
  payload      jsonb not null check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 262144),
  asset_ids    uuid[] not null default '{}',
  created_by   uuid not null references auth.users (id),
  created_at   timestamptz not null default now(),
  check (kind <> 'skip' or stage in (0, 2)),
  foreign key (workspace_id, ad_video_id) references public.ad_video_projects (workspace_id, id),
  unique (ad_video_id, stage, version_no),
  unique (workspace_id, id),
  unique (id, ad_video_id, stage, kind)
);

-- 사람 확인. 추가 전용. 판 하나에 확인 하나(이중 승인·동시 승인 차단). basis 는 서버가 채운 앞 단계 판 번호
create table public.ad_video_stage_reviews (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null,
  ad_video_id      uuid not null,
  stage            smallint not null,
  stage_version_id uuid not null unique,
  version_kind     text not null,
  decision         text not null check (decision in ('approved', 'changes_requested', 'skipped')),
  checklist        jsonb not null default '{}'::jsonb check (jsonb_typeof(checklist) = 'object'),
  basis            jsonb not null default '{}'::jsonb check (jsonb_typeof(basis) = 'object'),
  actor_id         uuid not null references auth.users (id),
  created_at       timestamptz not null default now(),
  check ((decision = 'skipped') = (version_kind = 'skip')),
  foreign key (workspace_id, stage_version_id) references public.ad_video_stage_versions (workspace_id, id),
  foreign key (stage_version_id, ad_video_id, stage, version_kind) references public.ad_video_stage_versions (id, ad_video_id, stage, kind)
);
create index ad_video_stage_reviews_av on public.ad_video_stage_reviews (ad_video_id, stage);

create trigger ad_video_stage_versions_append_only before update or delete on public.ad_video_stage_versions
  for each row execute function app.reject_mutation();
create trigger ad_video_stage_reviews_append_only before update or delete on public.ad_video_stage_reviews
  for each row execute function app.reject_mutation();

-- ─────────────────────────────────────────────
-- 2) RLS·권한: select 만 본인 업무실, 쓰기는 정의자 RPC 만
-- ─────────────────────────────────────────────
alter table public.ad_video_projects       enable row level security;
alter table public.ad_video_stage_versions enable row level security;
alter table public.ad_video_stage_reviews  enable row level security;
create policy ad_video_projects_select       on public.ad_video_projects       for select to authenticated using (app.owns_workspace(workspace_id));
create policy ad_video_stage_versions_select on public.ad_video_stage_versions for select to authenticated using (app.owns_workspace(workspace_id));
create policy ad_video_stage_reviews_select  on public.ad_video_stage_reviews  for select to authenticated using (app.owns_workspace(workspace_id));
revoke all on public.ad_video_projects, public.ad_video_stage_versions, public.ad_video_stage_reviews from anon;
revoke insert, update, delete, truncate, references, trigger
  on public.ad_video_projects, public.ad_video_stage_versions, public.ad_video_stage_reviews from authenticated;

-- ─────────────────────────────────────────────
-- 3) 도우미
-- ─────────────────────────────────────────────
-- 단계별 사람 확인 항목(서버가 정한다. 키가 빠지거나 늘면 거절)
create or replace function app.ad_video_checklist_keys(p_stage integer) returns text[]
language sql immutable set search_path = '' as $$
  select case p_stage
    when 0 then array['analysis_saved', 'take_points_confirmed']
    when 1 then array['concept_chosen', 'plan_saved']
    when 2 then array['cast_confirmed', 'files_recorded']
    when 3 then array['every_scene_has_image', 'scene_file_table', 'user_confirmed']
    when 4 then array['every_scene_has_clip', 'user_confirmed']
    when 5 then array['design_confirmed', 'pptx_created']
  end
$$;
revoke execute on function app.ad_video_checklist_keys(integer) from public, anon, authenticated;

create or replace function app.ad_video_audit(p_ws uuid, p_id uuid, p_action text, p_details jsonb) returns void
language sql set search_path = '' as $$
  insert into public.audit_events (workspace_id, entity_type, entity_id, actor_id, action, details)
  values (p_ws, 'ad_video', p_id, auth.uid(), p_action, p_details)
$$;
revoke execute on function app.ad_video_audit(uuid, uuid, text, jsonb) from public, anon, authenticated;

-- 내 업무실(정지 계정 아님)의 광고 영상을 잠근다. 모든 쓰기 RPC 가 먼저 부른다(같은 광고 영상의 쓰기를 한 줄로 세운다)
create or replace function app.lock_own_ad_video(p_id uuid, p_need_active boolean) returns public.ad_video_projects
language plpgsql set search_path = '' as $$
declare
  p public.ad_video_projects%rowtype;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED: 로그인 정보가 없습니다' using errcode = '42501';
  end if;
  select x.* into p from public.ad_video_projects x where x.id = p_id and app.owns_workspace(x.workspace_id) for update of x;
  if not found then
    raise exception 'NOT_FOUND: 광고 영상을 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if p_need_active and p.status <> 'active' then
    raise exception 'FROZEN: 보관한 광고 영상은 바꿀 수 없습니다' using errcode = 'P0001';
  end if;
  return p;
end $$;
revoke execute on function app.lock_own_ad_video(uuid, boolean) from public, anon, authenticated;

-- 자료실 파일이 지금 쓸 수 있는지(같은 업무실·같은 프로젝트·파일·업로드 완료·휴지통 아님)
create or replace function app.ad_video_asset_ok(p_ws uuid, p_project uuid, p_asset uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.source_assets s
                  where s.id = p_asset and s.workspace_id = p_ws and s.project_id = p_project
                    and s.kind = 'file' and s.upload_status = 'stored' and s.deleted_at is null)
$$;
revoke execute on function app.ad_video_asset_ok(uuid, uuid, uuid) from public, anon, authenticated;

-- 1단계(승인된 최신 판)의 씬 번호. 없으면 null
create or replace function app.ad_video_scene_nos(p_id uuid) returns integer[]
language sql stable set search_path = '' as $$
  select array(select (e ->> 'scene_no')::integer from jsonb_array_elements(v.payload -> 'scenes') e order by 1)
    from public.ad_video_stage_versions v
    join public.ad_video_stage_reviews r on r.stage_version_id = v.id and r.decision = 'approved'
   where v.ad_video_id = p_id and v.stage = 1
     and v.version_no = (select max(x.version_no) from public.ad_video_stage_versions x where x.ad_video_id = p_id and x.stage = 1)
$$;
revoke execute on function app.ad_video_scene_nos(uuid) from public, anon, authenticated;

-- 단계 상태 계산(호출자 권한으로 읽으므로 view 에서는 RLS 를 따른다).
-- state: empty / in_progress / awaiting_review / approved / skipped / stale / needs_attention
-- 표시 우선순위: needs_attention > stale > approved. 둘 다면 is_stale·missing_assets 로 함께 알 수 있다
create or replace function app.ad_video_states(p_id uuid)
returns table (stage integer, state text, latest_version_no integer, latest_kind text, decision text,
               reviewed_by uuid, reviewed_at timestamptz, missing_assets integer, is_stale boolean, basis jsonb)
language plpgsql stable set search_path = '' as $$
declare
  s   integer;
  cur jsonb := '{}'::jsonb; -- 지금 앞 단계들의 최신 판 번호
  v   public.ad_video_stage_versions%rowtype;
  r   public.ad_video_stage_reviews%rowtype;
begin
  for s in 0..5 loop
    stage := s; latest_version_no := null; latest_kind := null; decision := null; reviewed_by := null; reviewed_at := null;
    missing_assets := 0; is_stale := false; basis := null;
    select x.* into v from public.ad_video_stage_versions x where x.ad_video_id = p_id and x.stage = s order by x.version_no desc limit 1;
    if not found then
      state := 'empty';
    else
      latest_version_no := v.version_no; latest_kind := v.kind;
      select y.* into r from public.ad_video_stage_reviews y where y.stage_version_id = v.id;
      if found then
        decision := r.decision; reviewed_by := r.actor_id; reviewed_at := r.created_at; basis := r.basis;
      end if;
      select count(*)::integer into missing_assets
        from unnest(v.asset_ids) a(id)
       where not exists (select 1 from public.source_assets x where x.id = a.id and x.upload_status = 'stored' and x.deleted_at is null);
      if r.decision in ('approved', 'skipped') then
        is_stale := r.basis <> cur;
        state := case when missing_assets > 0 then 'needs_attention'
                      when is_stale then 'stale'
                      when r.decision = 'skipped' then 'skipped'
                      else 'approved' end;
      elsif r.decision is null and v.kind = 'proposal' then
        state := 'awaiting_review';
      else
        state := 'in_progress';
      end if;
      cur := cur || jsonb_build_object(s::text, v.version_no);
    end if;
    return next;
    r := null;
  end loop;
end $$;
revoke execute on function app.ad_video_states(uuid) from public, anon;
grant execute on function app.ad_video_states(uuid) to authenticated;

-- 앞 단계가 모두 승인·생략(stale·needs_attention 아님)인지. 아니면 PREVIOUS_STAGE_OPEN
create or replace function app.ad_video_assert_previous(p_id uuid, p_stage integer) returns void
language plpgsql stable set search_path = '' as $$
declare
  bad integer;
begin
  select min(t.stage) into bad from app.ad_video_states(p_id) t where t.stage < p_stage and t.state not in ('approved', 'skipped');
  if bad is not null then
    raise exception 'PREVIOUS_STAGE_OPEN: %단계가 아직 끝나지 않았습니다', bad using errcode = 'P0001';
  end if;
end $$;
revoke execute on function app.ad_video_assert_previous(uuid, integer) from public, anon, authenticated;

-- payload 검사와 자료실 파일 목록 계산. 잘못되면 VALIDATION, 파일이 안 맞으면 ASSET_NOT_ALLOWED
-- 제안서(PPTX) 파일인지: 자료실 업로드가 확인한 형식(mime)과 확장자. 파일 내용(ZIP/OOXML 구조)은 DB가 볼 수 없다
create or replace function app.ad_video_pptx_ok(p_asset uuid) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((select s.mime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
                          and lower(s.file_name) like '%.pptx'
                     from public.source_assets s where s.id = p_asset), false)
$$;
revoke execute on function app.ad_video_pptx_ok(uuid) from public, anon, authenticated;

create or replace function app.ad_video_check_pptx_key(p_stage integer, p_payload jsonb) returns void
language plpgsql immutable set search_path = '' as $$
begin
  -- pptx_asset_id 는 5단계 내용의 맨 위 키로만 받는다(중첩되면 검사와 화면이 서로 다른 값을 볼 수 있다).
  -- lax $.** 는 맨 위 키를 한 번 세고, 중첩 키는 한 번 이상 센다
  if (select count(*) from jsonb_path_query(p_payload, 'lax $.**.pptx_asset_id'))
     <> (case when p_stage = 5 and p_payload ? 'pptx_asset_id' then 1 else 0 end) then
    raise exception 'VALIDATION: pptx_asset_id 는 5단계 내용의 맨 위에만 둘 수 있습니다' using errcode = '22023';
  end if;
end $$;
revoke execute on function app.ad_video_check_pptx_key(integer, jsonb) from public, anon, authenticated;

-- 같은 순서로 잠근 뒤 새 조회로 휴지통 이동·삭제가 끝난 파일까지 걸러낸다.
create or replace function app.ad_video_lock_assets(p_av public.ad_video_projects, p_ids uuid[]) returns void
language plpgsql volatile set search_path = '' as $$
begin
  perform 1 from public.source_assets s
   where s.id = any (p_ids) and s.workspace_id = p_av.workspace_id and s.project_id = p_av.project_id
   order by s.id for share;
  if exists (select 1 from unnest(p_ids) a(id)
             where not app.ad_video_asset_ok(p_av.workspace_id, p_av.project_id, a.id)) then
    raise exception 'ASSET_NOT_ALLOWED: 이 판이 가리키는 파일 중 쓸 수 없는 것이 있습니다' using errcode = 'P0001';
  end if;
end $$;
revoke execute on function app.ad_video_lock_assets(public.ad_video_projects, uuid[]) from public, anon, authenticated;

create or replace function app.ad_video_check_payload(p_av public.ad_video_projects, p_stage integer, p_kind text, p_payload jsonb)
returns uuid[]
language plpgsql set search_path = '' as $$
declare
  ids    uuid[];
  t      text;
  e      jsonb;
  it     jsonb;
  nos    integer[];
  allow  integer[];
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or octet_length(p_payload::text) > 262144 then
    raise exception 'VALIDATION: 내용 형식이 올바르지 않습니다' using errcode = '22023';
  end if;
  perform app.ad_video_check_pptx_key(p_stage, p_payload);
  -- 파일 id 는 어디에 있든 asset_id 키와 맨 위 pptx_asset_id 키로만 받는다
  for t in select distinct x #>> '{}' from jsonb_path_query(p_payload, 'lax $.**.asset_id') x
           union all select p_payload ->> 'pptx_asset_id' where p_payload ? 'pptx_asset_id' and p_payload -> 'pptx_asset_id' <> 'null'::jsonb loop
    if t is null or t !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'VALIDATION: 파일 id 형식이 올바르지 않습니다' using errcode = '22023';
    end if;
    ids := array_append(ids, t::uuid);
  end loop;
  perform app.ad_video_lock_assets(p_av, ids);
  if p_stage = 5 and coalesce(p_payload ->> 'pptx_asset_id', '') <> ''
     and not app.ad_video_pptx_ok((p_payload ->> 'pptx_asset_id')::uuid) then
    raise exception 'VALIDATION: 제안서는 자료실의 PPTX 파일만 쓸 수 있습니다' using errcode = '22023';
  end if;

  if p_kind = 'skip' then
    if jsonb_typeof(p_payload -> 'reason') is distinct from 'string' or char_length(p_payload ->> 'reason') not between 1 and 300 then
      raise exception 'VALIDATION: 건너뛰는 이유를 1~300자로 적어 주세요' using errcode = '22023';
    end if;
    return coalesce(ids, '{}');
  end if;

  if p_stage = 1 then
    if jsonb_typeof(p_payload -> 'scenes') is distinct from 'array' or jsonb_array_length(p_payload -> 'scenes') not between 1 and 30 then
      raise exception 'VALIDATION: 씬은 1~30개여야 합니다' using errcode = '22023';
    end if;
    for e in select * from jsonb_array_elements(p_payload -> 'scenes') loop
      if jsonb_typeof(e -> 'scene_no') is distinct from 'number' or (e ->> 'scene_no') !~ '^[0-9]{1,3}$' or (e ->> 'scene_no')::integer < 1 then
        raise exception 'VALIDATION: 씬 번호는 1 이상의 정수여야 합니다' using errcode = '22023';
      end if;
      nos := array_append(nos, (e ->> 'scene_no')::integer);
    end loop;
    if cardinality(nos) <> (select count(distinct x) from unnest(nos) x) then
      raise exception 'VALIDATION: 씬 번호가 겹칩니다' using errcode = '22023';
    end if;
  elsif p_stage in (3, 4) then
    if jsonb_typeof(p_payload -> 'scenes') is distinct from 'array' then
      raise exception 'VALIDATION: 씬 목록이 필요합니다' using errcode = '22023';
    end if;
    allow := app.ad_video_scene_nos(p_av.id);
    -- 1단계에 판이 있는데 승인 전이면 씬 번호를 확인할 수 없다(1단계가 비어 있을 때의 imported 만 그대로 받고, 승인 때 다시 본다)
    if allow is null and exists (select 1 from public.ad_video_stage_versions x where x.ad_video_id = p_av.id and x.stage = 1) then
      raise exception 'PREVIOUS_STAGE_OPEN: 1단계 기획서가 승인되어야 씬 번호를 확인할 수 있습니다' using errcode = 'P0001';
    end if;
    for e in select * from jsonb_array_elements(p_payload -> 'scenes') loop
      if jsonb_typeof(e -> 'scene_no') is distinct from 'number' or (e ->> 'scene_no') !~ '^[0-9]{1,3}$'
         or (allow is not null and not ((e ->> 'scene_no')::integer = any (allow))) then
        raise exception 'VALIDATION: 1단계 기획서에 없는 씬 번호입니다' using errcode = '22023';
      end if;
      nos := array_append(nos, (e ->> 'scene_no')::integer);
      if jsonb_typeof(e -> 'items') is distinct from 'array' then
        raise exception 'VALIDATION: 씬마다 items 목록이 필요합니다' using errcode = '22023';
      end if;
      for it in select * from jsonb_array_elements(e -> 'items') loop
        -- 값이 없으면 null 이 되어 조건을 빠져나가므로 coalesce 로 거짓 처리한다
        if not coalesce((it ->> 'type' = 'prompt' and jsonb_typeof(it -> 'prompt') = 'string' and not it ? 'asset_id')
                     or (it ->> 'type' = 'uploaded' and it ? 'asset_id'), false) then
          raise exception 'VALIDATION: 항목은 프롬프트(prompt) 또는 업로드한 파일(uploaded, asset_id 필수) 중 하나입니다' using errcode = '22023';
        end if;
      end loop;
    end loop;
    if cardinality(nos) <> (select count(distinct x) from unnest(nos) x) then
      raise exception 'VALIDATION: 씬 번호가 겹칩니다' using errcode = '22023';
    end if;
  end if;
  return coalesce(ids, '{}');
end $$;
revoke execute on function app.ad_video_check_payload(public.ad_video_projects, integer, text, jsonb) from public, anon, authenticated;

-- 승인 때만 보는 조건(씬 빠짐 없음, 제안서 파일)
create or replace function app.ad_video_check_approvable(p_av public.ad_video_projects, p_v public.ad_video_stage_versions) returns void
language plpgsql stable set search_path = '' as $$
declare
  allow integer[];
  have  integer[];
begin
  if p_v.stage in (3, 4, 5) then
    allow := app.ad_video_scene_nos(p_av.id);
    if allow is null then
      raise exception 'PREVIOUS_STAGE_OPEN: 1단계 기획서가 승인되어야 합니다' using errcode = 'P0001';
    end if;
  end if;
  if p_v.stage in (3, 4) then
    select array(select (e ->> 'scene_no')::integer from jsonb_array_elements(p_v.payload -> 'scenes') e
                  where jsonb_array_length(e -> 'items') > 0 order by 1) into have;
    if not (have @> allow and allow @> have) then
      raise exception 'VALIDATION: 1단계 기획서의 씬마다 결과가 하나 이상 있어야 승인할 수 있습니다' using errcode = '22023';
    end if;
  elsif p_v.stage = 5 and coalesce(p_v.payload ->> 'pptx_asset_id', '') = '' then
    raise exception 'VALIDATION: 제안서(PPTX) 파일이 있어야 승인할 수 있습니다' using errcode = '22023';
  elsif p_v.stage = 5 and not app.ad_video_pptx_ok((p_v.payload ->> 'pptx_asset_id')::uuid) then
    raise exception 'VALIDATION: 제안서는 자료실의 PPTX 파일만 승인할 수 있습니다' using errcode = '22023';
  end if;
end $$;
revoke execute on function app.ad_video_check_approvable(public.ad_video_projects, public.ad_video_stage_versions) from public, anon, authenticated;

-- 앞 단계 최신 판 번호(승인 시점 basis)
create or replace function app.ad_video_basis(p_id uuid, p_stage integer) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.stage::text, x.n), '{}'::jsonb)
    from (select v.stage, max(v.version_no) n from public.ad_video_stage_versions v
           where v.ad_video_id = p_id and v.stage < p_stage group by v.stage) x
$$;
revoke execute on function app.ad_video_basis(uuid, integer) from public, anon, authenticated;

create or replace function app.ad_video_add_version(p_av public.ad_video_projects, p_stage integer, p_kind text, p_payload jsonb,
                                                    p_base_version_no integer, p_assets uuid[])
returns public.ad_video_stage_versions
language plpgsql set search_path = '' as $$
declare
  n integer;
  v public.ad_video_stage_versions%rowtype;
begin
  select coalesce(max(x.version_no), 0) into n from public.ad_video_stage_versions x where x.ad_video_id = p_av.id and x.stage = p_stage;
  if p_base_version_no is distinct from n then
    raise exception 'STALE_VERSION: 다른 곳에서 먼저 저장되었습니다. 새로 불러온 뒤 다시 저장해 주세요' using errcode = 'P0001';
  end if;
  if n >= 50 then
    raise exception 'LIMIT_REACHED: 단계마다 판은 50개까지입니다' using errcode = 'P0001';
  end if;
  insert into public.ad_video_stage_versions (workspace_id, ad_video_id, stage, version_no, kind, payload, asset_ids, created_by)
  values (p_av.workspace_id, p_av.id, p_stage, n + 1, p_kind, p_payload, p_assets, auth.uid())
  returning * into v;
  return v;
end $$;
revoke execute on function app.ad_video_add_version(public.ad_video_projects, integer, text, jsonb, integer, uuid[]) from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 4) RPC
-- ─────────────────────────────────────────────
create or replace function public.create_ad_video_project(p_project_id uuid, p_title text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  ws     uuid;
  new_id uuid;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED: 로그인 정보가 없습니다' using errcode = '42501';
  end if;
  select p.workspace_id into ws from public.projects p where p.id = p_project_id and app.owns_workspace(p.workspace_id);
  if ws is null then
    raise exception 'NOT_FOUND: 프로젝트를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if p_title is null or char_length(p_title) not between 1 and 200 or p_title <> btrim(p_title) then
    raise exception 'VALIDATION: 제목은 앞뒤 공백 없이 1~200자입니다' using errcode = '22023';
  end if;
  insert into public.ad_video_projects (workspace_id, project_id, title, created_by)
  values (ws, p_project_id, p_title, auth.uid()) returning ad_video_projects.id into new_id;
  perform app.ad_video_audit(ws, new_id, 'ad_video_create', jsonb_build_object('project_id', p_project_id));
  return new_id;
end $$;

-- 판 저장. 승인 인자는 없다(저장과 승인은 다른 RPC). imported 만 앞 단계 조건 없이 저장할 수 있다
create or replace function public.save_ad_video_stage(p_ad_video_id uuid, p_stage integer, p_kind text, p_payload jsonb, p_base_version_no integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  av  public.ad_video_projects%rowtype;
  ids uuid[];
  v   public.ad_video_stage_versions%rowtype;
begin
  av := app.lock_own_ad_video(p_ad_video_id, true);
  if p_stage is null or p_stage not between 0 and 5 then
    raise exception 'VALIDATION: 단계는 0~5입니다' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('draft', 'proposal', 'imported') then
    raise exception 'VALIDATION: 판 종류는 draft·proposal·imported 중 하나입니다' using errcode = '22023';
  end if;
  if p_kind <> 'imported' then
    perform app.ad_video_assert_previous(av.id, p_stage);
  end if;
  ids := app.ad_video_check_payload(av, p_stage, p_kind, p_payload);
  v := app.ad_video_add_version(av, p_stage, p_kind, p_payload, p_base_version_no, ids);
  perform app.ad_video_audit(av.workspace_id, av.id, 'ad_video_stage_save',
                             jsonb_build_object('stage', p_stage, 'version_no', v.version_no, 'kind', p_kind, 'asset_count', cardinality(ids)));
  return v.version_no;
end $$;

-- 사람 확인. 사용자 세션에서만(auth.uid()). 최신 판만, 판마다 한 번
create or replace function public.review_ad_video_stage(p_version_id uuid, p_decision text, p_checklist jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  av   public.ad_video_projects%rowtype;
  v    public.ad_video_stage_versions%rowtype;
  keys text[];
  rid  uuid;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED: 로그인 정보가 없습니다' using errcode = '42501';
  end if;
  select x.* into v from public.ad_video_stage_versions x where x.id = p_version_id and app.owns_workspace(x.workspace_id);
  if not found then
    raise exception 'NOT_FOUND: 판을 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  av := app.lock_own_ad_video(v.ad_video_id, true);
  if p_decision is null or p_decision not in ('approved', 'changes_requested') then
    raise exception 'VALIDATION: 결정은 approved·changes_requested 중 하나입니다' using errcode = '22023';
  end if;
  if v.kind = 'skip' then
    raise exception 'VALIDATION: 건너뛴 단계의 판은 확인 대상이 아닙니다' using errcode = '22023';
  end if;
  if v.version_no <> (select max(x.version_no) from public.ad_video_stage_versions x where x.ad_video_id = v.ad_video_id and x.stage = v.stage) then
    raise exception 'STALE_VERSION: 최신 판만 확인할 수 있습니다' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.ad_video_stage_reviews r where r.stage_version_id = v.id) then
    raise exception 'ALREADY_REVIEWED: 이 판은 이미 확인했습니다. 바꾸려면 새 판을 저장해 주세요' using errcode = 'P0001';
  end if;
  keys := app.ad_video_checklist_keys(v.stage);
  if p_checklist is null or jsonb_typeof(p_checklist) <> 'object'
     or (select array_agg(k order by k) from jsonb_object_keys(p_checklist) k) is distinct from (select array_agg(k order by k) from unnest(keys) k)
     or exists (select 1 from jsonb_each(p_checklist) e where jsonb_typeof(e.value) <> 'boolean') then
    raise exception 'CHECKLIST_MISMATCH: 확인 항목이 이 단계의 항목과 다릅니다' using errcode = '22023';
  end if;
  if p_decision = 'approved' then
    if exists (select 1 from jsonb_each(p_checklist) e where e.value <> 'true'::jsonb) then
      raise exception 'VALIDATION: 확인 항목이 모두 끝나야 승인할 수 있습니다' using errcode = '22023';
    end if;
    perform app.ad_video_assert_previous(av.id, v.stage);
    perform app.ad_video_check_pptx_key(v.stage, v.payload);
    perform app.ad_video_lock_assets(av, v.asset_ids);
    perform app.ad_video_check_approvable(av, v);
  end if;
  insert into public.ad_video_stage_reviews (workspace_id, ad_video_id, stage, stage_version_id, version_kind, decision, checklist, basis, actor_id)
  values (av.workspace_id, av.id, v.stage, v.id, v.kind, p_decision, p_checklist, app.ad_video_basis(av.id, v.stage), auth.uid())
  returning id into rid;
  perform app.ad_video_audit(av.workspace_id, av.id, 'ad_video_stage_review',
                             jsonb_build_object('stage', v.stage, 'version_no', v.version_no, 'decision', p_decision));
  return rid;
end $$;

-- 0·2단계 건너뛰기: skip 판 + skipped 확인을 한 번에. 앞 단계 조건은 승인과 같다
create or replace function public.skip_ad_video_stage(p_ad_video_id uuid, p_stage integer, p_reason text, p_base_version_no integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  av  public.ad_video_projects%rowtype;
  pl  jsonb;
  v   public.ad_video_stage_versions%rowtype;
begin
  av := app.lock_own_ad_video(p_ad_video_id, true);
  if p_stage is null or p_stage not in (0, 2) then
    raise exception 'VALIDATION: 건너뛸 수 있는 단계는 0(레퍼런스)·2(인물·제품)뿐입니다' using errcode = '22023';
  end if;
  perform app.ad_video_assert_previous(av.id, p_stage);
  pl := jsonb_build_object('reason', p_reason);
  perform app.ad_video_check_payload(av, p_stage, 'skip', pl);
  v := app.ad_video_add_version(av, p_stage, 'skip', pl, p_base_version_no, '{}');
  insert into public.ad_video_stage_reviews (workspace_id, ad_video_id, stage, stage_version_id, version_kind, decision, basis, actor_id)
  values (av.workspace_id, av.id, p_stage, v.id, 'skip', 'skipped', app.ad_video_basis(av.id, p_stage), auth.uid());
  perform app.ad_video_audit(av.workspace_id, av.id, 'ad_video_stage_skip', jsonb_build_object('stage', p_stage, 'version_no', v.version_no));
  return v.version_no;
end $$;

create or replace function public.archive_ad_video_project(p_ad_video_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  av public.ad_video_projects%rowtype;
begin
  av := app.lock_own_ad_video(p_ad_video_id, true);
  update public.ad_video_projects set status = 'archived', archived_at = now() where id = av.id;
  perform app.ad_video_audit(av.workspace_id, av.id, 'ad_video_archive', '{}'::jsonb);
end $$;

revoke execute on function public.create_ad_video_project(uuid, text) from public, anon;
revoke execute on function public.save_ad_video_stage(uuid, integer, text, jsonb, integer) from public, anon;
revoke execute on function public.review_ad_video_stage(uuid, text, jsonb) from public, anon;
revoke execute on function public.skip_ad_video_stage(uuid, integer, text, integer) from public, anon;
revoke execute on function public.archive_ad_video_project(uuid) from public, anon;
grant execute on function public.create_ad_video_project(uuid, text) to authenticated;
grant execute on function public.save_ad_video_stage(uuid, integer, text, jsonb, integer) to authenticated;
grant execute on function public.review_ad_video_stage(uuid, text, jsonb) to authenticated;
grant execute on function public.skip_ad_video_stage(uuid, integer, text, integer) to authenticated;
grant execute on function public.archive_ad_video_project(uuid) to authenticated;

-- ─────────────────────────────────────────────
-- 5) 진행 상태 view(호출자 권한, RLS 를 따른다)
-- ─────────────────────────────────────────────
create view public.ad_video_progress with (security_invoker = true) as
  select p.id as ad_video_id, p.workspace_id, p.project_id, t.*
    from public.ad_video_projects p
   cross join lateral app.ad_video_states(p.id) t;
revoke all on public.ad_video_progress from anon;
grant select on public.ad_video_progress to authenticated;
