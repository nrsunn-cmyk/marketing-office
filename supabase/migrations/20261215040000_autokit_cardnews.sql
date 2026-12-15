-- AUTOKIT-CARDNEWS-01(1단계): 인스타 원본(Insta_Auto_Posting_Kit_v1.11) 카드뉴스 스튜디오.
-- 원본은 배포처 공용 DB 의 cns_projects·cns_templates·member_watch_accounts·버킷 cardnews-images 를 썼고 ZIP 스키마에 정의가 없다.
-- 열은 원본 코드(api/projects·api/templates·remake/collect)가 읽고 쓰는 것에서 거꾸로 맞췄다.
-- 원본과 다른 점: 표·파일은 관리자 본인 것만(RLS admin_whoami), 서비스 키 대신 로그인한 관리자 권한으로 쓴다.
-- 2단계(인스타 게시·예약, 원본 cns_insta_posts)는 이 migration 에 없다.

-- 1) 표
create table public.autokit_cardnews_projects (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  title      text not null default '' check (char_length(title) <= 200),
  data       jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index autokit_cardnews_projects_owner on public.autokit_cardnews_projects (user_id, updated_at desc);

create table public.autokit_cardnews_templates (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 40),
  style      jsonb not null default '{}'::jsonb check (jsonb_typeof(style) = 'object'),
  created_at timestamptz not null default now()
);
create index autokit_cardnews_templates_owner on public.autokit_cardnews_templates (user_id, created_at desc);

-- 경쟁 계정 즐겨찾기(원본 공용 표 member_watch_accounts 의 instagram 줄). 계정 이름만 둔다
create table public.autokit_cardnews_watch_accounts (
  user_id    uuid not null references auth.users (id) on delete cascade,
  handle     text not null check (handle ~ '^[a-z0-9._]{1,30}$'),
  created_at timestamptz not null default now(),
  primary key (user_id, handle)
);

do $$
declare t text;
begin
  foreach t in array array['autokit_cardnews_projects', 'autokit_cardnews_templates', 'autokit_cardnews_watch_accounts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for all to authenticated using (user_id = (select auth.uid()) and (select public.admin_whoami())) with check (user_id = (select auth.uid()) and (select public.admin_whoami()))', t || '_own', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- 2) 배경 이미지(원본 cardnews-images 와 같은 설정). 화면이 공개 주소로 그리고 저장 값도 공개 주소라 공개 버킷이다(주소는 추측할 수 없는 값).
--    경로 <user_id>/<uuid>.<확장자>. 올리기·지우기는 관리자 본인 폴더만
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('autokit-cardnews-images', 'autokit-cardnews-images', true, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
create policy autokit_cardnews_images_own on storage.objects for all to authenticated
  using (bucket_id = 'autokit-cardnews-images' and split_part(name, '/', 1) = (select auth.uid())::text and (select public.admin_whoami()))
  with check (bucket_id = 'autokit-cardnews-images' and split_part(name, '/', 1) = (select auth.uid())::text and (select public.admin_whoami()));
