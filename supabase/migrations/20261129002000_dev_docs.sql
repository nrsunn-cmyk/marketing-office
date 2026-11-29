-- DEV-DOCS-01 (2026-11-29, Claude(Backend) CC-BACK-01): 개발 문서 관리(운영지침 .orca/drops/개발문서관리-운영지침.md)
-- 작업·요청·이력·지침 문서의 단일 원본. 관리자 화면(/admin/dev-docs)과 역할 CLI(scripts/dev-docs-cli.mjs)가 같은 원본을 쓴다.
-- 원칙
--  * 표는 모두 app 스키마, 모든 역할의 직접 권한 회수. 읽기·쓰기는 정의자 RPC 로만(search_path '').
--  * 관리자 RPC: app.assert_admin() + 프로젝트 소속 확인(app.dev_project_for) + app.admin_log(본문·비밀값 없이 개수·키만).
--  * 쓰기: 낙관적 버전(p_expected_version 다르면 CONFLICT) + 멱등 키(p_idem 같은 키 재전송은 처음 결과를 그대로 돌려준다).
--  * 상태 전환은 허용 표(app.dev_task_transition_ok)대로 한 트랜잭션에서 상태·이력을 함께 바꾼다.
--  * 관리자 직접 실행 요청은 「기록만」 한다(이 시스템은 아무것도 실행하지 않는다). 승인 사실과 실행 결과는 칸을 나눈다.
--  * 요청 본문에 비밀번호·인증 코드·API 키 모양이 있으면 거절(app.dev_reject_secrets).
-- 로컬 전용. 운영 반영은 기존 승인 절차·배포 순서(R2 20261128001000, ADMIN-BATCH1 20261129001000 다음)를 따른다.

-- ─────────────────────────────────────────────
-- 1) 프로젝트·역할·프로그램(1인 설치 기초값)
-- ─────────────────────────────────────────────
create table app.dev_projects (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  name       text not null check (length(name) between 1 and 80),
  created_at timestamptz not null default now()
);
-- 프로젝트 멤버 = 기존 Supabase 로그인 계정 + 이 프로젝트에서의 역할. 멤버가 아니면 전역 관리자라도 이 프로젝트를 못 본다.
-- 최초 설치 관리자가 admin_dev_bootstrap_project 로 자기를 master 로 등록한다(멤버가 0명일 때만). 역할 CLI 도 이 매핑으로 권한을 좁힌다
create table app.dev_project_members (
  project_id uuid not null references app.dev_projects (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role_code  text not null,
  added_at   timestamptz not null default now(),
  primary key (project_id, user_id)
);
create table app.dev_roles (
  project_id uuid not null references app.dev_projects (id) on delete cascade,
  code       text not null check (code ~ '^[a-z][a-z0-9-]{0,29}$'),
  name       text not null check (length(name) between 1 and 40),
  session    text check (session is null or length(session) <= 60),
  sort       integer not null default 0,
  primary key (project_id, code)
);
alter table app.dev_project_members add foreign key (project_id, role_code) references app.dev_roles (project_id, code);
create table app.dev_programs (
  project_id uuid not null references app.dev_projects (id) on delete cascade,
  code       text not null check (code ~ '^[a-z][a-z0-9-]{0,39}$'),
  name       text not null check (length(name) between 1 and 80),
  primary key (project_id, code)
);
-- 화면·CLI에 노출할 수 있는 문서 경로의 뿌리(명시적 색인 범위)
create table app.dev_doc_roots (
  project_id uuid not null references app.dev_projects (id) on delete cascade,
  prefix     text not null check (prefix ~ '^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*/?$' and prefix !~ '\.\.'),
  primary key (project_id, prefix)
);

insert into app.dev_projects (slug, name) values ('nadaum', '나다움 마케팅 업무실');
insert into app.dev_roles (project_id, code, name, session, sort)
select p.id, r.code, r.name, r.session, r.sort from app.dev_projects p,
  (values ('master', 'Master', 'CX-MASTER-01', 1), ('front', 'Front', 'CC-ENG-01', 2), ('backend', 'Backend', 'CC-BACK-01', 3),
          ('tester', 'Tester', 'CC-TEST-01', 4), ('design', 'Design', 'AG-UI-01', 5)) as r(code, name, session, sort)
where p.slug = 'nadaum';
insert into app.dev_programs (project_id, code, name)
select p.id, g.code, g.name from app.dev_projects p, (values ('marketing-office', '마케팅 업무실 앱'), ('design', '디자인 자산')) as g(code, name)
where p.slug = 'nadaum';
insert into app.dev_doc_roots (project_id, prefix)
select p.id, x.prefix from app.dev_projects p, (values ('docs/dev-management/')) as x(prefix) where p.slug = 'nadaum';

-- ─────────────────────────────────────────────
-- 2) 작업·이력
-- ─────────────────────────────────────────────
create table app.dev_tasks (
  id               uuid primary key default gen_random_uuid(),
  project_id       uuid not null references app.dev_projects (id) on delete cascade,
  task_key         text not null check (task_key ~ '^[A-Z0-9][A-Z0-9-]{1,63}$'),
  title            text not null check (length(title) between 1 and 200),
  program_code     text,
  category         text check (category is null or length(category) <= 60),
  role_code        text,
  session          text check (session is null or length(session) <= 60),
  planned_role     text,
  status           text not null default 'planned' check (status in ('planned', 'awaiting_approval', 'in_progress', 'in_review', 'done', 'blocked', 'rejected')),
  priority         integer not null default 3 check (priority between 1 and 5),
  depends_on       text[] not null default '{}',
  scope_files      text check (scope_files is null or length(scope_files) <= 2000),
  scope_exec       text check (scope_exec is null or length(scope_exec) <= 2000),
  acceptance       text check (acceptance is null or length(acceptance) <= 2000),
  next_step        text check (next_step is null or length(next_step) <= 1000),
  blocked_reason   text check (blocked_reason is null or length(blocked_reason) <= 1000),
  resume_condition text check (resume_condition is null or length(resume_condition) <= 1000),
  result_links     jsonb not null default '[]'::jsonb check (jsonb_typeof(result_links) = 'array'),
  reviewer         text check (reviewer is null or length(reviewer) <= 60),
  completed_at     timestamptz,
  deploy_status    text not null default 'none' check (deploy_status in ('none', 'local', 'undeployed', 'deployed')),
  deploy_version   text check (deploy_version is null or length(deploy_version) <= 100),
  deploy_evidence  text check (deploy_evidence is null or length(deploy_evidence) <= 500),
  version          integer not null default 1,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (project_id, task_key),
  foreign key (project_id, program_code) references app.dev_programs (project_id, code),
  foreign key (project_id, role_code) references app.dev_roles (project_id, code),
  foreign key (project_id, planned_role) references app.dev_roles (project_id, code)
);
create index dev_tasks_status on app.dev_tasks (project_id, status, updated_at desc);

create table app.dev_task_events (
  id         bigint generated always as identity primary key,
  task_id    uuid not null references app.dev_tasks (id) on delete cascade,
  kind       text not null check (kind in ('created', 'updated', 'assigned', 'delivered', 'accepted', 'started', 'submitted', 'reviewed',
                                           'approval_requested', 'approved', 'rejected', 'blocked', 'resumed', 'completed', 'reopened', 'deploy', 'note')),
  from_status text,
  to_status   text,
  actor      text not null check (length(actor) between 1 and 80),
  note       text check (note is null or length(note) <= 2000),
  evidence   jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default clock_timestamp()
);
create index dev_task_events_task on app.dev_task_events (task_id, id desc);

-- ─────────────────────────────────────────────
-- 3) 요청(승인·관리자 직접 실행·문서 수정안·역할 메모)
-- ─────────────────────────────────────────────
create sequence app.dev_request_seq;
create table app.dev_requests (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references app.dev_projects (id) on delete cascade,
  request_key     text not null unique default ('REQ-' || to_char(nextval('app.dev_request_seq'), 'FM000000')),
  task_id         uuid references app.dev_tasks (id) on delete set null,
  kind            text not null check (kind in ('approval', 'admin_exec', 'doc_revision', 'role_memo')),
  title           text not null check (length(title) between 1 and 200),
  body            text check (body is null or length(body) <= 4000),
  requester_role  text not null,
  target_role     text,
  scope           text check (scope is null or length(scope) <= 1000),
  -- 관리자 직접 실행: 구체 행동·대상 환경·선행 조건·결과 확인 장소
  exec_action     text check (exec_action is null or length(exec_action) <= 500),
  exec_target     text check (exec_target is null or length(exec_target) <= 200),
  exec_precondition text check (exec_precondition is null or length(exec_precondition) <= 500),
  exec_verify_at  text check (exec_verify_at is null or length(exec_verify_at) <= 300),
  -- 문서 수정안: 원문 경로·기준 해시·변경 줄 [{start,end,text}]·충돌 줄
  doc_path        text,
  base_sha        text check (base_sha is null or base_sha ~ '^[0-9a-f]{64}$'),
  changes         jsonb check (changes is null or jsonb_typeof(changes) = 'array'),
  conflict_ranges jsonb,
  status          text not null default 'open' check (status in ('open', 'in_progress', 'approved', 'rejected', 'done', 'on_hold', 'conflict')),
  decided_by      text,
  decided_at      timestamptz,
  decision_note   text check (decision_note is null or length(decision_note) <= 2000),
  executed_by     text,
  executed_at     timestamptz,
  next_check      text check (next_check is null or length(next_check) <= 500),
  result_evidence text check (result_evidence is null or length(result_evidence) <= 1000),
  applied_commit  text check (applied_commit is null or applied_commit ~ '^[0-9a-f]{7,40}$'),
  applied_sha     text check (applied_sha is null or applied_sha ~ '^[0-9a-f]{64}$'),
  scope_hash      text not null,
  version         integer not null default 1,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (project_id, requester_role) references app.dev_roles (project_id, code),
  foreign key (project_id, target_role) references app.dev_roles (project_id, code)
);
create index dev_requests_status on app.dev_requests (project_id, status, updated_at desc);
create index dev_requests_dup on app.dev_requests (project_id, scope_hash) where status in ('open', 'in_progress', 'conflict', 'on_hold');

