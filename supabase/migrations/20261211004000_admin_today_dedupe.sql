-- ADMIN-HOME-TODAY-02: 「오늘 할 일」 통합 목록 중복 제거(Front msg_837d8211be66, Codex 결정 msg_71e9bc72628f)
--   새 상담(new)이면서 오늘까지 연락할(overdue) 상담이 목록에 두 줄로 나오던 것을 연락(overdue) 한 줄로만.
--   - counts 의 세 숫자(newInquiries·overdueContacts·staleProjects)는 카드별 숫자라 그대로 둔다.
--   - counts.total 추가 = 중복 없는 통합 건수(overdue ∪ new 상담 수 + stale 수). 목록 「더 있음」 판단용.
--   - items 는 중복을 먼저 지운 뒤 10건으로 자른다(그래야 10건이 찬다).
-- 본문은 20261211003000 과 같고 위 두 곳만 바뀐다. 되돌림: 20261211003000 본문으로 다시 만들기.

create or replace function public.admin_today_summary() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me    uuid := app.assert_admin();
  today date := app.kst_today();
  c_new int;
  c_due int;
  c_stale int;
  c_new_only int;
  items jsonb;
begin
  select count(*)::int into c_new from public.public_inquiries q where q.status = 'new';
  select count(*)::int into c_due from app.public_inquiry_followups f join public.public_inquiries q on q.id = f.inquiry_id
   where f.next_contact_on <= today and q.status <> 'closed';
  select count(*)::int into c_stale from app.request_projects p
   where p.stage not in ('completed', 'stopped') and p.stage_changed_at < now() - interval '3 days';
  -- 연락 목록에도 있는 신규 상담은 통합 건수에서 한 번만 센다
  select count(*)::int into c_new_only from public.public_inquiries q
   where q.status = 'new'
     and not exists (select 1 from app.public_inquiry_followups f where f.inquiry_id = q.id and f.next_contact_on <= today);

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
          from public.public_inquiries q
         where q.status = 'new'
           and not exists (select 1 from app.public_inquiry_followups f where f.inquiry_id = q.id and f.next_contact_on <= today)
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
  return jsonb_build_object('counts', jsonb_build_object('newInquiries', c_new, 'overdueContacts', c_due, 'staleProjects', c_stale, 'total', c_due + c_new_only + c_stale), 'items', items);
end $$;
revoke execute on function public.admin_today_summary() from public, anon;
grant execute on function public.admin_today_summary() to authenticated;
