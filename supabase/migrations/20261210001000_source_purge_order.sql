-- TRASH-SWEEP-ORDER-01 자료 영구 삭제 순서 바꾸기(Claude-master msg_4741b6c286ea). 20261209001000·002000 뒤에 적용한다.
-- 문제: 앱이 저장소 파일을 먼저 지우고 기록을 나중에 닫았다(DB 가 STORAGE_REMAINS 로 그 순서를 강제).
--   그 사이에 되살리기가 끼면 「파일 없는 자료」가 목록에 돌아온다(가능성 낮음).
-- 바꾼 것:
--   1) purge_source_asset: 파일이 남아 있어도 기록을 먼저 닫는다(purged_at). 닫힌 뒤에는 되살리기가 거절된다.
--   2) 저장소 delete 정책 함수 source_trash_key_ok: 영구 삭제한 내 파일도 지울 수 있다(휴지통·영구 삭제 둘 다).
--   3) list_purged_source_files: 기록은 닫혔는데 저장소에 남은 내 파일 경로(오래된 순 20개). 앱이 정리 때 다시 지운다.
-- 바뀌지 않는 것: 표·칸·기존 행, 휴지통·되살리기·이름 바꾸기 RPC, delete 정책 본문(경로 첫 폴더 확인 포함).
-- 되돌림: Plan/Claude-Backend-20261210/TRASH-SWEEP-ORDER-01/rollback_20261210001000.sql

create or replace function public.purge_source_asset(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.source_assets%rowtype := app.lock_my_source_asset(p_id);
begin
  if a.deleted_at is null or a.purged_at is not null then
    raise exception 'INVALID_TRANSITION: 휴지통에 있는 자료만 영구 삭제할 수 있습니다' using errcode = 'P0001';
  end if;
  perform set_config('app.source_lifecycle', 'on', true);
  update public.source_assets
     set purged_at = now(), updated_at = now(),
         text_content = case when kind = 'text' then '' else text_content end
   where id = a.id;
  perform set_config('app.source_lifecycle', '', true);
end $$;
revoke execute on function public.purge_source_asset(uuid) from public, anon;
grant execute on function public.purge_source_asset(uuid) to authenticated;

create or replace function app.source_trash_key_ok(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.source_assets s join public.workspaces w on w.id = s.workspace_id
     where s.object_key = p_name and s.kind = 'file' and s.deleted_at is not null
       and w.owner_user_id = auth.uid())
$$;
revoke execute on function app.source_trash_key_ok(text) from public, anon;
grant execute on function app.source_trash_key_ok(text) to authenticated;

create or replace function public.list_purged_source_files() returns setof text
language sql stable security definer set search_path = '' as $$
  select s.object_key
    from public.source_assets s join public.workspaces w on w.id = s.workspace_id
   where w.owner_user_id = auth.uid() and s.kind = 'file' and s.purged_at is not null and s.object_key is not null
     and exists (select 1 from storage.objects o where o.bucket_id = 'source-assets' and o.name = s.object_key)
   order by s.purged_at
   limit 20
$$;
revoke execute on function public.list_purged_source_files() from public, anon;
grant execute on function public.list_purged_source_files() to authenticated;
