-- CLIENT-PROGRESS-01 P1 (배포 번호: 처음 20261201001000 → 운영에 먼저 들어간 20261201003000 뒤로 번호만 바꿈, 내용 같음): 고객 신청 프로젝트 진행 관리(주인님 지시 2026-12-01)
-- 플랜: C:/nadaum/Plan/Claude-Backend-20261201/CLIENT-PROGRESS-PLAN-01.md
--
-- 원칙
--   1) 신청(공개 상담) 1건 → 고객이 고른 결과물(웹사이트·프로그램·앱·이미지·영상·음악…)마다 「신청 프로젝트」 1개.
--      접수되면 고른 서비스마다 자동으로 만든다. 관리자가 더하거나 이름·종류를 고칠 수 있다.
--   2) 프로젝트마다 7단계(접수→상담 중→견적 안내→계약→작업 중→검수·수정→완료) + 진행 종료(stopped).
--      관리자는 앞뒤 어느 단계로든 바꿀 수 있고, 바꿀 때마다 이력이 남는다.
--   3) 프로젝트별 자료함(필요 문서·이미지·작업 결과물·기타)과 중간 결과 기록. 각각 「고객 공개」 여부를 따로 둔다.
--   4) 고객은 접수번호 + 전화 뒤 4자리로 조회한다(가입 없음). 서버 서명이 있어야 받고(익명·로그인 모두, 상담 접수와 같다), 틀리면 잠근다
--      (접수번호+접속자 단위, 접수번호 전체 잠금은 성공한 적 있는 접속자 제외 — app.progress_lookup_gate).
--      고객 공개로 표시한 자료·기록만 돌려주고, 전화번호·요청 내용·내부 메모는 내지 않는다.
--   5) 새 표는 모두 RLS 켜고 권한 0. 읽기·쓰기는 아래 정의자 RPC 로만.
--   6) 상담을 지우면(개인정보 파기) 프로젝트·이력·자료·기록도 함께 지워진다(on delete cascade).
--   7) 기존 표·함수 변경은 두 가지뿐: 신청 서비스에 program·app·music 추가(허용 목록 넓히기), 서비스 이름 대응 함수 교체.

-- ─────────────────────────────────────────────
-- 0) 신청 서비스에 프로그램·앱·음악 추가(넓히기만 하므로 기존 행은 그대로 통과)
-- ─────────────────────────────────────────────
alter table public.public_inquiries drop constraint public_inquiries_services_check;
alter table public.public_inquiries add constraint public_inquiries_services_check check (
  cardinality(services) between 1 and 10
  and services <@ array['homepage', 'detail_page', 'short_video', 'logo', 'ad_image', 'sns_content', 'program', 'app', 'music', 'other']::text[]);

create or replace function app.public_inquiry_service_code(p_label text) returns text
language sql immutable set search_path = '' as $$
  select case p_label
    when '홈페이지 제작' then 'homepage'
    when '상세페이지 제작' then 'detail_page'
    when '쇼츠·릴스 영상' then 'short_video'
    when '로고 제작' then 'logo'
    when '광고·상품 이미지' then 'ad_image'
    when 'SNS 콘텐츠' then 'sns_content'
    when '프로그램 개발' then 'program'
    when '앱 개발' then 'app'
    when '음악 제작' then 'music'
    when '기타' then 'other'
  end
$$;
revoke execute on function app.public_inquiry_service_code(text) from public, anon, authenticated;

create or replace function app.public_inquiry_service_label(p_code text) returns text
language sql immutable set search_path = '' as $$
  select case p_code
    when 'homepage' then '홈페이지 제작'
    when 'detail_page' then '상세페이지 제작'
    when 'short_video' then '쇼츠·릴스 영상'
    when 'logo' then '로고 제작'
    when 'ad_image' then '광고·상품 이미지'
    when 'sns_content' then 'SNS 콘텐츠'
    when 'program' then '프로그램 개발'
    when 'app' then '앱 개발'
    when 'music' then '음악 제작'
    when 'other' then '기타'
    else p_code
  end
$$;
revoke execute on function app.public_inquiry_service_label(text) from public, anon, authenticated;

-- 서비스 코드 → 프로젝트 종류
create or replace function app.request_project_kind_of(p_service text) returns text
language sql immutable set search_path = '' as $$
  select case p_service
    when 'homepage' then 'website'
    when 'detail_page' then 'image'
    when 'logo' then 'image'
    when 'ad_image' then 'image'
    when 'short_video' then 'video'
    when 'sns_content' then 'sns'
    when 'program' then 'program'
    when 'app' then 'app'
    when 'music' then 'music'
    else 'other'
  end
$$;
revoke execute on function app.request_project_kind_of(text) from public, anon, authenticated;

-- 단계 순서(1~7, 진행 종료 0)
create or replace function app.request_stage_rank(p_stage text) returns int
language sql immutable set search_path = '' as $$
  select case p_stage
    when 'received' then 1 when 'consulting' then 2 when 'quoted' then 3 when 'contracted' then 4
    when 'in_progress' then 5 when 'review' then 6 when 'completed' then 7 when 'stopped' then 0
  end
