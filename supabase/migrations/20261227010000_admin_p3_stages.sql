-- ADMIN-P3-STAGES-01 관리자 제작 현황에 디자인 자산·영상·PPT·검수·납품 개수를 더한다(20261121003000 교체).
-- 새 칸(맨 뒤): design_assets, video_plans, ppt_decks, qa_reviews, deliveries = 보관하지 않은 건수.
-- pending_approvals: 확정 전(작성 중·수정 요청) 검수 회차 수. 최근 활동 시각은 일곱 단계 모두에서 가장 늦은 때.
-- 바뀌지 않는 것: 표·데이터, 관리자 확인, 열람 기록 1행, 권한, 사용자 글 0바이트. 제작 브리프가 있는 프로젝트만 나오는 것도 같다.
-- 돌려주는 칸이 달라 create or replace 로 바꿀 수 없어 같은 트랜잭션에서 지우고 다시 만든다.
-- 적용 순서: DB 먼저, 앱 다음(지금 앱은 늘어난 칸을 읽지 않는다).
-- 되돌리기: 이 함수를 drop 하고 20261121003000 의 함수·권한을 다시 실행한다.

drop function public.admin_p3_progress(integer);
create function public.admin_p3_progress(p_limit integer default 200)
returns table (
  workspace_id uuid, workspace_name text, owner_email text, project_id uuid,
  briefs_drafting integer, briefs_ready integer, briefs_archived integer,
  web_docs_drafting integer, web_docs_reviewed integer, web_docs_archived integer, web_versions integer,
  stale_briefs integer, stale_web_docs integer,
  brief_limit_reached boolean, web_version_limit_reached integer,
  pending_approvals integer,
  last_activity_at timestamptz,
  design_assets integer, video_plans integer, ppt_decks integer, qa_reviews integer, deliveries integer
)
-- 열람 기록(INSERT)을 남기므로 VOLATILE(기본). 기존 관리자 RPC 와 같다
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  n  integer;
begin
  if p_limit is null or p_limit not between 1 and 500 then
    raise exception 'VALIDATION: 개수는 1~500 이어야 합니다' using errcode = '22023';
  end if;
  return query
  with b as (
    -- 제작 브리프가 하나라도 있는 프로젝트만(P3 를 시작한 곳)
    select pb.workspace_id, pb.project_id,
           count(*) filter (where pb.archived_at is null and pb.status = 'drafting')::int as drafting,
           count(*) filter (where pb.archived_at is null and pb.status = 'ready')::int as ready,
           count(*) filter (where pb.archived_at is not null)::int as archived,
           count(*) filter (where pb.archived_at is null and pb.strategy_version_id is distinct from a.approved_version_id)::int as stale,
           max(pb.updated_at) as last_at
      from public.production_briefs pb
      join public.artifacts a on a.id = pb.strategy_artifact_id
     group by pb.workspace_id, pb.project_id
  ), d as (
    select wd.project_id,
           count(*) filter (where wd.archived_at is null and wd.status = 'drafting')::int as drafting,
           count(*) filter (where wd.archived_at is null and wd.status = 'reviewed')::int as reviewed,
           count(*) filter (where wd.archived_at is not null)::int as archived,
           coalesce(sum(wd.current_version_no), 0)::int as versions,
           count(*) filter (where wd.archived_at is null and wd.source_brief_revision <> pb.revision)::int as stale,
           count(*) filter (where wd.archived_at is null and wd.current_version_no >= 100)::int as full_docs,
           max(wd.updated_at) as last_at
      from public.web_copy_docs wd
      join public.production_briefs pb on pb.id = wd.production_brief_id
     group by wd.project_id
  ), da as (
    select x.project_id, count(*) filter (where x.archived_at is null)::int as active, max(x.updated_at) as last_at
      from public.design_assets x group by x.project_id
  ), vp as (
    select x.project_id, count(*) filter (where x.archived_at is null)::int as active, max(x.updated_at) as last_at
      from public.video_plans x group by x.project_id
  ), pd as (
    select x.project_id, count(*) filter (where x.archived_at is null)::int as active, max(x.updated_at) as last_at
      from public.ppt_decks x group by x.project_id
  ), qa as (
    select x.project_id, count(*) filter (where x.archived_at is null)::int as active,
           count(*) filter (where x.archived_at is null and x.status in ('drafting', 'fix_requested'))::int as pending,
           max(x.updated_at) as last_at
      from public.qa_reviews x group by x.project_id
  ), dl as (
    select x.project_id, count(*) filter (where x.archived_at is null)::int as active, max(x.updated_at) as last_at
      from public.delivery_bundles x group by x.project_id
  )
  select w.id, w.name, u.email::text, b.project_id,
         b.drafting, b.ready, b.archived,
         coalesce(d.drafting, 0), coalesce(d.reviewed, 0), coalesce(d.archived, 0), coalesce(d.versions, 0),
         b.stale, coalesce(d.stale, 0),
         (b.drafting + b.ready) >= 10,
         coalesce(d.full_docs, 0),
         coalesce(qa.pending, 0),
         greatest(b.last_at, d.last_at, da.last_at, vp.last_at, pd.last_at, qa.last_at, dl.last_at),
         coalesce(da.active, 0), coalesce(vp.active, 0), coalesce(pd.active, 0), coalesce(qa.active, 0), coalesce(dl.active, 0)
    from b
    join public.workspaces w on w.id = b.workspace_id
    left join auth.users u on u.id = w.owner_user_id
    left join d on d.project_id = b.project_id
    left join da on da.project_id = b.project_id
    left join vp on vp.project_id = b.project_id
    left join pd on pd.project_id = b.project_id
    left join qa on qa.project_id = b.project_id
    left join dl on dl.project_id = b.project_id
   order by greatest(b.last_at, d.last_at, da.last_at, vp.last_at, pd.last_at, qa.last_at, dl.last_at) desc nulls last, w.id, b.project_id
   limit p_limit;
  get diagnostics n = row_count;
  perform app.admin_log(me, 'admin_p3_progress', jsonb_build_object('limit', p_limit), n);
end $$;
revoke execute on function public.admin_p3_progress(integer) from public, anon;
grant execute on function public.admin_p3_progress(integer) to authenticated;
