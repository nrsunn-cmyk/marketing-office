-- AUTOKIT-WP-01: 워드프레스·구글 블로그 자동화(원본 WP_Blogger_Auto_Kit_v1.01 KIT/schema.sql).
-- 원본과 다른 점: 표는 관리자 본인 것만(RLS admin_whoami), 원본 서비스 키 대신 로그인한 관리자 권한으로 쓴다.
--   user_api_keys → 공용 autokit_api_keys(앱 암호화), integration_catalog(읽기 전용 2줄) → 없앰(앱 코드가 플랫폼 2개만 받음),
--   연결 토큰·응용 비밀번호는 앱이 암호화해 둔다. 30일 정리는 매일 Cron(서비스 키) 대신 관리자가 화면을 열 때 본인 것만.

-- 1) 표
create table public.autokit_wp_accounts (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  platform           text not null check (platform in ('wordpress', 'blogger')),
  external_id        text not null,
  username           text,
  access_token       text not null, -- 앱이 암호화한 값(워드프레스 응용 비밀번호·구글 액세스 토큰)
  refresh_token      text,          -- 앱이 암호화한 값
  token_expires_at   timestamptz,
  refresh_expires_at timestamptz,
  granted_scopes     text[] not null default '{}',
  auth_method        text,
  app_ref            text,
  extra              jsonb not null default '{}'::jsonb,
  is_default         boolean not null default true,
  needs_reconnect    boolean not null default false,
  last_checked_at    timestamptz,
  connected_via      text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (user_id, platform, external_id)
);
create index autokit_wp_accounts_user_platform on public.autokit_wp_accounts (user_id, platform);

create table public.autokit_wp_posts (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  platform         text not null check (platform in ('wordpress', 'blogger')),
  account_id       uuid references public.autokit_wp_accounts (id) on delete set null,
  blog_ref         text check (char_length(blog_ref) <= 300),
  blog_name        text check (char_length(blog_name) <= 200),
  topic            text check (char_length(topic) <= 500),
  title            text not null default '' check (char_length(title) <= 300),
  html             text not null default '' check (char_length(html) <= 300000),
  excerpt          text check (char_length(excerpt) <= 320),
  slug             text check (char_length(slug) <= 200),
  tags             text[] not null default '{}',
  category_ids     integer[] not null default '{}',
  images           jsonb not null default '[]'::jsonb,
  mode             text check (mode in ('draft', 'publish', 'schedule')),
  scheduled_at     timestamptz,
  status           text not null default 'writing'
    check (status in ('writing', 'ready', 'publishing', 'draft', 'published', 'scheduled', 'failed', 'uncertain')),
  remote_id        text check (char_length(remote_id) <= 100),
  remote_url       text check (char_length(remote_url) <= 1000),
  error_code       text check (char_length(error_code) <= 40),
  error_detail     text check (char_length(error_detail) <= 400),
  published_at     timestamptz,
  keep_images      boolean not null default false,
  expires_at       timestamptz default (now() + interval '30 days'),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  image_expires_at timestamptz,
  source_bundle    jsonb check (source_bundle is null or jsonb_typeof(source_bundle) = 'object')
);
create index autokit_wp_posts_owner on public.autokit_wp_posts (user_id, created_at desc);
create index autokit_wp_posts_sweep on public.autokit_wp_posts (expires_at) where expires_at is not null;
create index autokit_wp_posts_image_sweep on public.autokit_wp_posts (image_expires_at) where image_expires_at is not null;

-- 글감 보관함(모은 날+30일)
create table public.autokit_wp_materials (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  source_slug text not null check (source_slug in ('wp-blogger-auto')),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default (now() + interval '30 days'),
  updated_at  timestamptz not null default clock_timestamp(),
  candidate   jsonb not null check (jsonb_typeof(candidate) = 'object'),
  check (expires_at > created_at and expires_at <= created_at + interval '30 days')
);
create index autokit_wp_materials_owner_created on public.autokit_wp_materials (user_id, created_at desc);
create index autokit_wp_materials_expiry on public.autokit_wp_materials (expires_at);