$$;
revoke execute on function app.request_stage_rank(text) from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 1) 표
-- ─────────────────────────────────────────────
create table app.request_projects (
  id               uuid primary key default gen_random_uuid(),
  inquiry_id       uuid not null references public.public_inquiries (id) on delete cascade,
  kind             text not null check (kind in ('website', 'program', 'app', 'image', 'video', 'music', 'sns', 'other')),
  title            text not null check (char_length(btrim(title)) between 1 and 80),
  source_service   text,
  stage            text not null default 'received'
                   check (stage in ('received', 'consulting', 'quoted', 'contracted', 'in_progress', 'review', 'completed', 'stopped')),
  stage_changed_at timestamptz not null default now(),
  stage_changed_by uuid references auth.users (id) on delete set null,
  sort_order       integer not null default 0,
  revision         integer not null default 1,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (inquiry_id, source_service)
);
create index request_projects_inquiry_idx on app.request_projects (inquiry_id, sort_order, created_at);
create index request_projects_stage_idx on app.request_projects (stage, stage_changed_at desc);

create table app.request_project_stage_log (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references app.request_projects (id) on delete cascade,
  from_stage  text,
  to_stage    text not null,
  note        text check (note is null or char_length(note) <= 500),
  changed_by  uuid references auth.users (id) on delete set null,
  changed_at  timestamptz not null default now()
);
create index request_project_stage_log_idx on app.request_project_stage_log (project_id, changed_at);

create table app.request_project_items (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references app.request_projects (id) on delete cascade,
  kind           text not null check (kind in ('required_doc', 'image', 'deliverable', 'other')),
  title          text not null check (char_length(btrim(title)) between 1 and 120),
  description    text check (description is null or char_length(description) <= 2000),
  stage          text check (stage is null or stage in ('received', 'consulting', 'quoted', 'contracted', 'in_progress', 'review', 'completed')),
  link_url       text check (link_url is null or (char_length(link_url) <= 2000 and link_url ~* '^https://[^[:space:]]+$')),
  -- 파일(P5 에서 R2 올리기로 채운다)
  file_key       text check (file_key is null or char_length(file_key) <= 500),
  file_name      text check (file_name is null or char_length(file_name) <= 200),
  file_mime      text check (file_mime is null or char_length(file_mime) <= 100),
  file_bytes     bigint check (file_bytes is null or file_bytes >= 0),
  file_sha256    text check (file_sha256 is null or file_sha256 ~ '^[0-9a-f]{64}$'),
  doc_status     text check (doc_status is null or doc_status in ('requested', 'received', 'checked')),
  client_visible boolean not null default false,
  hidden_at      timestamptz,
  revision       integer not null default 1,
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  -- 필요 문서만 요청·받음·확인 상태를 가진다
  check ((kind = 'required_doc') = (doc_status is not null)),
  -- 링크와 파일은 둘 중 하나만
  check (link_url is null or file_key is null)
);
create index request_project_items_idx on app.request_project_items (project_id, created_at);

