-- ADM-A2 (ADMIN-ROADMAP-01 관리자 2차 ②): 공개 상담 → 업무실 고객·프로젝트로 옮기기
-- 주인님 결정(2026-11-30): 옮길 업무실은 주인님 업무실 하나 → 지금 로그인한 관리자가 주인인 업무실(workspaces.owner_user_id, 1인 1업무실)
-- 보고서: Plan/Claude-Backend-20261130/ADM-A2-INQUIRY-CONVERT.md
--
-- 원칙
--   1) 기존 표·함수는 바꾸지 않는다. 연결 표 1개와 관리자 RPC 2개만 더한다.
--   2) 한 상담은 한 번만 옮긴다. 다시 부르면 처음 만든 고객·프로젝트를 돌려준다(created=false).
--   3) 상담 내용(담당자·연락처·서비스·요청 내용·일정·예산·참고 URL)은 고객 설명에 글자로 복사한다(업무실 자료가 된다).
--      상담을 나중에 지워도(개인정보 파기) 고객·프로젝트는 업무 기록으로 남고, 연결 표 줄만 지워진다.
--   4) 열람 기록에는 상담·고객·프로젝트 id 와 참조 번호만(이름·연락처·내용 없음).

create table app.public_inquiry_conversions (
  inquiry_id   uuid primary key references public.public_inquiries (id) on delete cascade,
  ref_code     text not null,
  workspace_id uuid not null references public.workspaces (id),
  client_id    uuid not null,
  project_id   uuid not null,
  converted_by uuid not null references auth.users (id),
  converted_at timestamptz not null default now(),
  foreign key (workspace_id, client_id) references public.clients (workspace_id, id),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id)
);
alter table app.public_inquiry_conversions enable row level security;
revoke all on app.public_inquiry_conversions from public, anon, authenticated;

-- 서비스 코드 → 한글 이름(화면 contract serviceLabel 과 같다)
create or replace function app.public_inquiry_service_label(p_code text) returns text
language sql immutable set search_path = '' as $$
  select case p_code
    when 'homepage' then '홈페이지 제작'
    when 'detail_page' then '상세페이지 제작'
    when 'short_video' then '쇼츠·릴스 영상'
    when 'logo' then '로고 제작'
    when 'ad_image' then '광고·상품 이미지'
    when 'sns_content' then 'SNS 콘텐츠'
    when 'other' then '기타'
    else p_code
  end
$$;
revoke execute on function app.public_inquiry_service_label(text) from public, anon, authenticated;

-- 옮긴 결과(없으면 null)
create or replace function public.admin_public_inquiry_conversion(p_inquiry_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  c  app.public_inquiry_conversions;
begin
  select * into c from app.public_inquiry_conversions x where x.inquiry_id = p_inquiry_id;
  perform app.admin_log(me, 'admin_public_inquiry_conversion', jsonb_build_object('id', p_inquiry_id), case when c.inquiry_id is null then 0 else 1 end);
  if c.inquiry_id is null then return null; end if;
  return jsonb_build_object('clientId', c.client_id, 'projectId', c.project_id, 'convertedAt', c.converted_at,
                            'convertedBy', (select u.email::text from auth.users u where u.id = c.converted_by));
end;
$$;
revoke execute on function public.admin_public_inquiry_conversion(uuid) from public, anon;
grant execute on function public.admin_public_inquiry_conversion(uuid) to authenticated;

-- 옮기기. 고객 이름·프로젝트 제목은 비우면 상담 값으로 채운다(1~200자)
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
  perform app.admin_log(me, 'admin_convert_public_inquiry',
    jsonb_build_object('id', q.id, 'ref_code', q.ref_code, 'client_id', cid, 'project_id', pid, 'created', true), 1);
  return jsonb_build_object('clientId', cid, 'projectId', pid, 'created', true);
end;
$$;
revoke execute on function public.admin_convert_public_inquiry(uuid, text, text) from public, anon;
grant execute on function public.admin_convert_public_inquiry(uuid, text, text) to authenticated;

-- 전화번호 일괄 삭제(개인정보 삭제 요청) 화면용: 고른 상담 가운데 업무실 고객으로 옮긴 것(QA-ADM-B3A2-01 O1, 주인님 결정 2026-11-30)
-- 상담을 지워도 옮긴 고객 설명에는 연락처가 남는다 → 화면이 「고객 정보는 따로 지워야 합니다」와 고객 링크를 보여 준다(고객은 자동 삭제하지 않는다)
create or replace function public.admin_conversions_for_inquiries(p_ids uuid[])
returns table (inquiry_id uuid, client_id uuid, client_name text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := app.assert_admin();
  n  int;
begin
  if cardinality(coalesce(p_ids, '{}')) > 500 then
    raise exception 'VALIDATION: 한 번에 500건까지 확인할 수 있습니다' using errcode = '22023';
  end if;
  return query
    select c.inquiry_id, c.client_id, cl.name
      from app.public_inquiry_conversions c
      join public.clients cl on cl.id = c.client_id
     where c.inquiry_id = any (coalesce(p_ids, '{}'));
  get diagnostics n = row_count;
  perform app.admin_log(me, 'admin_conversions_for_inquiries', jsonb_build_object('ids', cardinality(coalesce(p_ids, '{}'))), n);
end;
$$;
revoke execute on function public.admin_conversions_for_inquiries(uuid[]) from public, anon;
grant execute on function public.admin_conversions_for_inquiries(uuid[]) to authenticated;