-- 글감 분류(원본 blog_content_categories)
create table public.autokit_wp_categories (
  user_id    uuid not null references auth.users (id) on delete cascade,
  id         text not null check (char_length(id) <= 80),
  name       text not null check (char_length(name) <= 60),
  slug       text not null default '' check (char_length(slug) <= 80),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['autokit_wp_accounts', 'autokit_wp_posts', 'autokit_wp_materials', 'autokit_wp_categories'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for all to authenticated using (user_id = (select auth.uid()) and (select public.admin_whoami())) with check (user_id = (select auth.uid()) and (select public.admin_whoami()))', t || '_own', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- 2) 원고 이미지(원본 wba-images 와 같은 설정). 구글 블로그 본문이 주소로 불러가서 공개 버킷이다(주소는 추측할 수 없는 값).
--    경로 <user_id>/<post_id>/<칸>-<시각>.<확장자>. 올리기·지우기는 관리자 본인 폴더만
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('autokit-wp-images', 'autokit-wp-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;
create policy autokit_wp_images_own on storage.objects for all to authenticated
  using (bucket_id = 'autokit-wp-images' and split_part(name, '/', 1) = (select auth.uid())::text and (select public.admin_whoami()))
  with check (bucket_id = 'autokit-wp-images' and split_part(name, '/', 1) = (select auth.uid())::text and (select public.admin_whoami()));

-- 3) 여러 글감 수정·삭제를 한 번에(저장 버전이 다르면 전체 취소). 원본 blog_edit_collected_materials.
--    원본은 서비스 키 전용. 앱은 관리자 본인 권한(RLS)으로 부르므로 p_owner 가 본인일 때만
create function public.autokit_wp_edit_materials(p_owner uuid, p_changes jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare change jsonb; current_row public.autokit_wp_materials;
begin
  if p_owner is null or p_owner is distinct from (select auth.uid()) or p_changes is null
     or jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) > 500 then raise exception 'invalid_changes'; end if;
  if exists (select 1 from jsonb_array_elements(p_changes) e
              where jsonb_typeof(e.value) is distinct from 'object'
                 or e.value->>'id' is null or e.value->>'revision' is null
                 or (coalesce(e.value->>'delete', '') <> 'true' and jsonb_typeof(e.value->'fields') is distinct from 'object')) then
    raise exception 'invalid_changes';
  end if;
  if (select count(*) <> count(distinct value->>'id') from jsonb_array_elements(p_changes)) then raise exception 'duplicate_changes'; end if;
  for change in select value from jsonb_array_elements(p_changes) order by value->>'id' loop
    select * into current_row from public.autokit_wp_materials
      where id = (change->>'id')::uuid and user_id = p_owner and expires_at > now() for update;
    if not found or current_row.updated_at is distinct from (change->>'revision')::timestamptz then raise exception 'source_conflict'; end if;
    if change->>'delete' = 'true' then
      delete from public.autokit_wp_materials where id = current_row.id and user_id = p_owner;
    else
      update public.autokit_wp_materials set candidate = candidate || (change->'fields'),
        updated_at = greatest(clock_timestamp(), current_row.updated_at + interval '1 microsecond')
        where id = current_row.id and user_id = p_owner;
    end if;
  end loop;
end $$;

-- 4) 30일 정리(원본 wba_cleanup) — 미발행 원고 30일·발행 원고 1년·만료 글감. 지울 이미지 경로를 돌려준다(파일은 앱이 지움).
--    원본은 서비스 키로 모든 회원을. 앱은 부른 관리자 본인 것만
create function public.autokit_wp_cleanup() returns table (image_path text)
language plpgsql security invoker set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if me is null or not (select public.admin_whoami()) then return; end if;
  delete from public.autokit_wp_materials m where m.user_id = me and m.expires_at < now();
  return query
  with gone as (
    delete from public.autokit_wp_posts p
     where p.user_id = me
       and ((not p.keep_images and p.expires_at is not null and p.expires_at < now()
             and not (p.status = 'scheduled' and p.scheduled_at is not null and p.scheduled_at > now()))
         or (p.keep_images and p.image_expires_at is not null and p.image_expires_at < now()))
    returning p.images
  )
  select (img ->> 'path')::text
    from gone, jsonb_array_elements(gone.images) as img
   where img ? 'path';
end $$;

revoke execute on function public.autokit_wp_edit_materials(uuid, jsonb), public.autokit_wp_cleanup() from public, anon;
grant execute on function public.autokit_wp_edit_materials(uuid, jsonb), public.autokit_wp_cleanup() to authenticated;