create table app.request_project_updates (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references app.request_projects (id) on delete cascade,
  stage          text not null check (stage in ('received', 'consulting', 'quoted', 'contracted', 'in_progress', 'review', 'completed')),
  title          text not null check (char_length(btrim(title)) between 1 and 120),
  body           text check (body is null or char_length(body) <= 4000),
  item_ids       uuid[] not null default '{}' check (cardinality(item_ids) <= 20),
  client_visible boolean not null default false,
  hidden_at      timestamptz,
  revision       integer not null default 1,
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index request_project_updates_idx on app.request_project_updates (project_id, created_at);

-- 고객 조회 시도(실패 잠금용). 하루 지난 줄은 조회 함수가 지운다
create table app.progress_lookup_attempts (
  id          bigint generated always as identity primary key,
  ref_code    text not null check (char_length(ref_code) <= 40),
  client_hash text not null check (client_hash ~ '^[0-9a-f]{64}$'),
  ok          boolean not null,
  at          timestamptz not null default now()
);
create index progress_lookup_attempts_ref_idx on app.progress_lookup_attempts (ref_code, at);
create index progress_lookup_attempts_client_idx on app.progress_lookup_attempts (client_hash, at);
create index progress_lookup_attempts_at_idx on app.progress_lookup_attempts (at);

do $$
declare t text;
begin
  foreach t in array array['request_projects', 'request_project_stage_log', 'request_project_items', 'request_project_updates', 'progress_lookup_attempts'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- 실패 잠금 숫자(한 곳). Tester QA-CLIENT-PROGRESS-P4-01 ②: 접수번호만 아는 남이 일부러 틀려 고객 조회를 막지 못하게 접수번호+접속자 단위로 잠근다
create or replace function app.progress_lookup_limit(p_name text) returns int
language sql immutable set search_path = '' as $$
  select case p_name
    when 'per_ref_client_10min' then 5  -- 같은 접수번호·같은 접속자가 10분에 5번 틀리면 그 접속자만 잠금
    when 'per_client_10min' then 10     -- 같은 접속자가(접수번호 상관없이) 10분에 10번 틀리면 잠금
    when 'per_ref_hour' then 20         -- 한 접수번호에 1시간 20번 틀리면 잠금(이 번호로 조회에 성공한 적 있는 접속자는 제외)
    when 'global_hour' then 300         -- 전체 실패가 시간당 300번이면 잠금
  end
$$;
revoke execute on function app.progress_lookup_limit(text) from public, anon, authenticated;

-- 잠금 판정(고객 조회·파일 받기 공용). 'OK' 또는 'RATE_LIMITED'.
-- 같은 접속자·같은 접수번호는 한 줄로 세운다(동시 요청으로 넘지 못하게, 순서: 접속자 → 접수번호).
-- 실패 기록은 하루, 성공 기록은 30일 둔다(성공한 접속자를 접수번호 잠금에서 빼려고).
create or replace function app.progress_lookup_gate(p_ref text, p_client text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  perform pg_advisory_xact_lock(hashtext('progress_lookup_client:' || p_client));
  perform pg_advisory_xact_lock(hashtext('progress_lookup_ref:' || p_ref));
  delete from app.progress_lookup_attempts a where (not a.ok and a.at < now() - interval '1 day') or a.at < now() - interval '30 days';
  select count(*) into n from app.progress_lookup_attempts a
   where a.ref_code = p_ref and a.client_hash = p_client and not a.ok and a.at > now() - interval '10 minutes';
  if n >= app.progress_lookup_limit('per_ref_client_10min') then
    return 'RATE_LIMITED';
  end if;
  select count(*) into n from app.progress_lookup_attempts a where a.client_hash = p_client and not a.ok and a.at > now() - interval '10 minutes';
  if n >= app.progress_lookup_limit('per_client_10min') then
    return 'RATE_LIMITED';
  end if;
  select count(*) into n from app.progress_lookup_attempts a where a.ref_code = p_ref and not a.ok and a.at > now() - interval '1 hour';
  if n >= app.progress_lookup_limit('per_ref_hour')
     and not exists (select 1 from app.progress_lookup_attempts a where a.ref_code = p_ref and a.client_hash = p_client and a.ok) then
    return 'RATE_LIMITED';
  end if;
  select count(*) into n from app.progress_lookup_attempts a where not a.ok and a.at > now() - interval '1 hour';
  if n >= app.progress_lookup_limit('global_hour') then
    return 'RATE_LIMITED';
  end if;
  return 'OK';
end $$;
revoke execute on function app.progress_lookup_gate(text, text) from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 2) 상담 상태 ↔ 프로젝트 단계 맞춤
--    프로젝트 → 상담: 진행 중 프로젝트의 가장 앞선 단계로 상담 상태를 정한다
--      (1 → new, 2 → contacted, 3 이상 → quoted, 모두 종료이거나 모두 완료 → closed)
--    상담 → 프로젝트: 관리자가 기존 화면에서 상담 상태를 바꾸면, 계약 전(1~3단계) 프로젝트만 따라간다
--    서로 부르며 되풀이되지 않게 트랜잭션 안 표시(app.request_sync)를 둔다
-- ─────────────────────────────────────────────
create or replace function app.request_sync_inquiry_status(p_inquiry_id uuid, p_by uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  mx   int;
  open_n int;
  done_n int;
  want text;
  cur  text;
begin
  select max(app.request_stage_rank(p.stage)) filter (where p.stage <> 'stopped'),
         count(*) filter (where p.stage not in ('stopped', 'completed')),
         count(*) filter (where p.stage = 'completed')
    into mx, open_n, done_n
    from app.request_projects p where p.inquiry_id = p_inquiry_id;
  if mx is null and done_n = 0 then
    -- 프로젝트가 없거나 모두 진행 종료
    want := case when exists (select 1 from app.request_projects p where p.inquiry_id = p_inquiry_id) then 'closed' end;
  elsif open_n = 0 then
    want := 'closed';
  else
    want := case when mx <= 1 then 'new' when mx = 2 then 'contacted' else 'quoted' end;
  end if;
  if want is null then
    return;
  end if;
  select q.status into cur from public.public_inquiries q where q.id = p_inquiry_id;
  if cur is distinct from want then
    perform set_config('app.request_sync', '1', true);
    update public.public_inquiries q
       set status = want, status_changed_at = now(), status_changed_by = p_by, updated_at = now()
     where q.id = p_inquiry_id;
    perform set_config('app.request_sync', '', true);
  end if;
end $$;
revoke execute on function app.request_sync_inquiry_status(uuid, uuid) from public, anon, authenticated;

create or replace function app.request_follow_inquiry_status() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  want text := case new.status when 'new' then 'received' when 'contacted' then 'consulting' when 'quoted' then 'quoted' when 'closed' then 'stopped' end;
  r record;
begin
  if coalesce(current_setting('app.request_sync', true), '') = '1' or want is null then
    return new;
  end if;
  for r in
    select p.id, p.stage from app.request_projects p
     where p.inquiry_id = new.id and p.stage in ('received', 'consulting', 'quoted') and p.stage <> want
     for update
  loop
    update app.request_projects p
       set stage = want, stage_changed_at = now(), stage_changed_by = new.status_changed_by, revision = p.revision + 1, updated_at = now()
     where p.id = r.id;
    insert into app.request_project_stage_log (project_id, from_stage, to_stage, note, changed_by)
    values (r.id, r.stage, want, '상담 상태 변경에 따라 맞춤', new.status_changed_by);
  end loop;
  return new;
end $$;
revoke execute on function app.request_follow_inquiry_status() from public, anon, authenticated;

create trigger request_follow_inquiry_status
  after update of status on public.public_inquiries
  for each row when (old.status is distinct from new.status)
  execute function app.request_follow_inquiry_status();

-- ─────────────────────────────────────────────
-- 3) 접수되면 서비스마다 프로젝트 자동 생성
-- ─────────────────────────────────────────────
create or replace function app.request_projects_from_inquiry() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into app.request_projects (inquiry_id, kind, title, source_service, sort_order, stage_changed_at, created_at, updated_at)
  select new.id, app.request_project_kind_of(s.code),
         left(case when s.code = 'other' and new.other_service is not null then '기타: ' || new.other_service
                   else app.public_inquiry_service_label(s.code) end, 80),
         s.code, s.o::int, new.created_at, new.created_at, new.created_at
    from (select x.code, min(x.o) as o from unnest(new.services) with ordinality as x(code, o) group by x.code) s;
  insert into app.request_project_stage_log (project_id, from_stage, to_stage, note, changed_at)
  select p.id, null, 'received', '신청 접수', new.created_at from app.request_projects p where p.inquiry_id = new.id;
  return new;
end $$;
revoke execute on function app.request_projects_from_inquiry() from public, anon, authenticated;

create trigger request_projects_from_inquiry
  after insert on public.public_inquiries
  for each row execute function app.request_projects_from_inquiry();

-- 이미 있는 상담 채우기(상담 상태 → 단계: new→접수, contacted→상담 중, quoted→견적 안내, closed→진행 종료)
insert into app.request_projects (inquiry_id, kind, title, source_service, sort_order, stage, stage_changed_at, created_at, updated_at)
select q.id, app.request_project_kind_of(s.code),
       left(case when s.code = 'other' and q.other_service is not null then '기타: ' || q.other_service
                 else app.public_inquiry_service_label(s.code) end, 80),
       s.code, s.o::int,
       case q.status when 'new' then 'received' when 'contacted' then 'consulting' when 'quoted' then 'quoted' else 'stopped' end,
       coalesce(q.status_changed_at, q.created_at), q.created_at, now()
  from public.public_inquiries q
 cross join lateral (select x.code, min(x.o) as o from unnest(q.services) with ordinality as x(code, o) group by x.code) s;
insert into app.request_project_stage_log (project_id, from_stage, to_stage, note, changed_at)
select p.id, null, p.stage, '기존 상담에서 옮김', p.stage_changed_at from app.request_projects p;

-- ─────────────────────────────────────────────
-- 4) 관리자 RPC(관리자가 아니면 FORBIDDEN, 바꿀 때마다 admin_access_log 1행 — 개인정보 없이)
-- ─────────────────────────────────────────────
create or replace function app.request_project_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'inquiry_id', p.inquiry_id, 'ref_code', q.ref_code, 'company_name', q.company_name,
    'kind', p.kind, 'title', p.title, 'source_service', p.source_service, 'stage', p.stage,
    'stage_changed_at', p.stage_changed_at, 'sort_order', p.sort_order, 'revision', p.revision,
    'created_at', p.created_at, 'updated_at', p.updated_at,
    'docs_total', (select count(*) from app.request_project_items i where i.project_id = p.id and i.hidden_at is null and i.kind = 'required_doc'),
    'docs_received', (select count(*) from app.request_project_items i where i.project_id = p.id and i.hidden_at is null and i.kind = 'required_doc' and i.doc_status in ('received', 'checked')),
    'items_total', (select count(*) from app.request_project_items i where i.project_id = p.id and i.hidden_at is null))
  from app.request_projects p join public.public_inquiries q on q.id = p.inquiry_id
  where p.id = p_id
