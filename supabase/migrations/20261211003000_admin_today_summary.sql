-- ADMIN-HOME-TODAY-01: 관리자 첫 화면(/admin) 「오늘 할 일」 요약(Front 요청 msg_29bb9ab41cbe, Master 범위 msg_4304f5d85b59)
-- 새 읽기 함수 하나만 더한다. 기존 목록 함수·표·감사 기록 방식은 바꾸지 않는다.
--
-- 조건(기존 화면과 같은 기준)
--   overdue: 다음 연락일 <= 오늘(KST, app.kst_today) 이고 종료(closed)가 아닌 상담 = admin_list_public_inquiries_due 와 같다
--   new:     public_inquiries.status = 'new'
--   stale:   단계가 completed·stopped 가 아니고 단계 바뀐 지 3일 넘음 = admin_list_request_projects 의 stale 과 같다
-- 돌려줌: { counts: {newInquiries, overdueContacts, staleProjects}, items: [최대 10, overdue → new → stale] }
--   항목에는 업체명·서비스 이름(한글 표시값)·작업 제목만(연락처·메모·메시지 없음).
-- 감사 기록: 업체명이 들어가므로 부를 때마다 1줄(admin_today_summary). 기록에는 개수만 남기고 업체명은 남기지 않는다.
--   (개수만 주는 admin_public_inquiry_new_count 는 기록하지 않는 관례 — 이 함수는 이름이 들어가서 남긴다)

create or replace function public.admin_today_summary() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me    uuid := app.assert_admin();
  today date := app.kst_today();
  c_new int;
  c_due int;
  c_stale int;
  items jsonb;
begin
  select count(*)::int into c_new from public.public_inquiries q where q.status = 'new';
  select count(*)::int into c_due from app.public_inquiry_followups f join public.public_inquiries q on q.id = f.inquiry_id
   where f.next_contact_on <= today and q.status <> 'closed';
  select count(*)::int into c_stale from app.request_projects p
   where p.stage not in ('completed', 'stopped') and p.stage_changed_at < now() - interval '3 days';

  select coalesce(jsonb_agg(x.j order by x.grp, x.ord1, x.ord2), '[]'::jsonb) into items
    from (
      select * from (
        select 1 as grp, f.next_contact_on::timestamptz as ord1, q.created_at as ord2,
               jsonb_build_object('kind', 'overdue', 'id', q.id, 'companyName', q.company_name,
                                  'title', (select string_agg(coalesce(app.public_inquiry_service_label(v), v), ', ' order by o) from unnest(q.services) with ordinality as t(v, o)), 'at', to_char(f.next_contact_on, 'YYYY-MM-DD')) as j
          from app.public_inquiry_followups f join public.public_inquiries q on q.id = f.inquiry_id
         where f.next_contact_on <= today and q.status <> 'closed'
        union all
        select 2, q.created_at, q.created_at,
               jsonb_build_object('kind', 'new', 'id', q.id, 'companyName', q.company_name,
                                  'title', (select string_agg(coalesce(app.public_inquiry_service_label(v), v), ', ' order by o) from unnest(q.services) with ordinality as t(v, o)), 'at', q.created_at)
          from public.public_inquiries q where q.status = 'new'
        union all
        select 3, p.stage_changed_at, p.created_at,
               jsonb_build_object('kind', 'stale', 'id', p.id, 'companyName', i.company_name,
                                  'title', p.title, 'at', p.stage_changed_at, 'stage', p.stage)
          from app.request_projects p join public.public_inquiries i on i.id = p.inquiry_id
         where p.stage not in ('completed', 'stopped') and p.stage_changed_at < now() - interval '3 days'
      ) u
      order by u.grp, u.ord1, u.ord2
      limit 10
    ) x;

  perform app.admin_log(me, 'admin_today_summary', jsonb_build_object('new', c_new, 'overdue', c_due, 'stale', c_stale), jsonb_array_length(items));
  return jsonb_build_object('counts', jsonb_build_object('newInquiries', c_new, 'overdueContacts', c_due, 'staleProjects', c_stale), 'items', items);
end $$;
revoke execute on function public.admin_today_summary() from public, anon;
grant execute on function public.admin_today_summary() to authenticated;