create table app.dev_request_events (
  id         bigint generated always as identity primary key,
  request_id uuid not null references app.dev_requests (id) on delete cascade,
  kind       text not null check (kind in ('created', 'started', 'approved', 'rejected', 'done', 'on_hold', 'conflict', 'reopened', 'note')),
  actor      text not null check (length(actor) between 1 and 80),
  note       text check (note is null or length(note) <= 2000),
  created_at timestamptz not null default clock_timestamp()
);
create index dev_request_events_req on app.dev_request_events (request_id, id desc);

-- ─────────────────────────────────────────────
-- 4) 지침 문서(저장소 원문을 CLI sync 로 올린다 → 재배포 없이 읽음). 이전 판은 수정안 충돌 비교용으로 남긴다
-- ─────────────────────────────────────────────
create table app.dev_docs (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references app.dev_projects (id) on delete cascade,
  path           text not null check (path ~ '^[A-Za-z0-9._-]+(/[A-Za-z0-9._ -]+)*$' and path !~ '\.\.' and length(path) <= 300),
  layer          text not null check (layer in ('common', 'domain', 'program', 'role')),
  title          text not null check (length(title) between 1 and 200),
  program_code   text,
  role_code      text,
  owner_role     text,
  applies_to     text check (applies_to is null or length(applies_to) <= 300),
  content        text check (content is null or length(content) <= 200000),
  sha256         text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  source_version text check (source_version is null or length(source_version) <= 64),
  synced_at      timestamptz,
  fetch_error    text check (fetch_error is null or length(fetch_error) <= 500),
  fetch_error_at timestamptz,
  unique (project_id, path),
  foreign key (project_id, program_code) references app.dev_programs (project_id, code),
  foreign key (project_id, role_code) references app.dev_roles (project_id, code),
  foreign key (project_id, owner_role) references app.dev_roles (project_id, code)
);
create table app.dev_doc_versions (
  doc_id     uuid not null references app.dev_docs (id) on delete cascade,
  sha256     text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  content    text not null,
  source_version text,
  synced_at  timestamptz not null default now(),
  primary key (doc_id, sha256)
);

-- ─────────────────────────────────────────────
-- 5) 멱등 키
-- ─────────────────────────────────────────────
create table app.dev_idempotency (
  key        uuid primary key,
  rpc        text not null,
  scope      text not null,  -- 호출자 + 보낸 값의 해시. 다르면 같은 키라도 돌려주지 않는다(Tester QA-DEV-DOCS-01 D2)
  result     jsonb not null,
  created_at timestamptz not null default now()
);
do $$
declare t text;
begin
  foreach t in array array['dev_projects','dev_project_members','dev_roles','dev_programs','dev_doc_roots','dev_tasks','dev_task_events',
                           'dev_requests','dev_request_events','dev_docs','dev_doc_versions','dev_idempotency'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence app.dev_request_seq from public, anon, authenticated;

-- 이력은 추가만(바꾸거나 지울 수 없다). 작업·요청 삭제에 따른 cascade 는 허용하지 않으므로 작업·요청 삭제 RPC 는 두지 않는다
create or replace function app.dev_events_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'IMMUTABLE_ROW: 개발 문서 이력은 바꾸거나 지울 수 없습니다' using errcode = 'P0001';
end $$;
revoke execute on function app.dev_events_immutable() from public, anon, authenticated;
create trigger dev_task_events_no_change before update or delete on app.dev_task_events for each row execute function app.dev_events_immutable();
create trigger dev_request_events_no_change before update or delete on app.dev_request_events for each row execute function app.dev_events_immutable();

-- ─────────────────────────────────────────────
-- 6) 도우미
-- ─────────────────────────────────────────────
-- 프로젝트 소속 확인: 그 프로젝트 멤버여야 한다(전역 관리자라도 멤버가 아니면 NOT_FOUND). 없는 프로젝트도 같은 NOT_FOUND
create or replace function app.dev_project_for(p_slug text, p_user uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare pid uuid;
begin
  select p.id into pid from app.dev_projects p
  where p.slug = p_slug and exists (select 1 from app.dev_project_members m where m.project_id = p.id and m.user_id = p_user);
  if pid is null then
    raise exception 'NOT_FOUND: 프로젝트를 찾을 수 없습니다' using errcode = 'P0001';
  end if;
  return pid;
end $$;

-- 로그인 세션(auth.uid())의 프로젝트·역할(CLI 용). 멤버가 아니면 NOT_FOUND
create or replace function app.dev_member(p_slug text, out project_id uuid, out role_code text)
language plpgsql stable security definer set search_path = '' as $$
begin
  select m.project_id, m.role_code into project_id, role_code
  from app.dev_project_members m join app.dev_projects p on p.id = m.project_id
  where p.slug = p_slug and m.user_id = auth.uid();
  if project_id is null then raise exception 'NOT_FOUND: 프로젝트를 찾을 수 없습니다' using errcode = 'P0001'; end if;
end $$;

-- 새 프로젝트 기초값(역할 5·프로그램·문서 뿌리)
create or replace function app.dev_seed_project(p_project uuid) returns void
language sql security definer set search_path = '' as $$
  insert into app.dev_roles (project_id, code, name, session, sort)
  select p_project, r.code, r.name, r.session, r.sort
  from (values ('master', 'Master', null::text, 1), ('front', 'Front', null, 2), ('backend', 'Backend', null, 3), ('tester', 'Tester', null, 4), ('design', 'Design', null, 5)) as r(code, name, session, sort)
  on conflict do nothing;
  insert into app.dev_doc_roots (project_id, prefix) values (p_project, 'docs/dev-management/') on conflict do nothing;
$$;

-- 비밀값 모양 거절(요청 본문·메모·근거)
create or replace function app.dev_reject_secrets(p_text text) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_text is null then return; end if;
  if p_text ~* '(password|passwd|pwd|비밀번호|암호|인증\s*코드|otp|api[_ -]?key|secret|service[_ ]role|token)\s*[:=：]\s*\S'
     or p_text ~ 'sk-[A-Za-z0-9_-]{20,}'
     or p_text ~ 'eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.'
     or p_text ~ 'AKIA[0-9A-Z]{16}'
     or p_text ~ 'gh[pousr]_[A-Za-z0-9]{30,}'
     or p_text ~ 'sb_(secret|publishable)_[A-Za-z0-9_-]{10,}'
     or p_text ~* '-----BEGIN [A-Z ]*PRIVATE KEY-----' then
    raise exception 'VALIDATION: body: 비밀번호·인증 코드·API 키는 요청에 적지 마세요' using errcode = 'P0001';
  end if;
end $$;

-- 멱등: 같은 키를 다시 보내면 처음 결과. 다른 RPC 에 같은 키를 쓰면 VALIDATION
create or replace function app.dev_idem_get(p_key uuid, p_rpc text, p_scope text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r app.dev_idempotency;
begin
  if p_key is null then
    raise exception 'VALIDATION: idem: 요청 식별 키가 필요합니다' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_key::text, 0));
  select * into r from app.dev_idempotency where key = p_key;
  if r.key is null then return null; end if;
  if r.rpc <> p_rpc or r.scope <> p_scope then
    raise exception 'VALIDATION: idem: 이미 다른 요청에 쓴 요청 식별 키입니다. 화면을 새로 고친 뒤 다시 시도해 주세요' using errcode = 'P0001';
  end if;
  return r.result || jsonb_build_object('replayed', true);
end $$;
create or replace function app.dev_idem_put(p_key uuid, p_rpc text, p_scope text, p_result jsonb) returns jsonb
language sql security definer set search_path = '' as $$
  insert into app.dev_idempotency (key, rpc, scope, result) values (p_key, p_rpc, p_scope, p_result) returning p_result
$$;
-- 멱등 범위: 호출자(관리자 id 또는 역할) + 보낸 값들의 해시
create or replace function app.dev_idem_scope(p_caller text, p_args jsonb) returns text
language sql immutable set search_path = '' as $$
  select p_caller || ':' || encode(sha256(convert_to(coalesce(p_args::text, ''), 'UTF8')), 'hex')
$$;

