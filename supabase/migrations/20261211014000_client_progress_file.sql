-- FLOW-D-MY-FILE-LINK-01: 로그인 고객의 파일 받기 확인
-- 공개 조건은 public_progress_file_grant(20261201007000)와 같다. 경로만 돌려주고 링크는 서버가 만든다(고객은 저장소를 직접 못 읽는다).
-- 되돌리기: drop function public.client_progress_file(uuid, uuid);
create or replace function public.client_progress_file(p_inquiry_id uuid, p_item_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare e text := app.client_gate(p_inquiry_id);
begin
  if p_inquiry_id is null then e := coalesce(e, 'NOT_FOUND'); end if;
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  return coalesce(
    (select jsonb_build_object('ok', true, 'storage_key', i.file_key, 'file_name', i.file_name)
       from app.request_project_items i join app.request_projects p on p.id = i.project_id
      where i.id = p_item_id and p.inquiry_id = p_inquiry_id and i.hidden_at is null and i.client_visible and i.file_key is not null),
    jsonb_build_object('ok', false, 'error', 'NOT_FOUND'));
end $$;
revoke execute on function public.client_progress_file(uuid, uuid) from public, anon;
grant execute on function public.client_progress_file(uuid, uuid) to authenticated;
