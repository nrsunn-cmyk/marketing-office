-- 개발 승인 결과를 담당 역할의 CLI에 보관한다. 수신과 실제 작업 상태는 별개다.
create table app.dev_approval_delivery (
  request_id uuid not null references app.dev_requests(id) on delete cascade,
  request_version integer not null,
  recipient_role text not null,
  decision text not null check (decision in ('approved', 'rejected')),
  decided_at timestamptz not null,
  acknowledged_at timestamptz,
  acknowledged_by uuid references auth.users(id),
  primary key (request_id, request_version)
);
alter table app.dev_approval_delivery enable row level security;
revoke all on app.dev_approval_delivery from public, anon, authenticated;

create function app.dev_queue_approval_decision() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into app.dev_approval_delivery (request_id, request_version, recipient_role, decision, decided_at)
  values (new.id, new.version, coalesce(new.target_role, new.requester_role), new.status, new.decided_at)
  on conflict do nothing;
  return new;
end $$;
revoke all on function app.dev_queue_approval_decision() from public, anon, authenticated;

create trigger dev_approval_decision_delivery
after update of status on app.dev_requests
for each row when (new.kind = 'approval' and new.status in ('approved', 'rejected') and old.status <> new.status)
execute function app.dev_queue_approval_decision();

create function public.admin_dev_tab_counts(p_project text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare pid uuid := app.dev_project_for(p_project, app.assert_admin());
begin
  return jsonb_build_object(
    '/admin/dev-docs', (select count(*) from app.dev_tasks where project_id = pid),
    '/admin/dev-docs/in-progress', (select count(*) from app.dev_tasks where project_id = pid and status in ('in_progress', 'in_review', 'blocked')),
    '/admin/dev-docs/done', (select count(*) from app.dev_tasks where project_id = pid and status = 'done'),
    '/admin/dev-docs/approvals', (select count(*) from app.dev_requests where project_id = pid and kind = 'approval' and status in ('open', 'on_hold')),
    '/admin/dev-docs/planned', (select count(*) from app.dev_tasks where project_id = pid and status in ('planned', 'rejected')),
    '/admin/dev-docs/requests', (select count(*) from app.dev_requests where project_id = pid and status in ('open', 'in_progress', 'conflict', 'on_hold')),
    '/admin/dev-docs/guides', (select count(*) from app.dev_docs where project_id = pid)
  );
end $$;

create function public.admin_dev_approval_deliveries(p_project text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare pid uuid := app.dev_project_for(p_project, app.assert_admin());
begin
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'key', q.request_key, 'taskKey', t.task_key, 'role', r.recipient_role, 'status', r.decision,
    'decidedAt', r.decided_at, 'acknowledgedAt', r.acknowledged_at
  ) order by r.decided_at desc), '[]'::jsonb)
  from app.dev_approval_delivery r
  join app.dev_requests q on q.id = r.request_id and q.version = r.request_version
  left join app.dev_tasks t on t.id = q.task_id
  where q.project_id = pid);
end $$;

