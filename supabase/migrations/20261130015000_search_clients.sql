-- CLIENT-SEARCH-INDUSTRY-01 D1(Tester QA-CLIENT-SEARCH-01, 2026-11-29): 고객 검색을 한 번의 조회로.
-- 예전: 이름·업종으로 id 를 따로 모은 뒤 .in('id', ids) 로 다시 읽어, 일치가 수백 명이면 GET 주소가 길어져 'URI too long'.
-- 이제: 이 함수 한 번(이름 또는 업종 ILIKE, 이름 순). security invoker → 고객 표 RLS(업무실 구성원만)가 그대로 걸린다.
-- 검색어는 LIKE 이스케이프된 패턴(p_pattern)으로만 들어오고 SQL 문법에 섞이지 않는다(인자 값).
-- 운영 반영 번호는 배포 직전에 맞춘다(배포 migration 순서 규칙).

create or replace function public.search_clients(p_workspace uuid, p_pattern text, p_include_archived boolean default false)
returns table (id uuid, name text, industry text, archived_at timestamptz, updated_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select c.id, c.name, c.industry, c.archived_at, c.updated_at
  from public.clients c
  where c.workspace_id = p_workspace
    and (p_include_archived or c.archived_at is null)
    and (c.name ilike p_pattern or c.industry ilike p_pattern)
  order by c.name
$$;
revoke execute on function public.search_clients(uuid, text, boolean) from public, anon;
grant execute on function public.search_clients(uuid, text, boolean) to authenticated;