-- 상태 전환 허용 표
create or replace function app.dev_task_transition_ok(p_from text, p_to text) returns boolean
language sql immutable set search_path = '' as $$
  select (p_from, p_to) in (
    ('planned', 'awaiting_approval'), ('planned', 'in_progress'), ('planned', 'blocked'),
    ('awaiting_approval', 'planned'), ('awaiting_approval', 'rejected'),
    ('in_progress', 'in_review'), ('in_progress', 'blocked'),
    ('in_review', 'done'), ('in_review', 'in_progress'), ('in_review', 'blocked'),
    ('blocked', 'planned'), ('blocked', 'in_progress'),
    ('rejected', 'planned')
  )
$$;

create or replace function app.dev_task_json(t app.dev_tasks) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', t.id, 'key', t.task_key, 'title', t.title, 'program', t.program_code, 'category', t.category,
    'role', t.role_code, 'session', t.session, 'plannedRole', t.planned_role, 'status', t.status, 'priority', t.priority,
    'dependsOn', to_jsonb(t.depends_on), 'scopeFiles', t.scope_files, 'scopeExec', t.scope_exec, 'acceptance', t.acceptance,
    'nextStep', t.next_step, 'blockedReason', t.blocked_reason, 'resumeCondition', t.resume_condition, 'resultLinks', t.result_links,
    'reviewer', t.reviewer, 'completedAt', t.completed_at, 'deployStatus', t.deploy_status, 'deployVersion', t.deploy_version,
    'deployEvidence', t.deploy_evidence, 'version', t.version, 'createdAt', t.created_at, 'updatedAt', t.updated_at,
    -- 선행 작업 가운데 아직 완료되지 않은 것
    'openDeps', coalesce((select jsonb_agg(d.task_key order by d.task_key) from app.dev_tasks d
                          where d.project_id = t.project_id and d.task_key = any (t.depends_on) and d.status <> 'done'), '[]'::jsonb),
    'openRequests', (select count(*) from app.dev_requests r where r.task_id = t.id and r.status in ('open', 'in_progress', 'conflict', 'on_hold'))
  )
$$;

create or replace function app.dev_request_json(r app.dev_requests) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'key', r.request_key, 'taskKey', (select t.task_key from app.dev_tasks t where t.id = r.task_id), 'kind', r.kind,
    'title', r.title, 'body', r.body, 'requesterRole', r.requester_role, 'targetRole', r.target_role, 'scope', r.scope,
    'execAction', r.exec_action, 'execTarget', r.exec_target, 'execPrecondition', r.exec_precondition, 'execVerifyAt', r.exec_verify_at,
    'docPath', r.doc_path, 'baseSha', r.base_sha, 'changes', r.changes, 'conflictRanges', r.conflict_ranges,
    'status', r.status, 'decidedBy', r.decided_by, 'decidedAt', r.decided_at, 'decisionNote', r.decision_note,
    'executedBy', r.executed_by, 'executedAt', r.executed_at, 'nextCheck', r.next_check, 'resultEvidence', r.result_evidence,
    'appliedCommit', r.applied_commit, 'appliedSha', r.applied_sha, 'version', r.version, 'createdAt', r.created_at, 'updatedAt', r.updated_at
  )
$$;

-- 작업 상태 전환 본체(관리자·CLI 공용). 한 트랜잭션: 잠금 → 버전 확인 → 허용 표 → 필수 칸 → 갱신 → 이력
create or replace function app.dev_transition(p_project uuid, p_key text, p_to text, p_expected_version integer, p_actor text,
                                              p_note text, p_evidence jsonb, p_reviewer text, p_kind text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t app.dev_tasks;
  ev jsonb := coalesce(p_evidence, '[]'::jsonb);
  k text;
  old_st text;
begin
  perform app.dev_reject_secrets(p_note);
  select * into t from app.dev_tasks where project_id = p_project and task_key = p_key for update;
  if t.id is null then raise exception 'NOT_FOUND: 작업을 찾을 수 없습니다' using errcode = 'P0001'; end if;
  if p_expected_version is distinct from t.version then
    raise exception 'CONFLICT: 다른 곳에서 먼저 작업을 바꿨습니다' using errcode = 'P0001';
  end if;
  if jsonb_typeof(ev) <> 'array' then raise exception 'VALIDATION: evidence: 근거 형식이 잘못됐습니다' using errcode = 'P0001'; end if;
  if not app.dev_task_transition_ok(t.status, p_to) then
    raise exception 'VALIDATION: status: 이 상태로 바꿀 수 없습니다' using errcode = 'P0001';
  end if;
  if p_to = 'blocked' and (nullif(btrim(coalesce(p_note, '')), '') is null) then
    raise exception 'VALIDATION: note: 차단 사유와 재개 조건을 적어 주세요' using errcode = 'P0001';
  end if;
  if p_to = 'rejected' and nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'VALIDATION: note: 반려 사유를 적어 주세요' using errcode = 'P0001';
  end if;
  if p_to = 'in_review' and jsonb_array_length(ev) = 0 then
    raise exception 'VALIDATION: evidence: 결과 제출에는 커밋·시험 로그 같은 근거가 필요합니다' using errcode = 'P0001';
  end if;
  if p_to = 'done' and (nullif(btrim(coalesce(p_reviewer, '')), '') is null or jsonb_array_length(ev) = 0) then
    raise exception 'VALIDATION: reviewer: 완료 판정에는 검수자와 근거가 필요합니다' using errcode = 'P0001';
  end if;
  if p_to = 'in_progress' and exists (
       select 1 from app.dev_tasks d where d.project_id = p_project and d.task_key = any (t.depends_on) and d.status <> 'done') then
    raise exception 'VALIDATION: depends_on: 선행 작업이 아직 끝나지 않았습니다' using errcode = 'P0001';
  end if;

  old_st := t.status;
  k := coalesce(p_kind, case p_to
        when 'awaiting_approval' then 'approval_requested' when 'in_progress' then case when t.status = 'in_review' then 'reopened' when t.status = 'blocked' then 'resumed' else 'started' end
        when 'in_review' then 'submitted' when 'done' then 'completed' when 'blocked' then 'blocked' when 'rejected' then 'rejected'
        when 'planned' then case when t.status = 'awaiting_approval' then 'approved' when t.status = 'blocked' then 'resumed' else 'reopened' end end);

  update app.dev_tasks set
    status = p_to,
    blocked_reason = case when p_to = 'blocked' then p_note when p_to in ('planned', 'in_progress') then null else blocked_reason end,
    resume_condition = case when p_to in ('planned', 'in_progress') then null else resume_condition end,
    reviewer = case when p_to = 'done' then btrim(p_reviewer) else reviewer end,
    completed_at = case when p_to = 'done' then now() else completed_at end,
    deploy_status = case when p_to = 'done' and deploy_status = 'none' then 'local' else deploy_status end,
    result_links = case when jsonb_array_length(ev) > 0 then result_links || ev else result_links end,
    version = version + 1, updated_at = now()
  where id = t.id returning * into t;
  insert into app.dev_task_events (task_id, kind, from_status, to_status, actor, note, evidence)
  values (t.id, k, old_st, p_to, p_actor, p_note, ev);
  return app.dev_task_json(t);
end $$;

-- ─────────────────────────────────────────────
-- 7) 관리자 RPC — 읽기
-- ─────────────────────────────────────────────
create or replace function public.admin_dev_overview(p_project text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); pid uuid := app.dev_project_for(p_project, me); r jsonb;
begin
  select jsonb_build_object(
    'project', (select jsonb_build_object('slug', p.slug, 'name', p.name) from app.dev_projects p where p.id = pid),
    'counts', (select coalesce(jsonb_object_agg(s, c), '{}'::jsonb) from (select status s, count(*) c from app.dev_tasks where project_id = pid group by status) x),
    'roles', (select coalesce(jsonb_agg(jsonb_build_object(
                 'code', ro.code, 'name', ro.name, 'session', ro.session,
                 'current', (select jsonb_agg(jsonb_build_object('key', t.task_key, 'title', t.title, 'status', t.status, 'updatedAt', t.updated_at) order by t.updated_at desc)
                             from app.dev_tasks t where t.project_id = pid and t.role_code = ro.code and t.status in ('in_progress', 'in_review', 'blocked')),
                 'lastUpdatedAt', (select max(t.updated_at) from app.dev_tasks t where t.project_id = pid and t.role_code = ro.code)) order by ro.sort), '[]'::jsonb)
              from app.dev_roles ro where ro.project_id = pid),
    'stale', (select coalesce(jsonb_agg(jsonb_build_object('key', t.task_key, 'title', t.title, 'status', t.status, 'role', t.role_code, 'updatedAt', t.updated_at) order by t.updated_at), '[]'::jsonb)
              from app.dev_tasks t where t.project_id = pid and t.status in ('in_progress', 'in_review', 'blocked', 'awaiting_approval') and t.updated_at < now() - interval '3 days'),
    'openRequests', (select coalesce(jsonb_agg(jsonb_build_object('key', q.request_key, 'title', q.title, 'kind', q.kind, 'status', q.status, 'targetRole', q.target_role, 'updatedAt', q.updated_at) order by q.created_at), '[]'::jsonb)
              from app.dev_requests q where q.project_id = pid and q.status in ('open', 'in_progress', 'conflict', 'on_hold')),
    'requestCounts', (select coalesce(jsonb_object_agg(s, c), '{}'::jsonb) from (select status s, count(*) c from app.dev_requests where project_id = pid group by status) x),
    'roleList', (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'name', name) order by sort), '[]'::jsonb) from app.dev_roles where project_id = pid),
    'programList', (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'name', name) order by code), '[]'::jsonb) from app.dev_programs where project_id = pid),
    'myRole', (select m.role_code from app.dev_project_members m where m.project_id = pid and m.user_id = me),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('email', u.email, 'role', m.role_code, 'me', m.user_id = me, 'addedAt', m.added_at) order by m.added_at), '[]'::jsonb)
                from app.dev_project_members m join auth.users u on u.id = m.user_id where m.project_id = pid)
  ) into r;
  perform app.admin_log(me, 'admin_dev_overview', jsonb_build_object('project', p_project), 1);
  return r;