$$;
revoke execute on function app.request_project_json(uuid) from public, anon, authenticated;

-- 목록 + 단계별 건수. 거르기: 단계·종류·신청(상담) id
create or replace function public.admin_list_request_projects(
  p_stage text default null, p_kind text default null, p_inquiry_id uuid default null, p_limit integer default 100)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me  uuid := app.assert_admin();
  lim int := least(300, greatest(1, coalesce(p_limit, 100)));
  items jsonb;
  counts jsonb;
  stale int;
begin
  select coalesce(jsonb_agg(app.request_project_json(x.id) order by x.stage_changed_at desc, x.id), '[]'::jsonb) into items
    from (select p.id, p.stage_changed_at from app.request_projects p
           where (p_stage is null or p.stage = p_stage) and (p_kind is null or p.kind = p_kind)
             and (p_inquiry_id is null or p.inquiry_id = p_inquiry_id)
           order by p.stage_changed_at desc, p.id limit lim) x;
  select coalesce(jsonb_object_agg(s.stage, s.n), '{}'::jsonb) into counts
    from (select p.stage, count(*)::int as n from app.request_projects p group by p.stage) s;
  select count(*)::int into stale from app.request_projects p
   where p.stage not in ('completed', 'stopped') and p.stage_changed_at < now() - interval '3 days';
  perform app.admin_log(me, 'admin_list_request_projects',
    jsonb_build_object('stage', p_stage, 'kind', p_kind, 'inquiry_id', p_inquiry_id, 'limit', lim), jsonb_array_length(items));
  return jsonb_build_object('items', items, 'counts', counts, 'stale', stale);
end $$;
revoke execute on function public.admin_list_request_projects(text, text, uuid, integer) from public, anon;
grant execute on function public.admin_list_request_projects(text, text, uuid, integer) to authenticated;

