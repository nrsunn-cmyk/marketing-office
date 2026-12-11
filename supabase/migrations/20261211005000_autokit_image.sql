-- AUTOKIT-RESTORE-01: 관리자 자동화 도구 공용 API 키 + 이미지 분석 기록.
-- 모두 「관리자 본인 것」만 읽고 쓴다. API 키는 앱이 암호화한 값만 들어온다.
create table public.autokit_api_keys (
  user_id    uuid not null references auth.users (id) on delete cascade,
  provider   text not null check (provider ~ '^[a-z_]{2,30}$'),
  api_key    text not null check (api_key like 'v1.%' and length(api_key) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, provider)
);

create table public.autokit_sda_analyses (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  title        text not null default '새 분석',
  mode         text not null default 'replicate' check (mode in ('replicate', 'mutate')),
  guidance     text not null default '',
  engine       jsonb not null,
  image_path   text not null,
  aspect_ratio text not null default '1:1',
  palette      jsonb not null default '[]'::jsonb,
  result       jsonb not null,
  history      jsonb not null default '[]'::jsonb,
  check_spots  jsonb not null default '[]'::jsonb,
  check_trend  jsonb not null default '[]'::jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index autokit_sda_analyses_user_created on public.autokit_sda_analyses (user_id, created_at desc);

alter table public.autokit_api_keys enable row level security;
alter table public.autokit_sda_analyses enable row level security;
create policy autokit_api_keys_own on public.autokit_api_keys for all to authenticated
  using (user_id = (select auth.uid()) and (select public.admin_whoami()))
  with check (user_id = (select auth.uid()) and (select public.admin_whoami()));
create policy autokit_sda_analyses_own on public.autokit_sda_analyses for all to authenticated
  using (user_id = (select auth.uid()) and (select public.admin_whoami()))
  with check (user_id = (select auth.uid()) and (select public.admin_whoami()));
revoke all on public.autokit_api_keys, public.autokit_sda_analyses from public, anon, authenticated;
grant select, insert, update, delete on public.autokit_api_keys, public.autokit_sda_analyses to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('autokit-images', 'autokit-images', false, 5242880, array['image/webp', 'image/jpeg', 'image/png']);
create policy autokit_images_select on storage.objects for select to authenticated
  using (bucket_id = 'autokit-images' and split_part(name, '/', 1) = (select auth.uid())::text and (select public.admin_whoami()));
create policy autokit_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'autokit-images' and split_part(name, '/', 1) = (select auth.uid())::text and (select public.admin_whoami()));
create policy autokit_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'autokit-images' and split_part(name, '/', 1) = (select auth.uid())::text and (select public.admin_whoami()));