end $$;

-- 탭별 목록. p_tab: in_progress(진행·검수 대기·차단) / done / approvals(승인 대기) / planned(예정·반려)
create or replace function public.admin_dev_list_tasks(p_project text, p_tab text, p_role text default null, p_program text default null,
                                                       p_status text default null, p_q text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); pid uuid := app.dev_project_for(p_project, me); st text[]; r jsonb; n integer;
begin
  st := case p_tab when 'in_progress' then array['in_progress', 'in_review', 'blocked'] when 'done' then array['done']
                   when 'approvals' then array['awaiting_approval'] when 'planned' then array['planned', 'rejected'] end;
  if st is null then raise exception 'VALIDATION: tab: 알 수 없는 목록입니다' using errcode = 'P0001'; end if;
  if p_status is not null and not (p_status = any (st)) then raise exception 'VALIDATION: status: 이 목록에 없는 상태입니다' using errcode = 'P0001'; end if;
  if p_q is not null and length(p_q) > 100 then raise exception 'VALIDATION: q: 검색어는 100자 이하로 입력해 주세요' using errcode = 'P0001'; end if;
  select coalesce(jsonb_agg(app.dev_task_json(t) order by
           case when p_tab = 'done' then extract(epoch from t.completed_at) * -1 when p_tab = 'planned' then t.priority else extract(epoch from t.updated_at) * -1 end,
           t.task_key), '[]'::jsonb), count(*)
    into r, n
  from app.dev_tasks t
  where t.project_id = pid and t.status = any (st)
    and (p_status is null or t.status = p_status)
    and (p_role is null or t.role_code = p_role or (p_tab = 'planned' and t.planned_role = p_role))
    and (p_program is null or t.program_code = p_program)
    and (p_q is null or btrim(p_q) = '' or strpos(lower(t.task_key || ' ' || t.title), lower(btrim(p_q))) > 0);
  perform app.admin_log(me, 'admin_dev_list_tasks', jsonb_build_object('project', p_project, 'tab', p_tab, 'role', p_role, 'program', p_program, 'status', p_status, 'q', p_q is not null), n);
  return r;
end $$;

create or replace function public.admin_dev_get_task(p_project text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); pid uuid := app.dev_project_for(p_project, me); t app.dev_tasks; r jsonb;
begin
  select * into t from app.dev_tasks where project_id = pid and task_key = p_key;
  if t.id is null then raise exception 'NOT_FOUND: 작업을 찾을 수 없습니다' using errcode = 'P0001'; end if;
  r := app.dev_task_json(t) || jsonb_build_object(
    'events', (select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'from', e.from_status, 'to', e.to_status, 'actor', e.actor, 'note', e.note, 'evidence', e.evidence, 'at', e.created_at) order by e.id desc), '[]'::jsonb)
               from app.dev_task_events e where e.task_id = t.id),
    'requests', (select coalesce(jsonb_agg(app.dev_request_json(q) order by q.created_at desc), '[]'::jsonb) from app.dev_requests q where q.task_id = t.id));
  perform app.admin_log(me, 'admin_dev_get_task', jsonb_build_object('project', p_project, 'key', p_key), 1);
  return r;
end $$;

create or replace function public.admin_dev_list_requests(p_project text, p_status text default null, p_kind text default null, p_role text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); pid uuid := app.dev_project_for(p_project, me); r jsonb; n integer;
begin
  select coalesce(jsonb_agg(app.dev_request_json(q) order by
           case when q.status in ('open', 'in_progress', 'conflict', 'on_hold') then 0 else 1 end, q.created_at desc), '[]'::jsonb), count(*)
    into r, n
  from app.dev_requests q
  where q.project_id = pid
    and (p_status is null or (p_status = 'pending' and q.status in ('open', 'in_progress', 'conflict', 'on_hold')) or q.status = p_status)
    and (p_kind is null or q.kind = p_kind)
    and (p_role is null or q.target_role = p_role);
  perform app.admin_log(me, 'admin_dev_list_requests', jsonb_build_object('project', p_project, 'status', p_status, 'kind', p_kind, 'role', p_role), n);
  return r;
end $$;

create or replace function public.admin_dev_get_request(p_project text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); pid uuid := app.dev_project_for(p_project, me); q app.dev_requests; r jsonb;
begin
  select * into q from app.dev_requests where project_id = pid and request_key = p_key;
  if q.id is null then raise exception 'NOT_FOUND: 요청을 찾을 수 없습니다' using errcode = 'P0001'; end if;
  r := app.dev_request_json(q) || jsonb_build_object(
    'events', (select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'actor', e.actor, 'note', e.note, 'at', e.created_at) order by e.id desc), '[]'::jsonb)
               from app.dev_request_events e where e.request_id = q.id));
  perform app.admin_log(me, 'admin_dev_get_request', jsonb_build_object('project', p_project, 'key', p_key), 1);
  return r;
end $$;

-- 지침 목록: 공통 → 분야 → 프로그램 → 역할. 원문은 목록에 싣지 않는다. 담당 역할·적용 범위가 비면 보강 필요
create or replace function public.admin_dev_list_docs(p_project text, p_q text default null, p_layer text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); pid uuid := app.dev_project_for(p_project, me); r jsonb; n integer;
begin
  if p_q is not null and length(p_q) > 100 then raise exception 'VALIDATION: q: 검색어는 100자 이하로 입력해 주세요' using errcode = 'P0001'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'path', d.path, 'layer', d.layer, 'title', d.title, 'program', d.program_code, 'role', d.role_code, 'ownerRole', d.owner_role,
           'appliesTo', d.applies_to, 'sha256', d.sha256, 'sourceVersion', d.source_version, 'syncedAt', d.synced_at,
           'fetchError', d.fetch_error, 'fetchErrorAt', d.fetch_error_at, 'needsFill', (d.owner_role is null or nullif(btrim(coalesce(d.applies_to, '')), '') is null),
           'openRevisions', (select count(*) from app.dev_requests q where q.project_id = pid and q.kind = 'doc_revision' and q.doc_path = d.path and q.status in ('open', 'in_progress', 'conflict', 'on_hold')))
         order by array_position(array['common', 'domain', 'program', 'role'], d.layer), d.path), '[]'::jsonb), count(*)
    into r, n
  from app.dev_docs d
  where d.project_id = pid and (p_layer is null or d.layer = p_layer)
    and (p_q is null or btrim(p_q) = '' or strpos(lower(d.path || ' ' || d.title || ' ' || coalesce(d.content, '')), lower(btrim(p_q))) > 0);
  perform app.admin_log(me, 'admin_dev_list_docs', jsonb_build_object('project', p_project, 'layer', p_layer, 'q', p_q is not null), n);
  return r;
end $$;

-- 문서 원문 + 이전 판 해시 목록 + 수정안(변경 이력)
create or replace function public.admin_dev_get_doc(p_project text, p_path text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); pid uuid := app.dev_project_for(p_project, me); d app.dev_docs; r jsonb;
begin
  select * into d from app.dev_docs where project_id = pid and path = p_path;
  if d.id is null then raise exception 'NOT_FOUND: 문서를 찾을 수 없습니다' using errcode = 'P0001'; end if;
  r := jsonb_build_object('path', d.path, 'layer', d.layer, 'title', d.title, 'program', d.program_code, 'role', d.role_code, 'ownerRole', d.owner_role,
         'appliesTo', d.applies_to, 'content', d.content, 'sha256', d.sha256, 'sourceVersion', d.source_version, 'syncedAt', d.synced_at,
         'fetchError', d.fetch_error, 'fetchErrorAt', d.fetch_error_at,
         'versions', (select coalesce(jsonb_agg(jsonb_build_object('sha256', v.sha256, 'sourceVersion', v.source_version, 'syncedAt', v.synced_at) order by v.synced_at desc), '[]'::jsonb)
                      from app.dev_doc_versions v where v.doc_id = d.id),
         'revisions', (select coalesce(jsonb_agg(app.dev_request_json(q) order by q.created_at desc), '[]'::jsonb)
                       from app.dev_requests q where q.project_id = pid and q.kind = 'doc_revision' and q.doc_path = d.path));
  perform app.admin_log(me, 'admin_dev_get_doc', jsonb_build_object('project', p_project, 'path', p_path), 1);
  return r;
end $$;

