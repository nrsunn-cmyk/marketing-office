-- 워드프레스 원고는 직접 삭제한다. 구글 블로그와 공용 글감의 자동 정리는 유지한다.
create or replace function public.autokit_wp_cleanup() returns table (image_path text)
language plpgsql security invoker set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if me is null or not (select public.admin_whoami()) then return; end if;
  delete from public.autokit_wp_materials m where m.user_id = me and m.expires_at < now();
  return query
  with gone as (
    delete from public.autokit_wp_posts p
     where p.user_id = me and p.platform = 'blogger'
       and ((not p.keep_images and p.expires_at is not null and p.expires_at < now()
             and not (p.status = 'scheduled' and p.scheduled_at is not null and p.scheduled_at > now()))
         or (p.keep_images and p.image_expires_at is not null and p.image_expires_at < now()))
    returning p.images
  )
  select (img ->> 'path')::text
    from gone, jsonb_array_elements(gone.images) as img
   where img ? 'path';
end $$;