-- 한 프로젝트: 기본 정보 + 단계 이력 + 자료함(숨긴 것 제외) + 중간 결과 기록(숨긴 것 제외)
create or replace function public.admin_get_request_project(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  base jsonb := app.request_project_json(p_id);
begin
  if base is null then
    raise exception 'NOT_FOUND: 신청 프로젝트를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  perform app.admin_log(me, 'admin_get_request_project', jsonb_build_object('id', p_id), 1);
  return base || jsonb_build_object(
    'stage_log', (select coalesce(jsonb_agg(jsonb_build_object('from_stage', l.from_stage, 'to_stage', l.to_stage, 'note', l.note, 'changed_at', l.changed_at) order by l.changed_at, l.id), '[]'::jsonb)
                    from app.request_project_stage_log l where l.project_id = p_id),
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', i.id, 'kind', i.kind, 'title', i.title, 'description', i.description, 'stage', i.stage, 'link_url', i.link_url,
                'file_name', i.file_name, 'file_mime', i.file_mime, 'file_bytes', i.file_bytes, 'has_file', i.file_key is not null,
                'doc_status', i.doc_status, 'client_visible', i.client_visible, 'revision', i.revision, 'created_at', i.created_at, 'updated_at', i.updated_at)
                order by i.created_at, i.id), '[]'::jsonb)
                from app.request_project_items i where i.project_id = p_id and i.hidden_at is null),
    'updates', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', u.id, 'stage', u.stage, 'title', u.title, 'body', u.body, 'item_ids', to_jsonb(u.item_ids),
                'client_visible', u.client_visible, 'revision', u.revision, 'created_at', u.created_at, 'updated_at', u.updated_at)
                order by u.created_at desc, u.id), '[]'::jsonb)
                from app.request_project_updates u where u.project_id = p_id and u.hidden_at is null));
end $$;
revoke execute on function public.admin_get_request_project(uuid) from public, anon;
grant execute on function public.admin_get_request_project(uuid) to authenticated;

