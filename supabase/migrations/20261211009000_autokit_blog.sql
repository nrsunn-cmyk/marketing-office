-- AUTOKIT-RESTORE-01: 블로그 포스팅. API 키·뉴스블러 계정·이미지 버킷은 다른 도구와 같이 쓴다.

-- 1) 표
create table public.autokit_blog_authors (
  id         bigint generated always as identity primary key,
  user_id    uuid not null unique references auth.users (id) on delete cascade,
  name       text not null,
  role       text,
  avatar_url text,
  unique (id, user_id)
);
create table public.autokit_blog_categories (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  name       text not null,
  slug       text not null,
  sort_order integer not null default 0,
  unique (user_id, slug)
);
create table public.autokit_blog_posts (
  id              bigint generated always as identity primary key,
  user_id         uuid not null references auth.users (id) on delete cascade,
  author_id       bigint,
  title           text not null,
  excerpt         text,
  content         text,
  reading_minutes integer,
  published_at    timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  -- 네이버 입력기(크롬 확장): 보낸 시각 있음 + 상태 없음 = 자동 입력 대기
  extension_handoff_at     timestamptz,
  naver_input_status       text check (naver_input_status in ('in_progress', 'completed', 'publish_ready', 'failed')),
  naver_input_completed_at timestamptz,
  naver_input_error        text,
  naver_run_id             uuid,
  naver_lease_expires_at   timestamptz,
  naver_category           jsonb,
  foreign key (author_id, user_id) references public.autokit_blog_authors (id, user_id)
);
create index autokit_blog_posts_user on public.autokit_blog_posts (user_id, published_at desc);
create table public.autokit_blog_post_categories (
  post_id     bigint not null references public.autokit_blog_posts (id) on delete cascade,
  category_id bigint not null references public.autokit_blog_categories (id) on delete cascade,
  primary key (post_id, category_id)
);
create table public.autokit_blog_candidates (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  source_type  text not null check (source_type in ('http', 'rss', 'perplexity')),
  source_input text not null,
  title        text not null,
  summary      text not null default '',
  keywords     text[] not null default '{}',
  category_id  bigint references public.autokit_blog_categories (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index autokit_blog_candidates_user on public.autokit_blog_candidates (user_id, created_at desc);
-- 확장 연결 코드: 원문은 발급 때 한 번만 보여 주고 해시만 둔다
create table public.autokit_blog_extension_tokens (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  label        text,
  token_hash   text not null unique,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);

do $$
declare t text;
begin
  foreach t in array array['autokit_blog_authors', 'autokit_blog_categories', 'autokit_blog_posts', 'autokit_blog_candidates', 'autokit_blog_extension_tokens'] loop
    execute format('create policy %I on public.%I for all to authenticated using (user_id = (select auth.uid()) and (select public.admin_whoami())) with check (user_id = (select auth.uid()) and (select public.admin_whoami()))', t || '_own', t);
  end loop;
  foreach t in array array['autokit_blog_authors', 'autokit_blog_categories', 'autokit_blog_posts', 'autokit_blog_candidates', 'autokit_blog_extension_tokens', 'autokit_blog_post_categories'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
-- 글·카테고리 모두 본인 것일 때만(두 표의 RLS 를 그대로 탄다)
create policy autokit_blog_post_categories_own on public.autokit_blog_post_categories for all to authenticated
  using (exists (select 1 from public.autokit_blog_posts p where p.id = post_id) and exists (select 1 from public.autokit_blog_categories c where c.id = category_id))
  with check (exists (select 1 from public.autokit_blog_posts p where p.id = post_id) and exists (select 1 from public.autokit_blog_categories c where c.id = category_id));

-- 2) 크롬 확장(로그인 없음): 폐기되지 않은 연결 코드의 주인이 지금도 관리자일 때만
create function app.autokit_blog_ext_user(p_token text) returns uuid
language sql volatile security definer set search_path = '' as $$
  update public.autokit_blog_extension_tokens t set last_used_at = now()
   where t.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') and t.revoked_at is null
     and exists (select 1 from app.admins a where a.user_id = t.user_id)
  returning t.user_id
$$;

create function public.autokit_blog_ext_me(p_token text) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.autokit_blog_ext_user(p_token);
begin
  return (select a.email from auth.users a where a.id = u);
end $$;

-- 30분 안에 보낸 글 중 가장 오래된 1건을 「입력 중」으로 바꾸며 가져간다. 코드가 틀리면 null
create function public.autokit_blog_ext_claim(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.autokit_blog_ext_user(p_token); got jsonb;
begin
  if u is null then return null; end if;
  update public.autokit_blog_posts p
     set naver_input_status = 'in_progress', naver_input_completed_at = null, naver_input_error = null,
         naver_run_id = gen_random_uuid(), naver_lease_expires_at = now() + interval '3 minutes'
   where p.id = (select q.id from public.autokit_blog_posts q
                  where q.user_id = u and q.naver_input_status is null and q.extension_handoff_at >= now() - interval '30 minutes'
                  order by q.extension_handoff_at limit 1 for update skip locked)
  returning jsonb_build_object('id', p.id, 'runId', p.naver_run_id, 'title', p.title, 'content', p.content, 'handoffAt', p.extension_handoff_at, 'category', p.naver_category) into got;
  return jsonb_build_object('post', got);
end $$;

-- 입력 진행 보고. p_status 'alive' 는 살아 있음 알림. 답: ok | unauthorized | not_found | superseded | conflict
create function public.autokit_blog_ext_report(p_token text, p_post_id bigint, p_run uuid, p_status text, p_error text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.autokit_blog_ext_user(p_token); cur public.autokit_blog_posts;
begin
  if u is null then return 'unauthorized'; end if;
  select * into cur from public.autokit_blog_posts p where p.id = p_post_id and p.user_id = u and p.extension_handoff_at is not null for update;
  if cur.id is null then return 'not_found'; end if;
  if cur.naver_run_id is distinct from p_run then return 'superseded'; end if; -- 다시 보낸 글을 옛 실행이 덮지 못한다
  if p_status = 'alive' then
    if cur.naver_input_status not in ('in_progress', 'completed') then return 'superseded'; end if;
    update public.autokit_blog_posts set naver_lease_expires_at = now() + interval '3 minutes' where id = cur.id;
    return 'ok';
  end if;
  if cur.naver_input_status = p_status then return 'ok'; end if; -- 응답이 끊긴 뒤의 재보고
  if not coalesce(case p_status
    when 'in_progress' then true
    when 'completed' then cur.naver_input_status = 'in_progress'
    when 'publish_ready' then cur.naver_input_status in ('in_progress', 'completed')
    when 'failed' then cur.naver_input_status in ('in_progress', 'completed')
  end, false) then return 'conflict'; end if;
  update public.autokit_blog_posts
     set naver_input_status = p_status,
         naver_input_completed_at = case when p_status in ('completed', 'publish_ready') then now() end,
         naver_input_error = case when p_status = 'failed' then nullif(left(trim(p_error), 500), '') end,
         naver_lease_expires_at = case when p_status in ('in_progress', 'completed') then now() + interval '3 minutes' end
   where id = cur.id;
  return 'ok';
end $$;

revoke execute on function app.autokit_blog_ext_user(text) from public, anon, authenticated;
revoke execute on function public.autokit_blog_ext_me(text), public.autokit_blog_ext_claim(text), public.autokit_blog_ext_report(text, bigint, uuid, text, text) from public;
grant execute on function public.autokit_blog_ext_me(text), public.autokit_blog_ext_claim(text), public.autokit_blog_ext_report(text, bigint, uuid, text, text) to anon, authenticated;