-- 수정안 충돌 확인용: 기준 판 원문과 지금 원문(서버가 줄 비교를 한다)
create or replace function public.admin_dev_revision_bases(p_project text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); pid uuid := app.dev_project_for(p_project, me); q app.dev_requests; d app.dev_docs; base text;
begin
  select * into q from app.dev_requests where project_id = pid and request_key = p_key and kind = 'doc_revision';
  if q.id is null then raise exception 'NOT_FOUND: 수정안을 찾을 수 없습니다' using errcode = 'P0001'; end if;
  select * into d from app.dev_docs where project_id = pid and path = q.doc_path;
  if d.id is null then raise exception 'NOT_FOUND: 문서를 찾을 수 없습니다' using errcode = 'P0001'; end if;
  select v.content into base from app.dev_doc_versions v where v.doc_id = d.id and v.sha256 = q.base_sha;
  perform app.admin_log(me, 'admin_dev_revision_bases', jsonb_build_object('project', p_project, 'key', p_key), 1);
  return jsonb_build_object('key', q.request_key, 'version', q.version, 'status', q.status, 'baseSha', q.base_sha, 'currentSha', d.sha256,
                            'baseContent', base, 'currentContent', d.content, 'changes', q.changes);
end $$;

-- ─────────────────────────────────────────────
-- 8) 관리자 RPC — 쓰기(멱등 키·낙관적 버전)
-- ─────────────────────────────────────────────
-- 작업 만들기(p_expected_version null) / 고치기(p_expected_version = 지금 판). 상태는 여기서 바꾸지 않는다(전환 RPC)
create or replace function public.admin_dev_upsert_task(p_project text, p_task jsonb, p_expected_version integer, p_idem uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin(); pid uuid := app.dev_project_for(p_project, me);
  prev jsonb := app.dev_idem_get(p_idem, 'admin_dev_upsert_task', app.dev_idem_scope('admin:' || me::text, jsonb_build_array(p_project, p_task, p_expected_version)));
  t app.dev_tasks; k text := p_task ->> 'key'; deps text[]; res jsonb;
  allowed text[] := array['key','title','program','category','role','session','plannedRole','priority','dependsOn','scopeFiles','scopeExec','acceptance','nextStep','resumeCondition'];
begin
  if prev is not null then return prev; end if;
  if p_task is null or jsonb_typeof(p_task) <> 'object' then raise exception 'VALIDATION: task: 작업 내용이 필요합니다' using errcode = 'P0001'; end if;
  if exists (select 1 from jsonb_object_keys(p_task) x where x <> all (allowed)) then
    raise exception 'VALIDATION: task: 고칠 수 없는 칸이 들어 있습니다' using errcode = 'P0001';
  end if;
  if k is null or k !~ '^[A-Z0-9][A-Z0-9-]{1,63}$' then raise exception 'VALIDATION: key: 작업 ID는 영문 대문자·숫자·-로 2~64자입니다' using errcode = 'P0001'; end if;
  deps := coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p_task -> 'dependsOn', '[]'::jsonb)) x), '{}');
  if k = any (deps) then raise exception 'VALIDATION: dependsOn: 자기 자신을 선행 작업으로 둘 수 없습니다' using errcode = 'P0001'; end if;
  perform app.dev_reject_secrets(concat_ws(' ', p_task ->> 'title', p_task ->> 'scopeExec', p_task ->> 'nextStep', p_task ->> 'acceptance'));

  select * into t from app.dev_tasks where project_id = pid and task_key = k for update;
  if p_expected_version is null then
    if t.id is not null then raise exception 'CONFLICT: 같은 작업 ID가 이미 있습니다' using errcode = 'P0001'; end if;
    insert into app.dev_tasks (project_id, task_key, title, program_code, category, role_code, session, planned_role, priority, depends_on,
                               scope_files, scope_exec, acceptance, next_step, resume_condition)
    values (pid, k, btrim(p_task ->> 'title'), nullif(p_task ->> 'program', ''), nullif(p_task ->> 'category', ''), nullif(p_task ->> 'role', ''),
            nullif(p_task ->> 'session', ''), nullif(p_task ->> 'plannedRole', ''), coalesce((p_task ->> 'priority')::integer, 3), deps,
            nullif(p_task ->> 'scopeFiles', ''), nullif(p_task ->> 'scopeExec', ''), nullif(p_task ->> 'acceptance', ''),
            nullif(p_task ->> 'nextStep', ''), nullif(p_task ->> 'resumeCondition', ''))
    returning * into t;
    insert into app.dev_task_events (task_id, kind, to_status, actor, note) values (t.id, 'created', t.status, 'admin', null);
    if t.role_code is not null then
      insert into app.dev_task_events (task_id, kind, to_status, actor, note) values (t.id, 'assigned', t.status, 'admin', t.role_code);
    end if;
  else
    if t.id is null then raise exception 'NOT_FOUND: 작업을 찾을 수 없습니다' using errcode = 'P0001'; end if;
    if t.version <> p_expected_version then raise exception 'CONFLICT: 다른 곳에서 먼저 작업을 바꿨습니다' using errcode = 'P0001'; end if;
    update app.dev_tasks set
      title = case when p_task ? 'title' then btrim(p_task ->> 'title') else title end,
      program_code = case when p_task ? 'program' then nullif(p_task ->> 'program', '') else program_code end,
      category = case when p_task ? 'category' then nullif(p_task ->> 'category', '') else category end,
      role_code = case when p_task ? 'role' then nullif(p_task ->> 'role', '') else role_code end,
      session = case when p_task ? 'session' then nullif(p_task ->> 'session', '') else session end,
      planned_role = case when p_task ? 'plannedRole' then nullif(p_task ->> 'plannedRole', '') else planned_role end,
      priority = case when p_task ? 'priority' then (p_task ->> 'priority')::integer else priority end,
      depends_on = case when p_task ? 'dependsOn' then deps else depends_on end,
      scope_files = case when p_task ? 'scopeFiles' then nullif(p_task ->> 'scopeFiles', '') else scope_files end,
      scope_exec = case when p_task ? 'scopeExec' then nullif(p_task ->> 'scopeExec', '') else scope_exec end,
      acceptance = case when p_task ? 'acceptance' then nullif(p_task ->> 'acceptance', '') else acceptance end,
      next_step = case when p_task ? 'nextStep' then nullif(p_task ->> 'nextStep', '') else next_step end,
      resume_condition = case when p_task ? 'resumeCondition' then nullif(p_task ->> 'resumeCondition', '') else resume_condition end,
      version = version + 1, updated_at = now()
    where id = t.id returning * into t;
    insert into app.dev_task_events (task_id, kind, to_status, actor, note)
    values (t.id, case when p_task ? 'role' then 'assigned' else 'updated' end, t.status, 'admin',
            (select string_agg(x, ',' order by x) from jsonb_object_keys(p_task) x where x <> 'key'));
  end if;
  res := app.dev_task_json(t);
  perform app.admin_log(me, 'admin_dev_upsert_task', jsonb_build_object('project', p_project, 'key', k, 'create', p_expected_version is null), 1);
  return app.dev_idem_put(p_idem, 'admin_dev_upsert_task', app.dev_idem_scope('admin:' || me::text, jsonb_build_array(p_project, p_task, p_expected_version)), res);
end $$;

create or replace function public.admin_dev_transition_task(p_project text, p_key text, p_to text, p_expected_version integer,
                                                            p_note text, p_evidence jsonb, p_reviewer text, p_idem uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); pid uuid := app.dev_project_for(p_project, me); prev jsonb := app.dev_idem_get(p_idem, 'admin_dev_transition_task', app.dev_idem_scope('admin:' || me::text, jsonb_build_array(p_project, p_key, p_to, p_expected_version, p_note, p_evidence, p_reviewer))); res jsonb;
begin
  if prev is not null then return prev; end if;
  res := app.dev_transition(pid, p_key, p_to, p_expected_version, 'admin', p_note, p_evidence, p_reviewer, null);
  perform app.admin_log(me, 'admin_dev_transition_task', jsonb_build_object('project', p_project, 'key', p_key, 'to', p_to), 1);
  return app.dev_idem_put(p_idem, 'admin_dev_transition_task', app.dev_idem_scope('admin:' || me::text, jsonb_build_array(p_project, p_key, p_to, p_expected_version, p_note, p_evidence, p_reviewer)), res);
end $$;

-- 배포 상태는 작업 상태와 따로(완료된 작업만). 배포 완료에는 배포 식별자·근거
create or replace function public.admin_dev_set_deploy(p_project text, p_key text, p_deploy text, p_version text, p_evidence text,
                                                       p_expected_version integer, p_idem uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); pid uuid := app.dev_project_for(p_project, me); prev jsonb := app.dev_idem_get(p_idem, 'admin_dev_set_deploy', app.dev_idem_scope('admin:' || me::text, jsonb_build_array(p_project, p_key, p_deploy, p_version, p_evidence, p_expected_version))); t app.dev_tasks; res jsonb;
