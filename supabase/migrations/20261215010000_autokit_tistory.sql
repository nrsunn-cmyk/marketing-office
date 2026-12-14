-- AUTOKIT-TISTORY-01: 티스토리 포스팅(원본 Tistory_Auto_Posting_Kit_v1.01 KIT/schema.sql 의 tistory_* 표).
-- 블로그 표는 쓰지 않는다(티스토리 전용). API 키·뉴스블러 계정·이미지 버킷은 다른 도구와 같이 쓴다.
-- 원본은 회원 본인 행(auth.uid() = user_id)이면 됐지만, 이 앱은 관리자 본인 행만(블로그와 같음).

-- 1) 표: 원본 칸 그대로(30일 자동 삭제는 하지 않으므로 그 칸·작업은 없다)
create table public.autokit_tistory_categories (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null,
  slug       text not null,
  sort_order bigint not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, name),
  unique (user_id, slug),
  unique (id, user_id)
);
create table public.autokit_tistory_authors (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null,
  role       text not null default '',
  avatar_url text,
  created_at timestamptz not null default now(),
  unique (user_id),
  unique (id, user_id)
);
create table public.autokit_tistory_posts (
  id                         bigint generated always as identity primary key,
  user_id                    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title                      text not null,
  excerpt                    text not null default '',
  published_at               date not null default current_date,
  author_id                  bigint not null,
  content                    text not null default '',
  reading_minutes            int not null default 5,
  like_count                 int not null default 0,
  created_at                 timestamptz not null default now(),
  -- 티스토리 입력기(크롬 확장): 보낸 시각 있음 + 상태 없음 = 자동 입력 대기
  extension_handoff_at       timestamptz,
  tistory_input_status       text check (tistory_input_status is null or tistory_input_status in ('in_progress', 'completed', 'publish_ready', 'failed')),
  tistory_input_completed_at timestamptz,
  tistory_input_error        text,
  tistory_run_id             uuid,
  tistory_lease_expires_at   timestamptz,
  tistory_publish            jsonb, -- 발행 설정(카테고리·공개 범위·댓글·홈주제·시점) + automation(자동 발행 기록)
  source                     jsonb, -- 글감 출처
  unique (id, user_id),
  foreign key (author_id, user_id) references public.autokit_tistory_authors (id, user_id) on delete cascade
);
create table public.autokit_tistory_post_categories (
  post_id     bigint not null,
  category_id bigint not null,
  user_id     uuid not null default auth.uid(),
  primary key (post_id, category_id),
  -- 복합 외래키: 글과 카테고리가 같은 회원 것일 때만 묶인다
  foreign key (post_id, user_id) references public.autokit_tistory_posts (id, user_id) on delete cascade,
  foreign key (category_id, user_id) references public.autokit_tistory_categories (id, user_id) on delete cascade
);
create table public.autokit_tistory_candidates (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  source_type  text not null check (source_type in ('http', 'rss', 'perplexity')),
  source_input text not null,
  title        text not null,
  summary      text not null default '',
  keywords     text[] not null default '{}',
  category_id  bigint,
  created_at   timestamptz not null default now(),
  foreign key (category_id, user_id) references public.autokit_tistory_categories (id, user_id) on delete set null (category_id)
);
-- 확장 연결 코드: 원문은 발급 때 한 번만 보여 주고 해시만 둔다
create table public.autokit_tistory_extension_tokens (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  label        text,
  token_hash   text not null unique,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
create index autokit_tistory_posts_user_created on public.autokit_tistory_posts (user_id, created_at desc);
create index autokit_tistory_posts_published on public.autokit_tistory_posts (user_id, published_at desc);
create index autokit_tistory_posts_handoff on public.autokit_tistory_posts (user_id, extension_handoff_at desc) where extension_handoff_at is not null;
create index autokit_tistory_categories_sort on public.autokit_tistory_categories (user_id, sort_order);
create index autokit_tistory_post_categories_category on public.autokit_tistory_post_categories (category_id);
create index autokit_tistory_candidates_user on public.autokit_tistory_candidates (user_id, created_at desc);
create index autokit_tistory_candidates_category on public.autokit_tistory_candidates (category_id);

do $$
declare t text;
begin
  foreach t in array array['autokit_tistory_categories', 'autokit_tistory_authors', 'autokit_tistory_posts', 'autokit_tistory_post_categories', 'autokit_tistory_candidates', 'autokit_tistory_extension_tokens'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for all to authenticated using (user_id = (select auth.uid()) and (select public.admin_whoami())) with check (user_id = (select auth.uid()) and (select public.admin_whoami()))', t || '_own', t);
  end loop;
end $$;

-- 2) 크롬 확장(로그인 없음): 폐기되지 않은 연결 코드의 주인이 지금도 관리자일 때만
create function app.autokit_tistory_ext_user(p_token text) returns uuid
language sql volatile security definer set search_path = '' as $$
  update public.autokit_tistory_extension_tokens t set last_used_at = now()
   where t.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') and t.revoked_at is null
     and exists (select 1 from app.admins a where a.user_id = t.user_id)
  returning t.user_id
$$;

create function public.autokit_tistory_ext_me(p_token text) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.autokit_tistory_ext_user(p_token);
begin
  return (select a.email from auth.users a where a.id = u);
end $$;

-- 30분 안에 보낸 글 중 가장 오래된 1건을 「입력 중」으로 바꾸며 가져간다. 코드가 틀리면 null.
-- 자동 발행을 모르는 옛 확장(p_supports_auto 아님)에는 자동 발행 원고를 주지 않는다(원본 task 규칙)
create function public.autokit_tistory_ext_claim(p_token text, p_supports_auto boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.autokit_tistory_ext_user(p_token); got jsonb;
begin
  if u is null then return null; end if;
  update public.autokit_tistory_posts p
     set tistory_input_status = 'in_progress', tistory_input_completed_at = null, tistory_input_error = null,
         tistory_run_id = gen_random_uuid(), tistory_lease_expires_at = now() + interval '3 minutes'
   where p.id = (select q.id from public.autokit_tistory_posts q
                  where q.user_id = u and q.tistory_input_status is null and q.extension_handoff_at >= now() - interval '30 minutes'
                    and (coalesce(p_supports_auto, false) or q.tistory_publish -> 'automation' ->> 'mode' is null)
                  order by q.extension_handoff_at limit 1 for update skip locked)
  returning jsonb_build_object('id', p.id, 'runId', p.tistory_run_id, 'title', p.title, 'content', p.content, 'handoffAt', p.extension_handoff_at, 'publish', p.tistory_publish) into got;
  return jsonb_build_object('post', got);
end $$;

-- 입력 진행 보고. p_status 'alive' 는 살아 있음 알림. 답: ok | unauthorized | not_found | superseded | conflict | auto
create function public.autokit_tistory_ext_report(p_token text, p_post_id bigint, p_run uuid, p_status text, p_error text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.autokit_tistory_ext_user(p_token); cur public.autokit_tistory_posts;
begin
  if u is null then return 'unauthorized'; end if;
  select * into cur from public.autokit_tistory_posts p where p.id = p_post_id and p.user_id = u and p.extension_handoff_at is not null for update;
  if cur.id is null then return 'not_found'; end if;
  if cur.tistory_run_id is distinct from p_run then return 'superseded'; end if; -- 다시 보낸 글을 옛 실행이 덮지 못한다
  if p_status = 'alive' then
    if cur.tistory_input_status not in ('in_progress', 'completed') then return 'superseded'; end if;
    update public.autokit_tistory_posts set tistory_lease_expires_at = now() + interval '3 minutes' where id = cur.id;
    return 'ok';
  end if;
  -- 발행을 시작한 자동 발행 실행의 결과는 발행 기록(auto-publish)으로만 남긴다
  if cur.tistory_publish -> 'automation' ->> 'mode' = 'auto'
     and coalesce(cur.tistory_publish -> 'automation' ->> 'state', '') in ('publishing', 'uncertain', 'published') then return 'auto'; end if;
  if cur.tistory_input_status = p_status then return 'ok'; end if; -- 응답이 끊긴 뒤의 재보고
  if not coalesce(case p_status
    when 'in_progress' then true
    when 'completed' then cur.tistory_input_status = 'in_progress'
    when 'publish_ready' then cur.tistory_input_status in ('in_progress', 'completed')
    when 'failed' then cur.tistory_input_status in ('in_progress', 'completed')
  end, false) then return 'conflict'; end if;
  update public.autokit_tistory_posts
     set tistory_input_status = p_status,
         tistory_input_completed_at = case when p_status in ('completed', 'publish_ready') then now() end,
         tistory_input_error = case when p_status = 'failed' then nullif(left(trim(p_error), 500), '') end,
         tistory_lease_expires_at = case when p_status in ('in_progress', 'completed') then now() + interval '3 minutes' end
   where id = cur.id;
  return 'ok';
end $$;

-- 자동 발행 기록용 글 읽기(코드 주인 글만). 코드가 틀리면 null, 글이 없으면 {"post": null}
create function public.autokit_tistory_ext_post(p_token text, p_post_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.autokit_tistory_ext_user(p_token); got jsonb;
begin
  if u is null then return null; end if;
  select jsonb_build_object('id', p.id, 'title', p.title, 'content', p.content, 'tistory_publish', p.tistory_publish,
                            'tistory_run_id', p.tistory_run_id, 'tistory_input_status', p.tistory_input_status)
    into got from public.autokit_tistory_posts p where p.id = p_post_id and p.user_id = u;
  return jsonb_build_object('post', got);
end $$;

-- 자동 발행 상태 저장: 같은 실행이고 읽은 뒤 상태가 그대로일 때만 바꾼다(다른 요청이 먼저 바꿨으면 false)
create function public.autokit_tistory_ext_publication(p_token text, p_post_id bigint, p_run uuid, p_prev_state text, p_automation jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.autokit_tistory_ext_user(p_token); hit bigint;
begin
  if u is null or jsonb_typeof(p_automation) is distinct from 'object' or p_automation ->> 'mode' is distinct from 'auto' then return false; end if;
  update public.autokit_tistory_posts p
     set tistory_publish = coalesce(p.tistory_publish, '{}'::jsonb) || jsonb_build_object('automation', p_automation)
   where p.id = p_post_id and p.user_id = u and p.tistory_run_id = p_run
     and p.tistory_publish -> 'automation' ->> 'mode' = 'auto'
     and p.tistory_publish -> 'automation' ->> 'state' = p_prev_state
  returning p.id into hit;
  return hit is not null;
end $$;

revoke execute on function app.autokit_tistory_ext_user(text) from public, anon, authenticated;
revoke execute on function public.autokit_tistory_ext_me(text), public.autokit_tistory_ext_claim(text, boolean),
  public.autokit_tistory_ext_report(text, bigint, uuid, text, text), public.autokit_tistory_ext_post(text, bigint),
  public.autokit_tistory_ext_publication(text, bigint, uuid, text, jsonb) from public;
grant execute on function public.autokit_tistory_ext_me(text), public.autokit_tistory_ext_claim(text, boolean),
  public.autokit_tistory_ext_report(text, bigint, uuid, text, text), public.autokit_tistory_ext_post(text, bigint),
  public.autokit_tistory_ext_publication(text, bigint, uuid, text, jsonb) to anon, authenticated;