create function public.dev_cli_request_approval(
  p_project text, p_key text, p_title text, p_scope text, p_body text, p_idem uuid
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a record;
  task app.dev_tasks;
  idem_scope text;
  outcome jsonb;
begin
  select * into a from app.dev_member(p_project);
  if p_key is null or p_key !~ '^[A-Z0-9][A-Z0-9-]{1,63}$' then
    raise exception 'VALIDATION: key: 올바른 작업 ID를 입력해 주세요' using errcode = 'P0001';
  end if;
  if length(btrim(coalesce(p_title, ''))) not between 1 and 200
     or length(btrim(coalesce(p_scope, ''))) not between 1 and 1000
     or length(coalesce(p_body, '')) > 4000 then
    raise exception 'VALIDATION: scope: 승인할 범위와 제목을 길이에 맞게 적어 주세요' using errcode = 'P0001';
  end if;
  perform app.dev_reject_secrets(concat_ws(' ', p_title, p_scope, p_body));
  perform pg_advisory_xact_lock(hashtextextended(a.project_id::text || ':' || p_key, 0));
  idem_scope := app.dev_idem_scope('cli:' || auth.uid()::text, jsonb_build_array(p_project, p_key, p_title, p_scope, p_body));
  outcome := app.dev_idem_get(p_idem, 'dev_cli_request_approval', idem_scope);
  if outcome is not null then return outcome; end if;
  select * into task from app.dev_tasks where project_id = a.project_id and task_key = p_key for update;
  if task.id is null then
    insert into app.dev_tasks (project_id, task_key, title, role_code)
    values (a.project_id, p_key, btrim(p_title), a.role_code) returning * into task;
    insert into app.dev_task_events (task_id, kind, to_status, actor)
    values (task.id, 'created', task.status, a.role_code);
  elsif a.role_code <> 'master' and coalesce(task.role_code, task.planned_role) is distinct from a.role_code then
    raise exception 'NOT_FOUND: 내 역할의 작업을 찾을 수 없습니다' using errcode = 'P0001';
  end if;
  if task.status = 'planned' then
    perform app.dev_transition(a.project_id, p_key, 'awaiting_approval', task.version, a.role_code, null, '[]'::jsonb, null, null);
  elsif task.status <> 'awaiting_approval' then
    raise exception 'CONFLICT: 예정 또는 승인 대기 상태의 작업에서 승인 요청을 등록할 수 있습니다' using errcode = 'P0001';
  end if;
  if exists (select 1 from app.dev_requests q where q.task_id = task.id and q.kind = 'approval'
    and q.status in ('open', 'on_hold') and q.scope is distinct from btrim(p_scope)) then
    raise exception 'CONFLICT: 이 작업의 다른 승인 요청이 아직 대기 중입니다' using errcode = 'P0001';
  end if;
  outcome := app.dev_create_request(a.project_id, jsonb_build_object(
    'kind', 'approval', 'taskKey', p_key, 'title', btrim(p_title), 'scope', btrim(p_scope),
    'body', nullif(p_body, ''), 'targetRole', coalesce(task.role_code, task.planned_role, a.role_code)
  ), a.role_code, a.role_code);
  return app.dev_idem_put(p_idem, 'dev_cli_request_approval', idem_scope, outcome);
end $$;

create function app.dev_cli_pending_decisions(p_project_id uuid, p_recipient_role text) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'key', q.request_key, 'taskKey', t.task_key, 'role', r.recipient_role,
    'status', r.decision, 'version', r.request_version, 'title', q.title,
    'scope', q.scope, 'decisionNote', q.decision_note, 'decidedAt', r.decided_at
  ) order by r.decided_at), '[]'::jsonb)
  from app.dev_approval_delivery r
  join app.dev_requests q on q.id = r.request_id and q.version = r.request_version
  left join app.dev_tasks t on t.id = q.task_id
  where q.project_id = p_project_id and r.recipient_role = p_recipient_role and r.acknowledged_at is null;
$$;
revoke all on function app.dev_cli_pending_decisions(uuid, text) from public, anon, authenticated;

-- 이전 CLI의 inbox 결과를 유지하며, 담당 역할에 도착한 결정만 함께 반환한다.
alter function public.dev_cli_inbox(text) set schema app;
alter function app.dev_cli_inbox(text) rename to dev_cli_inbox_existing;
revoke all on function app.dev_cli_inbox_existing(text) from public, anon, authenticated;