-- 프로젝트 더하기(같은 종류 2개 등)·이름·종류 고치기. p_id 가 null 이면 더하기
create or replace function public.admin_save_request_project(
  p_id uuid, p_inquiry_id uuid, p_kind text, p_title text, p_expected_revision integer default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me  uuid := app.assert_admin();
  t   text := nullif(btrim(coalesce(p_title, '')), '');
  cur app.request_projects;
  new_id uuid;
begin
  if p_kind is null or p_kind not in ('website', 'program', 'app', 'image', 'video', 'music', 'sns', 'other') then
    raise exception 'VALIDATION: kind: 알 수 없는 프로젝트 종류입니다' using errcode = '22023';
  end if;
  if t is null or char_length(t) > 80 then
    raise exception 'VALIDATION: title: 프로젝트 이름은 1~80자입니다' using errcode = '22023';
  end if;
  if p_id is null then
    if not exists (select 1 from public.public_inquiries q where q.id = p_inquiry_id) then
      raise exception 'NOT_FOUND: 신청을 찾을 수 없습니다' using errcode = 'P0002';
    end if;
    if (select count(*) from app.request_projects p where p.inquiry_id = p_inquiry_id) >= 30 then
      raise exception 'VALIDATION: 한 신청의 프로젝트는 30개까지입니다' using errcode = '22023';
    end if;
    insert into app.request_projects (inquiry_id, kind, title, sort_order, stage_changed_by)
    values (p_inquiry_id, p_kind, t,
            coalesce((select max(p.sort_order) + 1 from app.request_projects p where p.inquiry_id = p_inquiry_id), 1), me)
    returning id into new_id;
    insert into app.request_project_stage_log (project_id, from_stage, to_stage, note, changed_by)
    values (new_id, null, 'received', '관리자가 더함', me);
    perform app.request_sync_inquiry_status(p_inquiry_id, me);
    perform app.admin_log(me, 'admin_save_request_project', jsonb_build_object('id', new_id, 'inquiry_id', p_inquiry_id, 'created', true), 1);
    return app.request_project_json(new_id);
  end if;
  select * into cur from app.request_projects p where p.id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND: 신청 프로젝트를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if p_expected_revision is distinct from cur.revision then
    raise exception 'CONFLICT: 다른 관리자가 먼저 고쳤습니다. 새로 고친 뒤 다시 시도해 주세요' using errcode = 'P0001';
  end if;
  update app.request_projects p set kind = p_kind, title = t, revision = p.revision + 1, updated_at = now() where p.id = p_id;
  perform app.admin_log(me, 'admin_save_request_project', jsonb_build_object('id', p_id, 'created', false), 1);
  return app.request_project_json(p_id);
end $$;
revoke execute on function public.admin_save_request_project(uuid, uuid, text, text, integer) from public, anon;
grant execute on function public.admin_save_request_project(uuid, uuid, text, text, integer) to authenticated;

-- 현재 단계 등록·수정(앞뒤 어느 단계로든). 이력 1줄 + 상담 상태 맞춤
create or replace function public.admin_set_request_project_stage(
  p_id uuid, p_stage text, p_note text default null, p_expected_revision integer default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me  uuid := app.assert_admin();
  cur app.request_projects;
  n   text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if p_stage is null or app.request_stage_rank(p_stage) is null then
    raise exception 'VALIDATION: stage: 알 수 없는 단계입니다' using errcode = '22023';
  end if;
  if n is not null and char_length(n) > 500 then
    raise exception 'VALIDATION: note: 메모는 500자까지입니다' using errcode = '22023';
  end if;
  select * into cur from app.request_projects p where p.id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND: 신청 프로젝트를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if p_expected_revision is distinct from cur.revision then
    raise exception 'CONFLICT: 다른 관리자가 먼저 고쳤습니다. 새로 고친 뒤 다시 시도해 주세요' using errcode = 'P0001';
  end if;
  if cur.stage <> p_stage then
    update app.request_projects p
       set stage = p_stage, stage_changed_at = now(), stage_changed_by = me, revision = p.revision + 1, updated_at = now()
     where p.id = p_id;
    insert into app.request_project_stage_log (project_id, from_stage, to_stage, note, changed_by)
    values (p_id, cur.stage, p_stage, n, me);
    perform app.request_sync_inquiry_status(cur.inquiry_id, me);
  end if;
  perform app.admin_log(me, 'admin_set_request_project_stage', jsonb_build_object('id', p_id, 'from', cur.stage, 'to', p_stage), 1);
  return app.request_project_json(p_id);
end $$;
revoke execute on function public.admin_set_request_project_stage(uuid, text, text, integer) from public, anon;
grant execute on function public.admin_set_request_project_stage(uuid, text, text, integer) to authenticated;

-- 자료함 저장(p_item_id null 이면 새로). p_data: kind, title, description, stage, link_url, doc_status, client_visible
create or replace function public.admin_save_request_project_item(
  p_project_id uuid, p_item_id uuid, p_data jsonb, p_expected_revision integer default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me    uuid := app.assert_admin();
  d     jsonb := coalesce(p_data, '{}'::jsonb);
  k     text := d ->> 'kind';
  t     text := nullif(btrim(coalesce(d ->> 'title', '')), '');
  descr text := nullif(btrim(coalesce(d ->> 'description', '')), '');
  st    text := nullif(d ->> 'stage', '');
  url   text := nullif(btrim(coalesce(d ->> 'link_url', '')), '');
  ds    text := nullif(d ->> 'doc_status', '');
  vis   boolean := coalesce((d ->> 'client_visible')::boolean, false);
  cur   app.request_project_items;
  rid   uuid;
begin
  if k is null or k not in ('required_doc', 'image', 'deliverable', 'other') then
    raise exception 'VALIDATION: kind: 알 수 없는 자료 종류입니다' using errcode = '22023';
  end if;
  if t is null or char_length(t) > 120 then
    raise exception 'VALIDATION: title: 자료 이름은 1~120자입니다' using errcode = '22023';
  end if;
  if descr is not null and char_length(descr) > 2000 then
    raise exception 'VALIDATION: description: 설명은 2000자까지입니다' using errcode = '22023';
  end if;
  if st is not null and (app.request_stage_rank(st) is null or st = 'stopped') then
    raise exception 'VALIDATION: stage: 알 수 없는 단계입니다' using errcode = '22023';
  end if;
  if url is not null and (char_length(url) > 2000 or url !~* '^https://[^[:space:]]+$') then
    raise exception 'VALIDATION: link_url: 링크는 https:// 로 시작해야 합니다' using errcode = '22023';
  end if;
  if k = 'required_doc' then
    ds := coalesce(ds, 'requested');
    if ds not in ('requested', 'received', 'checked') then
      raise exception 'VALIDATION: doc_status: 알 수 없는 문서 상태입니다' using errcode = '22023';
    end if;
  else
    ds := null;
  end if;
  if p_item_id is null then
    if not exists (select 1 from app.request_projects p where p.id = p_project_id) then
      raise exception 'NOT_FOUND: 신청 프로젝트를 찾을 수 없습니다' using errcode = 'P0002';
    end if;
    if (select count(*) from app.request_project_items i where i.project_id = p_project_id) >= 200 then
      raise exception 'VALIDATION: 한 프로젝트의 자료는 200개까지입니다' using errcode = '22023';
    end if;
    insert into app.request_project_items (project_id, kind, title, description, stage, link_url, doc_status, client_visible, created_by)
    values (p_project_id, k, t, descr, st, url, ds, vis, me) returning id into rid;
  else
    select * into cur from app.request_project_items i where i.id = p_item_id and i.project_id = p_project_id and i.hidden_at is null for update;
    if not found then
      raise exception 'NOT_FOUND: 자료를 찾을 수 없습니다' using errcode = 'P0002';
    end if;
    if p_expected_revision is distinct from cur.revision then
      raise exception 'CONFLICT: 다른 관리자가 먼저 고쳤습니다. 새로 고친 뒤 다시 시도해 주세요' using errcode = 'P0001';
    end if;
    if url is not null and cur.file_key is not null then
      raise exception 'VALIDATION: link_url: 파일이 있는 자료에는 링크를 함께 둘 수 없습니다' using errcode = '22023';
    end if;
    update app.request_project_items i
       set kind = k, title = t, description = descr, stage = st, link_url = url, doc_status = ds, client_visible = vis,
           revision = i.revision + 1, updated_at = now()
     where i.id = p_item_id;
    rid := p_item_id;
  end if;
  update app.request_projects p set updated_at = now() where p.id = p_project_id;
  perform app.admin_log(me, 'admin_save_request_project_item',
    jsonb_build_object('project_id', p_project_id, 'id', rid, 'created', p_item_id is null, 'kind', k, 'client_visible', vis), 1);
  return (select jsonb_build_object('id', i.id, 'revision', i.revision, 'doc_status', i.doc_status, 'client_visible', i.client_visible)
            from app.request_project_items i where i.id = rid);
end $$;
revoke execute on function public.admin_save_request_project_item(uuid, uuid, jsonb, integer) from public, anon;
grant execute on function public.admin_save_request_project_item(uuid, uuid, jsonb, integer) to authenticated;

-- 중간 결과 기록 저장(p_update_id null 이면 새로). p_data: stage, title, body, item_ids(같은 프로젝트 자료만), client_visible
create or replace function public.admin_save_request_project_update(
  p_project_id uuid, p_update_id uuid, p_data jsonb, p_expected_revision integer default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me   uuid := app.assert_admin();
  d    jsonb := coalesce(p_data, '{}'::jsonb);
  st   text := nullif(d ->> 'stage', '');
  t    text := nullif(btrim(coalesce(d ->> 'title', '')), '');
  b    text := nullif(btrim(coalesce(d ->> 'body', '')), '');
  ids  uuid[];
  vis  boolean := coalesce((d ->> 'client_visible')::boolean, false);
  cur  app.request_project_updates;
  rid  uuid;
begin
  if st is null or app.request_stage_rank(st) is null or st = 'stopped' then
    raise exception 'VALIDATION: stage: 알 수 없는 단계입니다' using errcode = '22023';
  end if;
  if t is null or char_length(t) > 120 then
    raise exception 'VALIDATION: title: 제목은 1~120자입니다' using errcode = '22023';
  end if;
  if b is not null and char_length(b) > 4000 then
    raise exception 'VALIDATION: body: 내용은 4000자까지입니다' using errcode = '22023';
  end if;
  if jsonb_typeof(d -> 'item_ids') = 'array' then
    select coalesce(array_agg(distinct x::uuid), '{}') into ids from jsonb_array_elements_text(d -> 'item_ids') x;
  else
    ids := '{}';
  end if;
  if cardinality(ids) > 20 then
    raise exception 'VALIDATION: item_ids: 붙일 수 있는 자료는 20개까지입니다' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(ids) x
              where not exists (select 1 from app.request_project_items i where i.id = x and i.project_id = p_project_id and i.hidden_at is null)) then
    raise exception 'VALIDATION: item_ids: 이 프로젝트의 자료만 붙일 수 있습니다' using errcode = '22023';
  end if;
  if p_update_id is null then
    if not exists (select 1 from app.request_projects p where p.id = p_project_id) then
      raise exception 'NOT_FOUND: 신청 프로젝트를 찾을 수 없습니다' using errcode = 'P0002';
    end if;
    if (select count(*) from app.request_project_updates u where u.project_id = p_project_id) >= 500 then
      raise exception 'VALIDATION: 한 프로젝트의 기록은 500개까지입니다' using errcode = '22023';
    end if;
    insert into app.request_project_updates (project_id, stage, title, body, item_ids, client_visible, created_by)
    values (p_project_id, st, t, b, ids, vis, me) returning id into rid;
  else
    select * into cur from app.request_project_updates u where u.id = p_update_id and u.project_id = p_project_id and u.hidden_at is null for update;
    if not found then
      raise exception 'NOT_FOUND: 기록을 찾을 수 없습니다' using errcode = 'P0002';
    end if;
    if p_expected_revision is distinct from cur.revision then
      raise exception 'CONFLICT: 다른 관리자가 먼저 고쳤습니다. 새로 고친 뒤 다시 시도해 주세요' using errcode = 'P0001';
    end if;
    update app.request_project_updates u
       set stage = st, title = t, body = b, item_ids = ids, client_visible = vis, revision = u.revision + 1, updated_at = now()
     where u.id = p_update_id;
    rid := p_update_id;
  end if;
  update app.request_projects p set updated_at = now() where p.id = p_project_id;
  perform app.admin_log(me, 'admin_save_request_project_update',
    jsonb_build_object('project_id', p_project_id, 'id', rid, 'created', p_update_id is null, 'client_visible', vis), 1);
  return (select jsonb_build_object('id', u.id, 'revision', u.revision, 'client_visible', u.client_visible)
            from app.request_project_updates u where u.id = rid);
end $$;
revoke execute on function public.admin_save_request_project_update(uuid, uuid, jsonb, integer) from public, anon;
grant execute on function public.admin_save_request_project_update(uuid, uuid, jsonb, integer) to authenticated;

-- 자료·기록 숨기기(지우지 않고 숨김. 고객에게도 안 보인다). p_type: item | update
create or replace function public.admin_hide_request_project_record(p_type text, p_id uuid, p_expected_revision integer)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me  uuid := app.assert_admin();
  rev int;
  pid uuid;
begin
  if p_type = 'item' then
    select i.revision, i.project_id into rev, pid from app.request_project_items i where i.id = p_id and i.hidden_at is null for update;
  elsif p_type = 'update' then
    select u.revision, u.project_id into rev, pid from app.request_project_updates u where u.id = p_id and u.hidden_at is null for update;
  else
    raise exception 'VALIDATION: type: item 또는 update 입니다' using errcode = '22023';
  end if;
  if pid is null then
    raise exception 'NOT_FOUND: 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if p_expected_revision is distinct from rev then
    raise exception 'CONFLICT: 다른 관리자가 먼저 고쳤습니다. 새로 고친 뒤 다시 시도해 주세요' using errcode = 'P0001';
  end if;
  if p_type = 'item' then
    update app.request_project_items i set hidden_at = now(), client_visible = false, revision = i.revision + 1, updated_at = now() where i.id = p_id;
    -- 숨긴 자료는 기록에 붙은 목록에서도 뺀다
    update app.request_project_updates u set item_ids = array_remove(u.item_ids, p_id), updated_at = now()
     where u.project_id = pid and p_id = any (u.item_ids);
  else
    update app.request_project_updates u set hidden_at = now(), client_visible = false, revision = u.revision + 1, updated_at = now() where u.id = p_id;
  end if;
  update app.request_projects p set updated_at = now() where p.id = pid;
  perform app.admin_log(me, 'admin_hide_request_project_record', jsonb_build_object('type', p_type, 'id', p_id, 'project_id', pid), 1);
  return jsonb_build_object('id', p_id, 'hidden', true);
end $$;
revoke execute on function public.admin_hide_request_project_record(text, uuid, integer) from public, anon;
grant execute on function public.admin_hide_request_project_record(text, uuid, integer) to authenticated;

-- ─────────────────────────────────────────────
-- 5) 고객 조회(익명). 서버 서명 = HMAC(상담 서명 키, 'public_progress_lookup|' || 서명시각 || '|' || 일회용번호 || '|' || client_hash || '|' || 접수번호 || '|' || 뒤4자리)
--    틀려도 예외를 내지 않고 {ok:false} 를 돌려준다(그래야 실패 기록이 남아 잠금이 된다).
--    틀린 이유(번호 없음·전화 불일치)는 구분하지 않는다.
-- ─────────────────────────────────────────────
create or replace function public.public_lookup_progress(
  p_ref_code text, p_phone_last4 text, p_client_hash text, p_signed_at bigint, p_nonce uuid, p_signature text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  secret text;
  now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  rc     text := upper(btrim(coalesce(p_ref_code, '')));
  l4     text := btrim(coalesce(p_phone_last4, ''));
  q      public.public_inquiries;
  n      int;
begin
  select s.value into secret from app.server_secrets s where s.name = 'public_inquiry_signing';
  if secret is null then
    raise exception 'NOT_CONFIGURED: 서명 키가 DB 에 없습니다' using errcode = 'P0001';
  end if;
  if p_client_hash is null or p_signed_at is null or p_nonce is null or p_signature is null or p_ref_code is null or p_phone_last4 is null
     or lower(p_signature) <> app.hmac_sha256(convert_to(secret, 'UTF8'),
          convert_to('public_progress_lookup|' || p_signed_at || '|' || p_nonce || '|' || p_client_hash || '|' || p_ref_code || '|' || p_phone_last4, 'UTF8')) then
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

  -- 같은 접수번호·접속자는 한 줄로 세운다(동시 요청으로 잠금을 넘지 못하게). 순서: 접속자 → 접수번호
  if app.progress_lookup_gate(rc, p_client_hash) <> 'OK' then
    return jsonb_build_object('ok', false, 'error', 'RATE_LIMITED');
  end if;

  select * into q from public.public_inquiries i where i.ref_code = rc and right(i.phone_digits, 4) = l4;
  insert into app.progress_lookup_attempts (ref_code, client_hash, ok) values (rc, p_client_hash, q.id is not null);
  if q.id is null then
    return jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  end if;

  return jsonb_build_object(
    'ok', true,
    'ref_code', q.ref_code,
    'company_name', q.company_name,
    'received_at', q.created_at,
    'projects', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'kind', p.kind, 'title', p.title, 'stage', p.stage, 'stage_changed_at', p.stage_changed_at,
        -- 단계별 마지막으로 들어간 날짜(이력 메모·바꾼 사람은 내지 않는다)
        'stage_dates', (select coalesce(jsonb_object_agg(z.to_stage, z.at), '{}'::jsonb)
                          from (select l.to_stage, max(l.changed_at) as at from app.request_project_stage_log l where l.project_id = p.id group by l.to_stage) z),
        'items', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', i.id, 'kind', i.kind, 'title', i.title, 'description', i.description, 'stage', i.stage,
                    'link_url', i.link_url, 'has_file', i.file_key is not null, 'file_name', i.file_name, 'file_mime', i.file_mime,
                    'file_bytes', i.file_bytes, 'doc_status', i.doc_status, 'updated_at', i.updated_at) order by i.created_at, i.id), '[]'::jsonb)
                    from app.request_project_items i where i.project_id = p.id and i.hidden_at is null and i.client_visible),
        'updates', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', u.id, 'stage', u.stage, 'title', u.title, 'body', u.body, 'created_at', u.created_at,
                    -- 붙인 자료 중 고객 공개인 것만
                    'item_ids', (select coalesce(jsonb_agg(x order by o), '[]'::jsonb) from unnest(u.item_ids) with ordinality as t(x, o)
                                  where exists (select 1 from app.request_project_items i where i.id = x and i.hidden_at is null and i.client_visible)))
                    order by u.created_at desc, u.id), '[]'::jsonb)
                    from app.request_project_updates u where u.project_id = p.id and u.hidden_at is null and u.client_visible))
      order by p.sort_order, p.created_at, p.id), '[]'::jsonb)
      from app.request_projects p where p.inquiry_id = q.id));
end $$;
revoke execute on function public.public_lookup_progress(text, text, text, bigint, uuid, text) from public;
grant execute on function public.public_lookup_progress(text, text, text, bigint, uuid, text) to anon, authenticated;
