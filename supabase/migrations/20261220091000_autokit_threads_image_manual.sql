-- 새 쓰레드 이미지에만 적용한다. 기존 파일은 사용 이력을 확인할 수 없으므로 등록하지 않는다.
create table public.autokit_threads_images (
  path text primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  externally_exposed boolean not null default false,
  state text not null default 'ready' check (state in ('ready', 'deleting', 'deleted'))
);
alter table public.autokit_threads_images enable row level security;
revoke all on public.autokit_threads_images from public, anon, authenticated;

create function public.autokit_threads_image_register(p_path text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or not public.admin_whoami() or p_path is null
     or p_path !~ ('^' || me::text || '/threads/[0-9a-f-]{36}\.(jpg|png)$') then
    raise exception 'invalid_image_path';
  end if;
  insert into public.autokit_threads_images (path, owner_id) values (p_path, me);
end $$;

-- 경로에 쓰는 ASCII 문자만 복원한다. 쿼리 문자열이나 복사된 공개 주소도 보존 쪽으로 처리한다.
create function app.autokit_threads_image_text(p_text text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(string_agg(case when m[1] is not null then chr(get_byte(decode(m[1], 'hex'), 0)) else m[2] end, '' order by ord), '')
    from regexp_matches(coalesce(p_text, ''), '%([2-7][0-9a-f])|([^%]+|%)', 'gi') with ordinality as t(m, ord)
$$;

create function app.autokit_threads_image_ref_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ref record;
declare refs text := app.autokit_threads_image_text(concat_ws(' ', new.image_url, new.content));
begin
  for ref in
    select r.path, r.owner_id, r.state
      from public.autokit_threads_images r
     where r.path in (select m[1] from regexp_matches(refs, '([0-9a-f-]{36}/threads/[0-9a-f-]{36}\.(?:jpg|png))', 'g') as x(m))
     order by r.path
     for update
  loop
    if ref.state <> 'ready' or ref.owner_id <> new.user_id then raise exception 'threads_image_unavailable'; end if;
    if new.status in ('publishing', 'published') then
      update public.autokit_threads_images set externally_exposed = true where path = ref.path and not externally_exposed;
    end if;
  end loop;
  return new;
end $$;
create trigger autokit_threads_image_ref_guard before insert or update of image_url, content, user_id, status
on public.autokit_threads_posts for each row execute function app.autokit_threads_image_ref_guard();

create function app.autokit_threads_image_has_ref(p_path text, p_owner uuid) returns boolean
language sql security definer set search_path = '' as $$
  select exists (
    select 1 from public.autokit_threads_posts p where p.user_id = p_owner
      and strpos(app.autokit_threads_image_text(concat_ws(' ', p.image_url, p.content)), p_path) > 0
  )
$$;

create function public.autokit_threads_images_for_cleanup(p_offset integer default 0)
returns table(path text, created_at timestamptz, retry boolean)
language sql security definer set search_path = '' as $$
  select r.path, r.created_at, r.state = 'deleting'
    from public.autokit_threads_images r
   where r.owner_id = auth.uid() and public.admin_whoami() and not r.externally_exposed
     and (r.state = 'deleting' or (
       r.state = 'ready' and r.created_at < now() - interval '3 hours'
       and exists (select 1 from storage.objects o where o.bucket_id = 'autokit-post-images' and o.name = r.path and o.created_at < now() - interval '1 hour')
       and not app.autokit_threads_image_has_ref(r.path, r.owner_id)
     ))
   order by (r.state = 'deleting') desc, r.created_at, r.path
   limit 26 offset greatest(p_offset, 0)
$$;

create function public.autokit_threads_image_begin_delete(p_path text, p_confirmed boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
declare r public.autokit_threads_images;
begin
  if me is null or not public.admin_whoami() or p_confirmed is distinct from true then return 'blocked'; end if;
  select * into r from public.autokit_threads_images where path = p_path and owner_id = me for update;
  if not found or r.externally_exposed then return 'blocked'; end if;
  if r.state = 'deleted' then return 'deleted'; end if;
  if app.autokit_threads_image_has_ref(r.path, me) then return 'blocked'; end if;
  if r.state = 'ready' then
    if r.created_at >= now() - interval '3 hours' or not exists (
      select 1 from storage.objects o where o.bucket_id = 'autokit-post-images' and o.name = r.path and o.created_at < now() - interval '1 hour'
    ) then return 'blocked'; end if;
    update public.autokit_threads_images set state = 'deleting' where path = r.path;
  end if;
  return 'deleting';
end $$;

create function public.autokit_threads_image_finish_delete(p_path text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare r public.autokit_threads_images;
begin
  if auth.uid() is null or not public.admin_whoami() then return false; end if;
  select * into r from public.autokit_threads_images where path = p_path and owner_id = auth.uid() for update;
  if not found or r.state = 'ready' then return false; end if;
  if exists (select 1 from storage.objects o where o.bucket_id = 'autokit-post-images' and o.name = r.path) then return false; end if;
  update public.autokit_threads_images set state = 'deleted' where path = r.path;
  return true;
end $$;

create function app.autokit_threads_image_storage_allowed(p_path text, p_state text) returns boolean
language sql security definer set search_path = '' as $$
  select exists (
    select 1 from public.autokit_threads_images r where r.path = p_path and r.owner_id = auth.uid()
      and r.state = p_state and not r.externally_exposed
      and (p_state <> 'ready' or r.created_at >= now() - interval '10 minutes')
  )
$$;
-- 기존 공용 정책은 다른 경로에서 유지한다. 쓰레드 전용 경로에서는 등록된 업로드와 예약된 삭제만 허용한다.
create policy autokit_threads_image_insert on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'autokit-post-images' or split_part(name, '/', 2) <> 'threads'
    or app.autokit_threads_image_storage_allowed(name, 'ready'));
create policy autokit_threads_image_update on storage.objects as restrictive for update to authenticated
  using (bucket_id <> 'autokit-post-images' or split_part(name, '/', 2) <> 'threads')
  with check (bucket_id <> 'autokit-post-images' or split_part(name, '/', 2) <> 'threads');
create policy autokit_threads_image_delete on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'autokit-post-images' or split_part(name, '/', 2) <> 'threads'
    or app.autokit_threads_image_storage_allowed(name, 'deleting'));

revoke execute on function app.autokit_threads_image_ref_guard(), app.autokit_threads_image_has_ref(text, uuid),
  app.autokit_threads_image_storage_allowed(text, text) from public, anon, authenticated;
grant execute on function app.autokit_threads_image_storage_allowed(text, text) to authenticated;
revoke execute on function public.autokit_threads_image_register(text), public.autokit_threads_images_for_cleanup(integer),
  public.autokit_threads_image_begin_delete(text, boolean), public.autokit_threads_image_finish_delete(text) from public, anon, authenticated;
grant execute on function public.autokit_threads_image_register(text), public.autokit_threads_images_for_cleanup(integer),
  public.autokit_threads_image_begin_delete(text, boolean), public.autokit_threads_image_finish_delete(text) to authenticated;