begin
  if prev is not null then return prev; end if;
  if p_deploy not in ('local', 'undeployed', 'deployed') then raise exception 'VALIDATION: deploy: 알 수 없는 배포 상태입니다' using errcode = 'P0001'; end if;
  select * into t from app.dev_tasks where project_id = pid and task_key = p_key for update;
  if t.id is null then raise exception 'NOT_FOUND: 작업을 찾을 수 없습니다' using errcode = 'P0001'; end if;
  if t.version <> p_expected_version then raise exception 'CONFLICT: 다른 곳에서 먼저 작업을 바꿨습니다' using errcode = 'P0001'; end if;
  if t.status <> 'done' then raise exception 'VALIDATION: deploy: 완료 판정된 작업만 배포 상태를 바꿀 수 있습니다' using errcode = 'P0001'; end if;
  if p_deploy = 'deployed' and (nullif(btrim(coalesce(p_version, '')), '') is null or nullif(btrim(coalesce(p_evidence, '')), '') is null) then
    raise exception 'VALIDATION: deploy: 배포 완료에는 배포 버전과 근거가 필요합니다' using errcode = 'P0001';
  end if;
  perform app.dev_reject_secrets(p_evidence);
  update app.dev_tasks set deploy_status = p_deploy, deploy_version = nullif(btrim(coalesce(p_version, '')), ''),
         deploy_evidence = nullif(btrim(coalesce(p_evidence, '')), ''), version = version + 1, updated_at = now()
  where id = t.id returning * into t;
  insert into app.dev_task_events (task_id, kind, to_status, actor, note, evidence)
  values (t.id, 'deploy', t.status, 'admin', p_deploy || coalesce(' ' || t.deploy_version, ''), coalesce(jsonb_build_array(t.deploy_evidence) - 'null', '[]'::jsonb));
  res := app.dev_task_json(t);
  perform app.admin_log(me, 'admin_dev_set_deploy', jsonb_build_object('project', p_project, 'key', p_key, 'deploy', p_deploy), 1);
  return app.dev_idem_put(p_idem, 'admin_dev_set_deploy', app.dev_idem_scope('admin:' || me::text, jsonb_build_array(p_project, p_key, p_deploy, p_version, p_evidence, p_expected_version)), res);
end $$;

