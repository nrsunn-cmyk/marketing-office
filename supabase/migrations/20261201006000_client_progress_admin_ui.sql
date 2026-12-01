-- CLIENT-PROGRESS-01 관리자 화면 1안 보강(주인님 1안 확정 2026-12-01 13:10, AGY 인계서 Design/client-progress-20261201/CLIENT-PROGRESS-P3-HANDOFF.md 3절)
-- 004000·005000(Master 통합 후보 7725261 과 같음)은 바꾸지 않고, 관리자 화면에 필요한 것만 더한다.
--   1) 목록 검색: 접수번호·회사명·프로젝트명(글자 포함, 대소문자 무시. 특수 문자를 패턴으로 해석하지 않음), 항목마다 3일+ 정체 표시(stale)
--   2) 상세: 숨긴 자료·기록도 볼 수 있게(p_include_hidden), 숨김 표시와 단계 이력의 담당자(관리자 이메일)
--   3) 숨김 해제
--   4) 탭 배지용 진행 중 프로젝트 수(열람 기록 없이 — 탭을 옮길 때마다 기록이 쌓이지 않게, 상담 신규 건수와 같은 방식)

-- ─────────────────────────────────────────────
-- 1) 목록 + 검색
-- ─────────────────────────────────────────────
drop function public.admin_list_request_projects(text, text, uuid, integer);
create function public.admin_list_request_projects(
  p_stage text default null, p_kind text default null, p_inquiry_id uuid default null, p_limit integer default 100, p_query text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me  uuid := app.assert_admin();
  lim int := least(300, greatest(1, coalesce(p_limit, 100)));
  q   text := lower(nullif(btrim(coalesce(p_query, '')), ''));
  items jsonb;
  counts jsonb;
  stale int;
begin
  if q is not null and char_length(q) > 80 then
    raise exception 'VALIDATION: query: 검색어는 80자까지입니다' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(app.request_project_json(x.id)
           || jsonb_build_object('stale', x.stage not in ('completed', 'stopped') and x.stage_changed_at < now() - interval '3 days')
           order by x.stage_changed_at desc, x.id), '[]'::jsonb) into items
    from (select p.id, p.stage, p.stage_changed_at
            from app.request_projects p join public.public_inquiries i on i.id = p.inquiry_id
           where (p_stage is null or p.stage = p_stage) and (p_kind is null or p.kind = p_kind)
             and (p_inquiry_id is null or p.inquiry_id = p_inquiry_id)
             and (q is null or strpos(lower(i.ref_code), q) > 0 or strpos(lower(i.company_name), q) > 0 or strpos(lower(p.title), q) > 0)
           order by p.stage_changed_at desc, p.id limit lim) x;
  select coalesce(jsonb_object_agg(s.stage, s.n), '{}'::jsonb) into counts
    from (select p.stage, count(*)::int as n from app.request_projects p group by p.stage) s;
  select count(*)::int into stale from app.request_projects p
   where p.stage not in ('completed', 'stopped') and p.stage_changed_at < now() - interval '3 days';
  -- 검색어는 고객 이름일 수 있어 기록에는 있음 여부만 남긴다
  perform app.admin_log(me, 'admin_list_request_projects',
    jsonb_build_object('stage', p_stage, 'kind', p_kind, 'inquiry_id', p_inquiry_id, 'limit', lim, 'has_query', q is not null), jsonb_array_length(items));
  return jsonb_build_object('items', items, 'counts', counts, 'stale', stale);
end $$;
revoke execute on function public.admin_list_request_projects(text, text, uuid, integer, text) from public, anon;
grant execute on function public.admin_list_request_projects(text, text, uuid, integer, text) to authenticated;

