-- ASSET-LIB-02-FIX 자료실 보완(QA-ASSET-LIB-02 D1·D3, Master msg_86e303f7c788). 20261209001000 바로 뒤에 적용한다.
-- D1(중간): 로그인 사용자는 source_assets 를 직접 insert·update 할 수 있다(업로드 상태 갱신용 권한). 그래서
--   크기(bytes)를 줄여 업무실 500MB 상한을 피하거나, 경로(object_key)를 바꾼 뒤 영구 삭제해 실제 파일을 고아로 남길 수 있었다.
--   → 크기·경로·형식·확인값은 확정 뒤 바꿀 수 없게 하고, 파일 자료 줄은 예약·확정 RPC(정의자)로만 만든다.
--   → 저장소 delete 정책에 경로 첫 폴더 = 내 업무실(app.owns_storage_path)도 함께 본다.
-- D3(낮음): 휴지통·영구 삭제 자료를 새 근거로 연결할 수 있었다.
--   → 콘텐츠 기획 근거(content_claim_sources)는 넣을 때 막는다(줄을 넣는 곳은 근거 연결 RPC 뿐).
--   → 전략 근거(artifact_version_refs)는 새 판이 이전 판 근거를 복사하므로, 이 프로젝트에서 이미 근거로 쓰던 자료는 허용하고
--     처음 연결하는 휴지통 자료만 막는다. 이미 있는 근거 기록은 건드리지 않는다.
-- 바뀌지 않는 것: 표·칸·기존 행, 업로드 상태(upload_status)·이름(file_name) 직접 갱신, 휴지통 RPC 동작.
-- 되돌림: Plan/Claude-Backend-20261209/ASSET-LIB-02-FIX/rollback_20261209002000.sql

-- ─────────────────────────────────────────────
-- 1) D1: 보호 트리거 함수 확장(트리거는 20261209001000 의 source_assets_lifecycle 그대로)
-- ─────────────────────────────────────────────
create or replace function app.source_assets_lifecycle_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  via_rpc boolean := coalesce(current_setting('app.source_lifecycle', true), '') = 'on';
begin
  if tg_op = 'INSERT' then
    if (new.deleted_at is not null or new.purged_at is not null) and not via_rpc then
      raise exception 'FORBIDDEN: 휴지통은 정해진 기능으로만 쓸 수 있습니다' using errcode = '42501';
    end if;
    -- 파일 자료는 예약·확정 RPC(정의자, current_user = 함수 주인)로만 만든다. 직접 넣으면 크기·경로를 속일 수 있다
    if new.kind = 'file' and current_user in ('authenticated', 'anon') then
      raise exception 'FORBIDDEN: 파일 자료는 올리기 기능으로만 만들 수 있습니다' using errcode = '42501';
    end if;
    return new;
  end if;
  if old.purged_at is not null and not via_rpc then
    raise exception 'INVALID_TRANSITION: 영구 삭제한 자료는 바꿀 수 없습니다' using errcode = 'P0001';
  end if;
  -- 크기·경로·형식·확인값은 확정 뒤 바뀌지 않는다(어느 경로로도)
  if (new.bytes, new.object_key, new.mime, new.checksum_sha256) is distinct from (old.bytes, old.object_key, old.mime, old.checksum_sha256) then
    raise exception 'FROZEN_COLUMN: 파일 크기·경로·형식·확인값은 바꿀 수 없습니다' using errcode = '42501';
  end if;
  if (new.deleted_at is distinct from old.deleted_at or new.purged_at is distinct from old.purged_at) and not via_rpc then
    raise exception 'FORBIDDEN: 휴지통은 정해진 기능으로만 쓸 수 있습니다' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function app.source_assets_lifecycle_guard() from public, anon, authenticated;

-- 저장소 delete 정책: 경로 첫 폴더가 내 업무실인지도 함께 본다(이중 확인)
drop policy if exists source_assets_objects_delete on storage.objects;
create policy source_assets_objects_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'source-assets' and app.owns_storage_path(name) and app.source_trash_key_ok(name));

-- ─────────────────────────────────────────────
-- 2) D3: 휴지통 자료를 새 근거로 연결하지 않는다
-- ─────────────────────────────────────────────
create or replace function app.reject_trashed_source() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.source_asset_id is null
     or not exists (select 1 from public.source_assets s where s.id = new.source_asset_id and s.deleted_at is not null) then
    return new;
  end if;
  -- 전략 새 판은 이전 판 근거를 복사한다: 이 프로젝트에서 이미 근거로 쓰던 자료면 그대로 둔다
  -- (content_claim_sources 에는 project_id 칸이 없어 표 이름을 먼저 따로 본다. plpgsql 의 and 는 뒤쪽도 평가한다)
  if tg_table_name = 'artifact_version_refs' then
    if exists (select 1 from public.artifact_version_refs r where r.source_asset_id = new.source_asset_id and r.project_id = new.project_id) then
      return new;
    end if;
  end if;
  raise exception 'SOURCE_MISMATCH: 휴지통에 있는 자료는 근거로 쓸 수 없습니다' using errcode = 'P0001';
end $$;
revoke execute on function app.reject_trashed_source() from public, anon, authenticated;

create trigger content_claim_sources_no_trashed before insert on public.content_claim_sources
  for each row execute function app.reject_trashed_source();
create trigger artifact_version_refs_no_trashed before insert on public.artifact_version_refs
  for each row execute function app.reject_trashed_source();
