-- DEV-TASKS-SYNC-01 (CLIENT-PROGRESS-01 P6): 점유판(WORKBOARD.md) → 개발 문서 관리 작업 표 동기화
-- 주인님 지시(2026-12-01): 「개발 문서 관리 화면 데이터가 왜 0이야 — 데이터를 같이 동기화해서 맞출 수 있도록 해」
--
-- 원칙
--   1) 역할 CLI 가 점유판을 읽어 보낸 줄(작업 번호·제목·역할·진행 중/완료)을 작업 표에 넣거나 갱신한다.
--   2) 동기화로 생긴 작업은 출처를 'workboard' 로 표시한다. 관리자 화면에서 만든 작업(출처 'manual')은 같은 번호라도 바꾸지 않는다(건너뜀 수만 알려 준다).
--   3) 출처가 workboard 인 작업만 상태를 점유판에 맞춰 바로 바꾼다(진행 중/완료). 승인·검수 흐름은 관리자 화면 작업에만 적용된다.
--   4) 바뀔 때마다 이력(dev_task_events, actor 'sync:workboard')을 남긴다. 비밀값 모양이 든 줄은 그 줄만 건너뛴다.
--   5) master·backend 역할만 부를 수 있다(문서 동기화와 같다). 한 번에 500줄까지.

alter table app.dev_tasks add column source text not null default 'manual' check (source in ('manual', 'workboard'));

create or replace function public.dev_cli_sync_tasks(p_project text, p_tasks jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a        record;
  x        jsonb;
  k        text;
  t        text;
  r        text;
  s        text;
  sess     text;
  cur      app.dev_tasks;
  created  int := 0;
  updated  int := 0;
  same     int := 0;
  manual   text[] := '{}';
  rejected text[] := '{}';
  invalid  int := 0;
begin
  select * into a from app.dev_member(p_project);
  if a.role_code not in ('master', 'backend') then
    raise exception 'FORBIDDEN: 작업 동기화는 master·backend 역할만 합니다' using errcode = '42501';
  end if;
  if jsonb_typeof(p_tasks) is distinct from 'array' or jsonb_array_length(p_tasks) > 500 then
    raise exception 'VALIDATION: tasks: 작업 목록은 배열로 500줄까지 보냅니다' using errcode = 'P0001';
  end if;

  for x in select * from jsonb_array_elements(p_tasks) loop
    k := upper(btrim(coalesce(x ->> 'key', '')));
    t := left(btrim(regexp_replace(coalesce(x ->> 'title', ''), '\s+', ' ', 'g')), 200);
    s := x ->> 'status';
    sess := nullif(left(btrim(coalesce(x ->> 'session', '')), 60), '');
    r := nullif(x ->> 'role', '');
    if k !~ '^[A-Z0-9][A-Z0-9-]{1,63}$' or t = '' or s not in ('in_progress', 'done') then
      invalid := invalid + 1;
      continue;
    end if;
    if r is not null and not exists (select 1 from app.dev_roles d where d.project_id = a.project_id and d.code = r) then
      r := null;
    end if;
    begin
      perform app.dev_reject_secrets(t);
      perform app.dev_reject_secrets(sess);
    exception when others then
      rejected := rejected || k;
      continue;
    end;

    select * into cur from app.dev_tasks d where d.project_id = a.project_id and d.task_key = k for update;
    if cur.id is null then
      insert into app.dev_tasks (project_id, task_key, title, role_code, planned_role, session, status, source, completed_at)
      values (a.project_id, k, t, r, r, sess, s, 'workboard', case when s = 'done' then now() end)
      returning * into cur;
      insert into app.dev_task_events (task_id, kind, from_status, to_status, actor, note)
      values (cur.id, 'created', null, s, 'sync:workboard', '점유판에서 가져옴');
      created := created + 1;
    elsif cur.source <> 'workboard' then
      manual := manual || k;
    elsif cur.title is distinct from t or cur.role_code is distinct from r or cur.session is distinct from sess or cur.status is distinct from s then
      update app.dev_tasks d
         set title = t, role_code = r, planned_role = coalesce(d.planned_role, r), session = sess, status = s,
             completed_at = case when s = 'done' then coalesce(d.completed_at, now()) else null end,
             version = d.version + 1, updated_at = now()
       where d.id = cur.id;
      insert into app.dev_task_events (task_id, kind, from_status, to_status, actor, note)
      values (cur.id,
              case when cur.status = s then 'updated' when s = 'done' then 'completed' when cur.status = 'done' then 'reopened' else 'started' end,
              cur.status, s, 'sync:workboard', '점유판에 맞춤');
      updated := updated + 1;
    else
      same := same + 1;
    end if;
    cur := null;
  end loop;

  return jsonb_build_object('created', created, 'updated', updated, 'unchanged', same, 'invalid', invalid,
                            'skippedManual', to_jsonb(manual), 'rejected', to_jsonb(rejected));
end $$;
revoke execute on function public.dev_cli_sync_tasks(text, jsonb) from public, anon;
grant execute on function public.dev_cli_sync_tasks(text, jsonb) to authenticated;