-- ─────────────────────────────────────────────
-- 2) 상세 + 숨긴 것 보기 + 이력 담당자
-- ─────────────────────────────────────────────
drop function public.admin_get_request_project(uuid);
create function public.admin_get_request_project(p_id uuid, p_include_hidden boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me   uuid := app.assert_admin();
  base jsonb := app.request_project_json(p_id);
  inc  boolean := coalesce(p_include_hidden, false);
begin
  if base is null then
    raise exception 'NOT_FOUND: 신청 프로젝트를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  perform app.admin_log(me, 'admin_get_request_project', jsonb_build_object('id', p_id, 'include_hidden', inc), 1);
  return base || jsonb_build_object(
    'stage_log', (select coalesce(jsonb_agg(jsonb_build_object('from_stage', l.from_stage, 'to_stage', l.to_stage, 'note', l.note, 'changed_at', l.changed_at,
                                                               'changed_by_email', u.email) order by l.changed_at, l.id), '[]'::jsonb)
                    from app.request_project_stage_log l left join auth.users u on u.id = l.changed_by where l.project_id = p_id),
    'hidden_items', (select count(*) from app.request_project_items i where i.project_id = p_id and i.hidden_at is not null),
    'hidden_updates', (select count(*) from app.request_project_updates x where x.project_id = p_id and x.hidden_at is not null),
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', i.id, 'kind', i.kind, 'title', i.title, 'description', i.description, 'stage', i.stage, 'link_url', i.link_url,
                'file_name', i.file_name, 'file_mime', i.file_mime, 'file_bytes', i.file_bytes, 'has_file', i.file_key is not null,
                'doc_status', i.doc_status, 'client_visible', i.client_visible, 'hidden', i.hidden_at is not null,
                'revision', i.revision, 'created_at', i.created_at, 'updated_at', i.updated_at)
                order by i.created_at, i.id), '[]'::jsonb)
                from app.request_project_items i where i.project_id = p_id and (inc or i.hidden_at is null)),
    'updates', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', x.id, 'stage', x.stage, 'title', x.title, 'body', x.body, 'item_ids', to_jsonb(x.item_ids),
                'client_visible', x.client_visible, 'hidden', x.hidden_at is not null,
                'revision', x.revision, 'created_at', x.created_at, 'updated_at', x.updated_at)
                order by x.created_at desc, x.id), '[]'::jsonb)
                from app.request_project_updates x where x.project_id = p_id and (inc or x.hidden_at is null)));
end $$;
revoke execute on function public.admin_get_request_project(uuid, boolean) from public, anon;
grant execute on function public.admin_get_request_project(uuid, boolean) to authenticated;

-- ─────────────────────────────────────────────
-- 3) 숨김 해제(고객 공개는 꺼진 채로 돌아온다 — 다시 공개하려면 따로 체크)
-- ─────────────────────────────────────────────
create or replace function public.admin_unhide_request_project_record(p_type text, p_id uuid, p_expected_revision integer)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me  uuid := app.assert_admin();
  rev int;
  pid uuid;
begin
  if p_type = 'item' then
    select i.revision, i.project_id into rev, pid from app.request_project_items i where i.id = p_id and i.hidden_at is not null for update;
  elsif p_type = 'update' then
    select u.revision, u.project_id into rev, pid from app.request_project_updates u where u.id = p_id and u.hidden_at is not null for update;
  else
    raise exception 'VALIDATION: type: item 또는 update 입니다' using errcode = '22023';
  end if;
  if pid is null then
    raise exception 'NOT_FOUND: 숨긴 항목을 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if p_expected_revision is distinct from rev then
    raise exception 'CONFLICT: 다른 관리자가 먼저 고쳤습니다. 새로 고친 뒤 다시 시도해 주세요' using errcode = 'P0001';
  end if;
  if p_type = 'item' then
    update app.request_project_items i set hidden_at = null, revision = i.revision + 1, updated_at = now() where i.id = p_id;
  else
    update app.request_project_updates u set hidden_at = null, revision = u.revision + 1, updated_at = now() where u.id = p_id;
  end if;
  update app.request_projects p set updated_at = now() where p.id = pid;
  perform app.admin_log(me, 'admin_unhide_request_project_record', jsonb_build_object('type', p_type, 'id', p_id, 'project_id', pid), 1);
  return jsonb_build_object('id', p_id, 'hidden', false);
end $$;
revoke execute on function public.admin_unhide_request_project_record(text, uuid, integer) from public, anon;
grant execute on function public.admin_unhide_request_project_record(text, uuid, integer) to authenticated;

-- ─────────────────────────────────────────────
-- 4) 탭 배지: 진행 중(완료·진행 종료 아님) 프로젝트 수. 관리자만, 열람 기록 없음
-- ─────────────────────────────────────────────
create or replace function public.admin_request_project_open_count() returns integer
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_admin();
  return (select count(*)::int from app.request_projects p where p.stage not in ('completed', 'stopped'));
end $$;
revoke execute on function public.admin_request_project_open_count() from public, anon;
grant execute on function public.admin_request_project_open_count() to authenticated;
