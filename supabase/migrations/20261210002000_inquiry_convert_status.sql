-- P5-CONVERT-STATUS-01 (주인님 결정 P5, Claude-master msg_0a95c73ac3d1): 상담을 업무실로 옮길 때 상태가 '신규(new)'면 '연락함(contacted)'으로.
--   - 이미 contacted·quoted·closed 면 그대로(뒤로 가지 않음). 이미 옮긴 상담을 다시 부를 때(created=false)도 그대로.
--   - 바꾸는 방법은 admin_set_public_inquiry_status 와 같다: status_changed_at·by·updated_at 를 채우고 같은 이름으로 감사 기록(via=convert).
--     상태가 바뀌면 기존 트리거 request_follow_inquiry_status 가 의뢰 진행 단계(received→consulting)도 맞춘다(수동 변경과 같음).
--   - 본문은 20261130011000_inquiry_convert.sql 과 같고, 연결 기록 뒤 상태 블록 하나만 더했다. 표·칸·권한 변경 없음.
-- 되돌림: Plan/Claude-Backend-20261210/P5-CONVERT-STATUS-01/rollback_20261210002000.sql (20261130011000 본문으로 다시 만들기)

create or replace function public.admin_convert_public_inquiry(p_inquiry_id uuid, p_client_name text default null, p_project_title text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me     uuid := app.assert_admin();
  ws     uuid;
  q      public.public_inquiries;
  c      app.public_inquiry_conversions;
  cname  text;
  ptitle text;
  svc    text;
  descr  text;
  cid    uuid;
  pid    uuid;
begin
  select w.id into ws from public.workspaces w where w.owner_user_id = me;
  if ws is null then
    raise exception 'VALIDATION: 지금 관리자 계정에 업무실이 없습니다. 업무실을 먼저 만든 뒤 옮겨 주세요' using errcode = '22023';
  end if;
  select * into q from public.public_inquiries x where x.id = p_inquiry_id for update;
  if q.id is null then
    raise exception 'NOT_FOUND: 상담 접수를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  -- 이미 옮겼으면 처음 결과(두 번 눌러도 하나만)
  select * into c from app.public_inquiry_conversions x where x.inquiry_id = q.id;
  if c.inquiry_id is not null then
    perform app.admin_log(me, 'admin_convert_public_inquiry', jsonb_build_object('id', q.id, 'ref_code', q.ref_code, 'created', false), 0);
    return jsonb_build_object('clientId', c.client_id, 'projectId', c.project_id, 'created', false);
  end if;

  cname := coalesce(nullif(btrim(coalesce(p_client_name, '')), ''), q.company_name);
  if char_length(cname) > 200 then raise exception 'VALIDATION: 고객 이름은 200자 이하로 입력해 주세요' using errcode = '22023'; end if;
  select string_agg(app.public_inquiry_service_label(s), ', ' order by o) into svc from unnest(q.services) with ordinality as t(s, o);
  ptitle := coalesce(nullif(btrim(coalesce(p_project_title, '')), ''), left(q.company_name || ' · ' || coalesce(svc, '상담'), 200));
  if char_length(ptitle) > 200 then raise exception 'VALIDATION: 프로젝트 제목은 200자 이하로 입력해 주세요' using errcode = '22023'; end if;

  descr := concat_ws(E'\n',
    '공개 상담 ' || q.ref_code || '에서 옮김(' || to_char(q.created_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI') || ' 접수)',
    '담당자: ' || q.contact_name,
    '연락처: ' || q.phone,
    '서비스: ' || coalesce(svc, '') || coalesce(' (' || q.other_service || ')', ''),
    case when q.desired_timeline is not null then '희망 일정: ' || q.desired_timeline end,
    case when q.budget_range is not null then '예산: ' || q.budget_range end,
    case when q.reference_url is not null then '참고 URL(고객이 적은 주소, 열기 전 확인): ' || q.reference_url end,
    '요청 내용:',
    q.message);

  insert into public.clients (workspace_id, name, description) values (ws, cname, descr) returning id into cid;
  insert into public.projects (workspace_id, client_id, kind, title) values (ws, cid, 'client', ptitle) returning id into pid;
  insert into app.public_inquiry_conversions (inquiry_id, ref_code, workspace_id, client_id, project_id, converted_by)
  values (q.id, q.ref_code, ws, cid, pid, me);
  -- P5: 신규 상담만 '연락함'으로(뒤로 가지 않음). 감사 기록은 수동 상태 변경과 같은 이름
  if q.status = 'new' then
    update public.public_inquiries x
       set status = 'contacted', status_changed_at = now(), status_changed_by = me, updated_at = now()
     where x.id = q.id;
    perform app.admin_log(me, 'admin_set_public_inquiry_status', jsonb_build_object('id', q.id, 'from', 'new', 'to', 'contacted', 'via', 'convert'), 1);
  end if;
  perform app.admin_log(me, 'admin_convert_public_inquiry',
    jsonb_build_object('id', q.id, 'ref_code', q.ref_code, 'client_id', cid, 'project_id', pid, 'created', true), 1);
  return jsonb_build_object('clientId', cid, 'projectId', pid, 'created', true);
end;
$$;
revoke execute on function public.admin_convert_public_inquiry(uuid, text, text) from public, anon;
grant execute on function public.admin_convert_public_inquiry(uuid, text, text) to authenticated;