create function public.dev_cli_inbox(p_project text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a record;
begin
  select * into a from app.dev_member(p_project);
  return app.dev_cli_inbox_existing(p_project) || jsonb_build_object(
    'approvalDecisions', app.dev_cli_pending_decisions(a.project_id, a.role_code)
  );
end $$;

create function public.dev_cli_ack_approval(p_project text, p_key text, p_version integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; request uuid; acknowledged timestamptz;
begin
  select * into a from app.dev_member(p_project);
  select q.id into request from app.dev_requests q
  where q.project_id = a.project_id and q.request_key = p_key and q.version = p_version
  for update;
  update app.dev_approval_delivery
  set acknowledged_at = coalesce(acknowledged_at, now()), acknowledged_by = coalesce(acknowledged_by, auth.uid())
  where request_id = request and request_version = p_version and recipient_role = a.role_code
  returning acknowledged_at into acknowledged;
  if acknowledged is null then
    raise exception 'NOT_FOUND: 이 역할이 확인할 승인 결과가 없습니다' using errcode = 'P0001';
  end if;
  return jsonb_build_object('key', p_key, 'version', p_version, 'acknowledgedAt', acknowledged);
end $$;

create function public.dev_cli_update_task(p_project text, p_key text, p_action text, p_commit text, p_files jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; task app.dev_tasks; submission_evidence jsonb;
begin
  select * into a from app.dev_member(p_project);
  select * into task from app.dev_tasks where project_id = a.project_id and task_key = p_key for update;
  if task.id is null or (a.role_code <> 'master' and coalesce(task.role_code, task.planned_role) is distinct from a.role_code) then
    raise exception 'NOT_FOUND: 내 역할의 작업을 찾을 수 없습니다' using errcode = 'P0001';
  end if;
  if p_action = 'start' then
    if task.status <> 'planned' or exists (select 1 from app.dev_requests q where q.task_id = task.id
      and q.kind = 'approval' and q.status in ('open', 'on_hold')) then
      raise exception 'CONFLICT: 승인 대기 작업은 결정이 끝난 뒤 착수해 주세요' using errcode = 'P0001';
    end if;
    return app.dev_transition(a.project_id, p_key, 'in_progress', task.version, a.role_code, null, '[]'::jsonb, null, null);
  end if;
  if p_action <> 'submit' or p_action is null or p_commit is null or p_commit !~ '^[0-9a-f]{40}$' then
    raise exception 'VALIDATION: action: 착수 또는 제출을 선택하고 제출에는 커밋을 적어 주세요' using errcode = 'P0001';
  end if;
  submission_evidence := jsonb_build_array(jsonb_build_object('type', 'commit', 'ref', p_commit));
  perform public.dev_cli_record_task_files(p_project, p_key, p_commit, p_files);
  if task.status = 'in_review' and submission_evidence = (
    select e.evidence from app.dev_task_events e where e.task_id = task.id and e.kind = 'submitted' order by e.id desc limit 1
  ) then
    return app.dev_task_json(task);
  end if;
  return app.dev_transition(a.project_id, p_key, 'in_review', task.version, a.role_code, null, submission_evidence, null, null);
end $$;

-- CLI가 커밋에서 확인한 파일 경로와 변경 종류를 작업 이력에 추가한다.
create function public.dev_cli_record_task_files(p_project text, p_key text, p_commit text, p_files jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; task app.dev_tasks; prior app.dev_task_events; ev jsonb;
begin
  select * into a from app.dev_member(p_project);
  select * into task from app.dev_tasks where project_id = a.project_id and task_key = p_key for update;
  if task.id is null or (a.role_code <> 'master' and coalesce(task.role_code, task.planned_role) is distinct from a.role_code) then
    raise exception 'NOT_FOUND: 내 역할의 작업을 찾을 수 없습니다' using errcode = 'P0001';
  end if;
  if p_commit is null or p_commit !~ '^[0-9a-f]{40}$' or jsonb_typeof(p_files) is distinct from 'array' then
    raise exception 'VALIDATION: files: 커밋과 파일 목록이 필요합니다' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_files) not between 1 and 200 or exists (
    select 1 from jsonb_array_elements(p_files) f where jsonb_typeof(f) is distinct from 'object'
      or coalesce(f ->> 'status', '') not in ('A', 'M', 'D', 'T')
      or length(coalesce(f ->> 'path', '')) not between 1 and 350
      or f ->> 'path' ~ '(^/|^[A-Za-z]:|\\|[[:cntrl:]]|(^|/)\.\.?(/|$))'
      or f ->> 'path' ~* '(^|/)(\.env[^/]*|[^/]*(secret|credential|private[_-]?key)[^/]*|[^/]*\.(pem|pfx|p12|key))$'
  ) then
    raise exception 'VALIDATION: files: 승인된 저장소 상대 경로의 파일 목록이 필요합니다' using errcode = 'P0001';
  end if;
  ev := jsonb_build_array(jsonb_build_object('type', 'commit', 'ref', p_commit)) ||
    (select jsonb_agg(jsonb_build_object('type', 'file', 'ref', f ->> 'path', 'note', f ->> 'status') order by f ->> 'path')
      from jsonb_array_elements(p_files) f);
  select * into prior from app.dev_task_events where task_id = task.id and kind = 'note'
    and evidence @> jsonb_build_array(jsonb_build_object('type', 'commit', 'ref', p_commit)) limit 1;
  if prior.id is not null then
    if prior.evidence is distinct from ev then
      raise exception 'CONFLICT: 이 커밋의 다른 파일 목록이 이미 연결돼 있습니다' using errcode = 'P0001';
    end if;
    return jsonb_build_object('key', p_key, 'commit', p_commit, 'alreadyRecorded', true);
  end if;
  insert into app.dev_task_events (task_id, kind, actor, note, evidence)
  values (task.id, 'note', a.role_code, 'CLI 변경 파일 연결', ev);
  return jsonb_build_object('key', p_key, 'commit', p_commit, 'alreadyRecorded', false);
end $$;

revoke all on function public.admin_dev_tab_counts(text), public.admin_dev_approval_deliveries(text),
  public.dev_cli_request_approval(text, text, text, text, text, uuid), public.dev_cli_inbox(text),
  public.dev_cli_ack_approval(text, text, integer), public.dev_cli_record_task_files(text, text, text, jsonb),
  public.dev_cli_update_task(text, text, text, text, jsonb)
from public, anon, authenticated;
grant execute on function public.admin_dev_tab_counts(text), public.admin_dev_approval_deliveries(text),
  public.dev_cli_request_approval(text, text, text, text, text, uuid), public.dev_cli_inbox(text),
  public.dev_cli_ack_approval(text, text, integer), public.dev_cli_record_task_files(text, text, text, jsonb),
  public.dev_cli_update_task(text, text, text, text, jsonb)
to authenticated;