-- 요청 만들기 본체(관리자·CLI 공용). 같은 범위의 미처리 요청이 있으면 새로 만들지 않고 그 요청을 duplicate 로 돌려준다
create or replace function app.dev_create_request(p_project uuid, p_req jsonb, p_actor text, p_requester text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  q app.dev_requests; tid uuid; kind text := p_req ->> 'kind'; tk text := nullif(p_req ->> 'taskKey', '');
  sh text; d app.dev_docs; ch jsonb := p_req -> 'changes';
  allowed text[] := array['kind','title','body','taskKey','targetRole','scope','execAction','execTarget','execPrecondition','execVerifyAt','docPath','baseSha','changes','nextCheck'];
begin
  if p_req is null or jsonb_typeof(p_req) <> 'object' then raise exception 'VALIDATION: request: 요청 내용이 필요합니다' using errcode = 'P0001'; end if;
  if exists (select 1 from jsonb_object_keys(p_req) x where x <> all (allowed)) then
    raise exception 'VALIDATION: request: 받을 수 없는 칸이 들어 있습니다' using errcode = 'P0001';
  end if;
  if kind is null or kind not in ('approval', 'admin_exec', 'doc_revision', 'role_memo') then
    raise exception 'VALIDATION: kind: 요청 유형을 골라 주세요' using errcode = 'P0001';
  end if;
  perform app.dev_reject_secrets(concat_ws(' ', p_req ->> 'title', p_req ->> 'body', p_req ->> 'scope', p_req ->> 'execAction', p_req ->> 'execTarget',
                                           p_req ->> 'execPrecondition', p_req ->> 'execVerifyAt', p_req ->> 'nextCheck', ch::text));
  if tk is not null then
    select id into tid from app.dev_tasks where project_id = p_project and task_key = tk;
    if tid is null then raise exception 'NOT_FOUND: 연결할 작업을 찾을 수 없습니다' using errcode = 'P0001'; end if;
  end if;
  if kind = 'approval' and tid is null then raise exception 'VALIDATION: taskKey: 승인 요청은 작업에 연결해야 합니다' using errcode = 'P0001'; end if;
  if kind = 'admin_exec' and (nullif(btrim(coalesce(p_req ->> 'execAction', '')), '') is null or nullif(btrim(coalesce(p_req ->> 'execTarget', '')), '') is null
                              or nullif(btrim(coalesce(p_req ->> 'execVerifyAt', '')), '') is null) then
    raise exception 'VALIDATION: execAction: 관리자 직접 실행은 할 일·대상 환경·결과 확인 장소를 적어 주세요' using errcode = 'P0001';
  end if;
  if kind = 'doc_revision' then
    select * into d from app.dev_docs where project_id = p_project and path = p_req ->> 'docPath';
    if d.id is null then raise exception 'NOT_FOUND: 문서를 찾을 수 없습니다' using errcode = 'P0001'; end if;
    if (p_req ->> 'baseSha') is null or not exists (select 1 from app.dev_doc_versions v where v.doc_id = d.id and v.sha256 = p_req ->> 'baseSha') then
      raise exception 'VALIDATION: baseSha: 기준 원문 판을 찾을 수 없습니다. 원문을 다시 열어 주세요' using errcode = 'P0001';
    end if;
    if ch is null or jsonb_typeof(ch) <> 'array' or jsonb_array_length(ch) = 0 or jsonb_array_length(ch) > 200
       or exists (select 1 from jsonb_array_elements(ch) c where jsonb_typeof(c -> 'start') <> 'number' or jsonb_typeof(c -> 'end') <> 'number'
                    or jsonb_typeof(c -> 'text') <> 'string' or (c ->> 'start')::integer < 1 or (c ->> 'end')::integer < (c ->> 'start')::integer - 1
                    or length(c ->> 'text') > 20000) then
      raise exception 'VALIDATION: changes: 변경 줄 형식이 잘못됐습니다' using errcode = 'P0001';
    end if;
  end if;
  sh := encode(sha256(convert_to(concat_ws(chr(31), kind, coalesce(tk, ''), coalesce(p_req ->> 'targetRole', ''), coalesce(btrim(p_req ->> 'scope'), ''),
                                           case when nullif(btrim(coalesce(p_req ->> 'scope', '')), '') is null then coalesce(btrim(p_req ->> 'title'), '') else '' end,
                                           coalesce(p_req ->> 'docPath', ''), coalesce(ch::text, '')), 'UTF8')), 'hex');
  select * into q from app.dev_requests where project_id = p_project and scope_hash = sh and status in ('open', 'in_progress', 'conflict', 'on_hold') limit 1;
  if q.id is not null then return app.dev_request_json(q) || jsonb_build_object('duplicate', true); end if;

  insert into app.dev_requests (project_id, task_id, kind, title, body, requester_role, target_role, scope, exec_action, exec_target, exec_precondition,
                                exec_verify_at, doc_path, base_sha, changes, next_check, scope_hash)
  values (p_project, tid, kind, btrim(coalesce(p_req ->> 'title', '')), nullif(p_req ->> 'body', ''), p_requester, nullif(p_req ->> 'targetRole', ''),
          nullif(btrim(coalesce(p_req ->> 'scope', '')), ''), nullif(p_req ->> 'execAction', ''), nullif(p_req ->> 'execTarget', ''),
          nullif(p_req ->> 'execPrecondition', ''), nullif(p_req ->> 'execVerifyAt', ''),
          case when kind = 'doc_revision' then d.path end, case when kind = 'doc_revision' then p_req ->> 'baseSha' end,
          case when kind = 'doc_revision' then ch end, nullif(p_req ->> 'nextCheck', ''), sh)
  returning * into q;
  insert into app.dev_request_events (request_id, kind, actor) values (q.id, 'created', p_actor);
  return app.dev_request_json(q) || jsonb_build_object('duplicate', false);
end $$;

create or replace function public.admin_dev_create_request(p_project text, p_req jsonb, p_idem uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); pid uuid := app.dev_project_for(p_project, me); prev jsonb := app.dev_idem_get(p_idem, 'admin_dev_create_request', app.dev_idem_scope('admin:' || me::text, jsonb_build_array(p_project, p_req))); res jsonb;
begin
  if prev is not null then return prev; end if;
  res := app.dev_create_request(pid, p_req, 'admin', 'master');
  perform app.admin_log(me, 'admin_dev_create_request', jsonb_build_object('project', p_project, 'kind', p_req ->> 'kind', 'key', res ->> 'key', 'duplicate', res -> 'duplicate'), 1);
  return app.dev_idem_put(p_idem, 'admin_dev_create_request', app.dev_idem_scope('admin:' || me::text, jsonb_build_array(p_project, p_req)), res);
end $$;

-- 요청 처리. p_action: start / approve / reject / hold / done / conflict / reopen
--  * approval: approve·reject·hold. 승인하면 연결 작업이 승인 대기면 같은 트랜잭션에서 예정으로(실행은 담당이 시작할 때)
--  * admin_exec: start·done(실행 결과 근거 필수)·hold·reject. 기록만 한다. 승인 칸(decided_*)과 실행 칸(executed_*)을 나눈다
--  * doc_revision: conflict(충돌 줄·재개 조건)·done(반영 커밋·새 문서 해시)·reject·hold·reopen
--  * role_memo: done·hold·reject
create or replace function app.dev_decide_request(p_project uuid, p_key text, p_action text, p_expected_version integer, p_actor text,
                                                  p_note text, p_evidence text, p_extra jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q app.dev_requests; t app.dev_tasks; to_st text; ex jsonb := coalesce(p_extra, '{}'::jsonb);
begin
  perform app.dev_reject_secrets(concat_ws(' ', p_note, p_evidence));
  select * into q from app.dev_requests where project_id = p_project and request_key = p_key for update;
  if q.id is null then raise exception 'NOT_FOUND: 요청을 찾을 수 없습니다' using errcode = 'P0001'; end if;
  if q.version is distinct from p_expected_version then raise exception 'CONFLICT: 다른 곳에서 먼저 요청을 처리했습니다' using errcode = 'P0001'; end if;
  to_st := case
    when p_action = 'start' and q.kind = 'admin_exec' and q.status in ('open', 'on_hold') then 'in_progress'
    when p_action = 'approve' and q.kind = 'approval' and q.status in ('open', 'on_hold') then 'approved'
    when p_action = 'reject' and q.status in ('open', 'in_progress', 'on_hold', 'conflict') then 'rejected'
    when p_action = 'hold' and q.status in ('open', 'in_progress', 'conflict') then 'on_hold'
    when p_action = 'done' and q.kind in ('admin_exec', 'doc_revision', 'role_memo') and q.status in ('open', 'in_progress', 'on_hold') then 'done'
    when p_action = 'conflict' and q.kind = 'doc_revision' and q.status in ('open', 'in_progress', 'on_hold') then 'conflict'
    when p_action = 'reopen' and q.status in ('conflict', 'on_hold', 'rejected') then 'open'
  end;
  if to_st is null then raise exception 'VALIDATION: action: 이 요청에 할 수 없는 처리입니다' using errcode = 'P0001'; end if;
  if to_st in ('rejected', 'on_hold') and nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'VALIDATION: note: 반려·보류 사유를 적어 주세요' using errcode = 'P0001';
  end if;
  if to_st = 'done' and q.kind = 'admin_exec' and nullif(btrim(coalesce(p_evidence, '')), '') is null then
    raise exception 'VALIDATION: evidence: 실행 완료에는 직접 확인한 근거가 필요합니다' using errcode = 'P0001';
  end if;
  if to_st = 'done' and q.kind = 'doc_revision' and (coalesce(ex ->> 'commit', '') !~ '^[0-9a-f]{7,40}$' or coalesce(ex ->> 'appliedSha', '') !~ '^[0-9a-f]{64}$') then
    raise exception 'VALIDATION: commit: 반영 커밋과 새 문서 해시가 필요합니다' using errcode = 'P0001';
  end if;
  if to_st = 'done' and q.kind = 'doc_revision'
     and (select d.sha256 from app.dev_docs d where d.project_id = p_project and d.path = q.doc_path) is distinct from ex ->> 'appliedSha' then
    raise exception 'VALIDATION: appliedSha: 반영한 문서를 먼저 동기화해 주세요. 새 해시가 지금 원문 판과 다릅니다' using errcode = 'P0001';
  end if;
  if to_st = 'conflict' and (jsonb_typeof(ex -> 'ranges') is distinct from 'array' or nullif(btrim(coalesce(p_note, '')), '') is null) then
    raise exception 'VALIDATION: ranges: 충돌 줄과 재개 조건을 적어 주세요' using errcode = 'P0001';
  end if;

  update app.dev_requests set
    status = to_st,
    decided_by = case when p_action in ('approve', 'reject', 'hold', 'conflict') then p_actor else decided_by end,
    decided_at = case when p_action in ('approve', 'reject', 'hold', 'conflict') then now() else decided_at end,
    decision_note = case when p_note is not null and p_action <> 'done' then p_note else decision_note end,
    executed_by = case when to_st = 'done' or p_action = 'start' then p_actor else executed_by end,
    executed_at = case when to_st = 'done' then now() else executed_at end,
    result_evidence = case when p_evidence is not null then p_evidence else result_evidence end,
    next_check = case when to_st = 'conflict' then p_note when to_st = 'open' then null else next_check end,
    conflict_ranges = case when to_st = 'conflict' then ex -> 'ranges' when to_st = 'open' then null else conflict_ranges end,
    applied_commit = case when to_st = 'done' and q.kind = 'doc_revision' then ex ->> 'commit' else applied_commit end,
    applied_sha = case when to_st = 'done' and q.kind = 'doc_revision' then ex ->> 'appliedSha' else applied_sha end,
    version = version + 1, updated_at = now()
  where id = q.id returning * into q;
  insert into app.dev_request_events (request_id, kind, actor, note)
  values (q.id, case p_action when 'start' then 'started' when 'approve' then 'approved' when 'reject' then 'rejected' when 'hold' then 'on_hold'
                              when 'done' then 'done' when 'conflict' then 'conflict' else 'reopened' end, p_actor, coalesce(p_note, p_evidence));

  -- 승인 → 연결 작업이 승인 대기면 예정으로(같은 트랜잭션). 반려 → 반려
  if q.kind = 'approval' and q.task_id is not null and to_st in ('approved', 'rejected') then
    select * into t from app.dev_tasks where id = q.task_id for update;
    if t.status = 'awaiting_approval' then
      perform app.dev_transition(p_project, t.task_key, case when to_st = 'approved' then 'planned' else 'rejected' end, t.version, p_actor,
                                 coalesce(p_note, q.request_key || ' 승인'), '[]'::jsonb, null, null);
    end if;
  end if;
  return app.dev_request_json(q);
end $$;

create or replace function public.admin_dev_decide_request(p_project text, p_key text, p_action text, p_expected_version integer,
                                                           p_note text, p_evidence text, p_extra jsonb, p_idem uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); pid uuid := app.dev_project_for(p_project, me); prev jsonb := app.dev_idem_get(p_idem, 'admin_dev_decide_request', app.dev_idem_scope('admin:' || me::text, jsonb_build_array(p_project, p_key, p_action, p_expected_version, p_note, p_evidence, p_extra))); res jsonb;
begin
  if prev is not null then return prev; end if;
  res := app.dev_decide_request(pid, p_key, p_action, p_expected_version, 'admin', p_note, p_evidence, p_extra);
  perform app.admin_log(me, 'admin_dev_decide_request', jsonb_build_object('project', p_project, 'key', p_key, 'action', p_action), 1);
  return app.dev_idem_put(p_idem, 'admin_dev_decide_request', app.dev_idem_scope('admin:' || me::text, jsonb_build_array(p_project, p_key, p_action, p_expected_version, p_note, p_evidence, p_extra)), res);
end $$;

-- 최초 등록: 전역 관리자가 아직 멤버가 0명인 프로젝트에 자기를 master 로 등록하거나, 없는 프로젝트를 새로 만든다.
-- 이미 멤버가 있는 프로젝트는 그 멤버(master)가 admin_dev_set_member 로 넣어 줘야 한다
create or replace function public.admin_dev_bootstrap_project(p_slug text, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); pid uuid; created boolean := false;
begin
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{0,39}$' then raise exception 'VALIDATION: slug: 프로젝트 ID는 영문 소문자·숫자·-로 1~40자입니다' using errcode = 'P0001'; end if;
  select id into pid from app.dev_projects where slug = p_slug for update;
  if pid is null then
    if nullif(btrim(coalesce(p_name, '')), '') is null then raise exception 'VALIDATION: name: 프로젝트 이름을 입력해 주세요' using errcode = 'P0001'; end if;
    insert into app.dev_projects (slug, name) values (p_slug, left(btrim(p_name), 80)) returning id into pid;
    perform app.dev_seed_project(pid);
    created := true;
  elsif exists (select 1 from app.dev_project_members m where m.project_id = pid) then
    raise exception 'NOT_FOUND: 이미 멤버가 있는 프로젝트입니다. 그 프로젝트의 master 에게 멤버 추가를 요청하세요' using errcode = 'P0001';
  end if;
  insert into app.dev_project_members (project_id, user_id, role_code) values (pid, me, 'master');
  perform app.admin_log(me, 'admin_dev_bootstrap_project', jsonb_build_object('project', p_slug, 'created', created), 1);
  return jsonb_build_object('project', p_slug, 'created', created, 'role', 'master');
end $$;

-- 멤버 넣기·역할 바꾸기·빼기(p_role null). master 멤버만. 가입한 계정(이메일)만. 마지막 master 는 뺄 수 없다
create or replace function public.admin_dev_set_member(p_project text, p_email text, p_role text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); pid uuid := app.dev_project_for(p_project, me); uid uuid; n integer;
begin
  if (select role_code from app.dev_project_members where project_id = pid and user_id = me) <> 'master' then
    raise exception 'FORBIDDEN: master 멤버만 멤버를 바꿀 수 있습니다' using errcode = '42501';
  end if;
  select id into uid from auth.users where lower(email) = lower(btrim(coalesce(p_email, '')));
  if uid is null then raise exception 'NOT_FOUND: 가입한 계정의 이메일이 아닙니다' using errcode = 'P0001'; end if;
  if p_role is null then
    if (select role_code from app.dev_project_members where project_id = pid and user_id = uid) = 'master'
       and (select count(*) from app.dev_project_members where project_id = pid and role_code = 'master') = 1 then
      raise exception 'VALIDATION: role: 마지막 master 는 뺄 수 없습니다' using errcode = 'P0001';
    end if;
    delete from app.dev_project_members where project_id = pid and user_id = uid;
  else
    if not exists (select 1 from app.dev_roles where project_id = pid and code = p_role) then raise exception 'VALIDATION: role: 역할을 골라 주세요' using errcode = 'P0001'; end if;
    if uid = me and p_role <> 'master' and (select count(*) from app.dev_project_members where project_id = pid and role_code = 'master') = 1 then
      raise exception 'VALIDATION: role: 마지막 master 의 역할은 바꿀 수 없습니다' using errcode = 'P0001';
    end if;
    insert into app.dev_project_members (project_id, user_id, role_code) values (pid, uid, p_role)
    on conflict (project_id, user_id) do update set role_code = excluded.role_code;
  end if;
  get diagnostics n = row_count;
  perform app.admin_log(me, 'admin_dev_set_member', jsonb_build_object('project', p_project, 'role', p_role, 'removed', p_role is null), n);
  return jsonb_build_object('role', p_role, 'removed', p_role is null);
end $$;

-- ─────────────────────────────────────────────
-- 9) 역할 CLI RPC — 기존 Supabase 로그인 세션(auth.uid()) + 프로젝트 멤버 역할로 권한을 좁힌다.
--    할 수 있는 일: 요청 조회, 처리 결과 기록(승인·반려 제외), 승인된 색인 동기화. 작업 상태·승인은 관리자 화면에서만
-- ─────────────────────────────────────────────
create or replace function public.dev_cli_whoami(p_project text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a record;
begin
  select * into a from app.dev_member(p_project);
  return jsonb_build_object('project', p_project, 'role', a.role_code);
end $$;

-- 내 역할의 작업(읽기만) + 나에게 온·내가 낸 미처리 요청. master 는 전부
create or replace function public.dev_cli_inbox(p_project text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a record;
begin
  select * into a from app.dev_member(p_project);
  return jsonb_build_object(
    'role', a.role_code,
    'tasks', (select coalesce(jsonb_agg(app.dev_task_json(t) order by t.priority, t.updated_at desc), '[]'::jsonb) from app.dev_tasks t
              where t.project_id = a.project_id and t.status in ('planned', 'in_progress', 'in_review', 'blocked', 'awaiting_approval')
                and (a.role_code = 'master' or t.role_code = a.role_code or (t.role_code is null and t.planned_role = a.role_code))),
    'requests', (select coalesce(jsonb_agg(app.dev_request_json(q) order by q.created_at), '[]'::jsonb) from app.dev_requests q
                 where q.project_id = a.project_id and q.status in ('open', 'in_progress', 'conflict', 'on_hold')
                   and (a.role_code = 'master' or q.target_role = a.role_code or q.requester_role = a.role_code)));
end $$;

-- 처리 결과 기록(대상 역할만): start / done / hold / conflict / reopen. 승인·반려 판단은 관리자 화면에서만
create or replace function public.dev_cli_decide_request(p_project text, p_key text, p_action text, p_expected_version integer,
                                                         p_note text, p_evidence text, p_extra jsonb, p_idem uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; prev jsonb; res jsonb; q app.dev_requests; sc text;
begin
  select * into a from app.dev_member(p_project);
  if p_action not in ('start', 'done', 'hold', 'conflict', 'reopen') then
    raise exception 'FORBIDDEN: 승인·반려 판단은 관리자 화면에서 합니다' using errcode = '42501';
  end if;
  select * into q from app.dev_requests where project_id = a.project_id and request_key = p_key;
  if q.id is null or (a.role_code <> 'master' and q.target_role is distinct from a.role_code) then
    raise exception 'NOT_FOUND: 요청을 찾을 수 없습니다' using errcode = 'P0001';
  end if;
  sc := app.dev_idem_scope('cli:' || auth.uid()::text, jsonb_build_array(p_project, p_key, p_action, p_expected_version, p_note, p_evidence, p_extra));
  prev := app.dev_idem_get(p_idem, 'dev_cli_decide_request', sc);
  if prev is not null then return prev; end if;
  res := app.dev_decide_request(a.project_id, p_key, p_action, p_expected_version, a.role_code, p_note, p_evidence, p_extra);
  return app.dev_idem_put(p_idem, 'dev_cli_decide_request', sc, res);
end $$;

-- 문서 동기화(저장소 → DB). master·backend 멤버만. 승인된 뿌리 아래 경로만. 내용이 같으면 판을 늘리지 않는다.
-- 읽기 실패는 p_error 로 기록(원문은 그대로). 원문이 바뀌면 그 문서의 미처리 수정안에 「기준 판 이후 원문이 바뀜」 근거를 남긴다(자동 반영·덮어쓰기 없음)
create or replace function public.dev_cli_sync_doc(p_project text, p_doc jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; d app.dev_docs; p text := p_doc ->> 'path'; c text := p_doc ->> 'content'; sh text; err text := nullif(p_doc ->> 'error', ''); old_sha text; q record;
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
    return jsonb_build_object('path', d.path, 'sha256', d.sha256, 'changed', false, 'error', true);
  end if;
  if c is null then raise exception 'VALIDATION: content: 문서 원문이 필요합니다' using errcode = 'P0001'; end if;
  sh := encode(sha256(convert_to(c, 'UTF8')), 'hex');
  old_sha := d.sha256;
  if d.id is null then
    insert into app.dev_docs (project_id, path, layer, title, program_code, role_code, owner_role, applies_to, content, sha256, source_version, synced_at)
    values (a.project_id, p, p_doc ->> 'layer', coalesce(nullif(p_doc ->> 'title', ''), p), nullif(p_doc ->> 'program', ''), nullif(p_doc ->> 'role', ''),
            nullif(p_doc ->> 'ownerRole', ''), nullif(p_doc ->> 'appliesTo', ''), c, sh, nullif(p_doc ->> 'sourceVersion', ''), now())
    returning * into d;
  else
    update app.dev_docs set layer = p_doc ->> 'layer', title = coalesce(nullif(p_doc ->> 'title', ''), title),
      program_code = nullif(p_doc ->> 'program', ''), role_code = nullif(p_doc ->> 'role', ''), owner_role = nullif(p_doc ->> 'ownerRole', ''),
      applies_to = nullif(p_doc ->> 'appliesTo', ''), content = c, sha256 = sh, source_version = nullif(p_doc ->> 'sourceVersion', ''),
      synced_at = now(), fetch_error = null, fetch_error_at = null
    where id = d.id returning * into d;
  end if;
  insert into app.dev_doc_versions (doc_id, sha256, content, source_version) values (d.id, sh, c, d.source_version) on conflict do nothing;
  if old_sha is not null and old_sha <> sh then
    for q in select r.id from app.dev_requests r
             where r.project_id = a.project_id and r.kind = 'doc_revision' and r.doc_path = p and r.status in ('open', 'in_progress', 'on_hold') and r.base_sha <> sh loop
      insert into app.dev_request_events (request_id, kind, actor, note)
      values (q.id, 'note', a.role_code, '기준 판 이후 원문이 바뀜(' || left(old_sha, 12) || ' → ' || left(sh, 12) || '): 반영 전 「원문과 충돌 확인」 필요');
    end loop;
  end if;
  return jsonb_build_object('path', d.path, 'sha256', sh, 'changed', old_sha is distinct from sh, 'error', false);
end $$;

-- ─────────────────────────────────────────────
-- 10) 권한
-- ─────────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array[
    'app.dev_project_for(text, uuid)', 'app.dev_reject_secrets(text)', 'app.dev_idem_get(uuid, text, text)', 'app.dev_idem_put(uuid, text, text, jsonb)', 'app.dev_idem_scope(text, jsonb)',
    'app.dev_task_transition_ok(text, text)', 'app.dev_task_json(app.dev_tasks)', 'app.dev_request_json(app.dev_requests)',
    'app.dev_transition(uuid, text, text, integer, text, text, jsonb, text, text)', 'app.dev_create_request(uuid, jsonb, text, text)',
    'app.dev_decide_request(uuid, text, text, integer, text, text, text, jsonb)', 'app.dev_member(text)', 'app.dev_seed_project(uuid)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.admin_dev_overview(text)', 'public.admin_dev_list_tasks(text, text, text, text, text, text)', 'public.admin_dev_get_task(text, text)',
    'public.admin_dev_list_requests(text, text, text, text)', 'public.admin_dev_get_request(text, text)', 'public.admin_dev_list_docs(text, text, text)',
    'public.admin_dev_get_doc(text, text)', 'public.admin_dev_revision_bases(text, text)', 'public.admin_dev_upsert_task(text, jsonb, integer, uuid)',
    'public.admin_dev_transition_task(text, text, text, integer, text, jsonb, text, uuid)', 'public.admin_dev_set_deploy(text, text, text, text, text, integer, uuid)',
    'public.admin_dev_create_request(text, jsonb, uuid)', 'public.admin_dev_decide_request(text, text, text, integer, text, text, jsonb, uuid)',
    'public.admin_dev_bootstrap_project(text, text)', 'public.admin_dev_set_member(text, text, text)',
    'public.dev_cli_whoami(text)', 'public.dev_cli_inbox(text)', 'public.dev_cli_decide_request(text, text, text, integer, text, text, jsonb, uuid)',
    'public.dev_cli_sync_doc(text, jsonb)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
