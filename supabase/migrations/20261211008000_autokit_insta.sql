-- AUTOKIT-RESTORE-01: 인스타 자동 포스팅. 예약 실행 토큰·뉴스블러 계정·이미지 버킷은 쓰레드(007000)와 같이 쓴다.

-- 1) 표
create table public.autokit_insta_accounts (
  user_id          uuid primary key references auth.users (id) on delete cascade,
  ig_user_id       text not null,
  ig_username      text,
  page_id          text,
  access_token     text not null, -- 앱이 암호화한 값
  token_expires_at timestamptz,
  auth_method      text not null check (auth_method in ('facebook_login', 'instagram_login')),
  updated_at       timestamptz not null default now()
);
create table public.autokit_insta_posts (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  post_type       text not null default 'feed' check (post_type in ('feed', 'card_news')),
  caption         text not null,
  hashtags        text[] not null default '{}',
  cover_image_url text,
  status          text not null default 'draft' check (status in ('draft', 'scheduled', 'publishing', 'published', 'failed')),
  scheduled_at    timestamptz,
  published_at    timestamptz,
  ig_media_id     text,
  ig_permalink    text,
  error_message   text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, user_id)
);
create index autokit_insta_posts_user on public.autokit_insta_posts (user_id, status, created_at desc);
create table public.autokit_insta_post_slides (
  id               uuid primary key default gen_random_uuid(),
  post_id          uuid not null,
  user_id          uuid not null references auth.users (id) on delete cascade,
  slide_order      integer not null,
  source_paragraph text,
  image_prompt     text,
  image_url        text,
  image_urls       text[] not null default '{}', -- 다시 만든 이미지 기록
  created_at       timestamptz not null default now(),
  unique (post_id, slide_order),
  -- 남의 글에 이미지를 붙일 수 없다
  foreign key (post_id, user_id) references public.autokit_insta_posts (id, user_id) on delete cascade
);
create table public.autokit_insta_candidates (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  source_type  text not null check (source_type in ('http', 'rss', 'perplexity')),
  source_input text not null,
  title        text not null,
  caption      text not null,
  hashtags     text[] not null default '{}',
  keywords     text[] not null default '{}',
  status       text not null default 'collected' check (status in ('collected', 'used')),
  created_at   timestamptz not null default now()
);
create index autokit_insta_candidates_user on public.autokit_insta_candidates (user_id, created_at desc);

create trigger autokit_insta_posts_touch before update on public.autokit_insta_posts for each row execute function app.autokit_touch();

do $$
declare t text;
begin
  foreach t in array array['autokit_insta_accounts', 'autokit_insta_posts', 'autokit_insta_post_slides', 'autokit_insta_candidates'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for all to authenticated using (user_id = (select auth.uid()) and (select public.admin_whoami())) with check (user_id = (select auth.uid()) and (select public.admin_whoami()))', t || '_own', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- 2) 예약 실행(로그인 없음): 토큰 주인이 지금도 관리자일 때만
create function public.autokit_insta_claim(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.autokit_member_scheduler; posts jsonb := '[]';
begin
  s := app.autokit_scheduler('insta', p_token);
  if s.user_id is null then return null; end if;
  -- 발행하다 서버가 죽어 「게시 중」에 멈춘 글. 이미 올라갔을 수 있어 자동으로 다시 올리지 않는다
  update public.autokit_insta_posts p set status = 'failed', error_message = '게시 결과를 확인하지 못했습니다. 실제로 올라갔는지 먼저 확인한 뒤 다시 게시해 주세요.'
   where p.user_id = s.user_id and p.status = 'publishing' and p.updated_at < now() - interval '10 minutes';
  if not s.paused then
    update public.autokit_insta_posts p set status = 'failed', error_message = '예약 시각이 24시간 넘게 지나 자동으로 올리지 않았습니다. 내용을 확인하고 다시 예약하거나 직접 게시해 주세요.'
     where p.user_id = s.user_id and p.status = 'scheduled' and p.scheduled_at < now() - interval '24 hours';
    -- 겹쳐 불려도 먼저 가져간 쪽만 발행한다
    with due as (
      select p.id from public.autokit_insta_posts p where p.user_id = s.user_id and p.status = 'scheduled' and p.scheduled_at <= now()
       order by p.scheduled_at limit 5 for update skip locked
    ), got as (
      update public.autokit_insta_posts p set status = 'publishing', error_message = null from due where p.id = due.id
      returning p.id, p.caption, p.hashtags
    ) select coalesce(jsonb_agg(to_jsonb(got) || jsonb_build_object('image_urls', (
        select coalesce(jsonb_agg(i.image_url order by i.slide_order), '[]') from public.autokit_insta_post_slides i where i.post_id = got.id and i.image_url is not null))), '[]')
      into posts from got;
  end if;
  return jsonb_build_object(
    'userId', s.user_id, 'paused', s.paused, 'posts', posts,
    'cronKey', (select k.api_key from public.autokit_api_keys k where k.user_id = s.user_id and k.provider = 'cronjob_org_api_key'),
    'account', (select to_jsonb(a) from public.autokit_insta_accounts a where a.user_id = s.user_id));
end $$;

create function public.autokit_insta_finish(p_token text, p_post_id uuid, p_result jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.autokit_member_scheduler; ok boolean := coalesce((p_result ->> 'ok')::boolean, false);
begin
  s := app.autokit_scheduler('insta', p_token);
  update public.autokit_insta_posts p
     set status = case when ok then 'published' else 'failed' end,
         published_at = case when ok then now() end,
         ig_media_id = p_result ->> 'mediaId', ig_permalink = p_result ->> 'permalink',
         error_message = case when ok then null else left(coalesce(p_result ->> 'error', '게시에 실패했습니다.'), 500) end
   where p.id = p_post_id and p.user_id = s.user_id and p.status = 'publishing';
end $$;

-- 남은 예약이 없으면 true(이때 켜짐 표시도 내린다)
create function public.autokit_insta_idle(p_token text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare s public.autokit_member_scheduler; idle boolean;
begin
  s := app.autokit_scheduler('insta', p_token);
  if s.user_id is null then return null; end if;
  idle := not exists (select 1 from public.autokit_insta_posts p where p.user_id = s.user_id and p.status in ('scheduled', 'publishing'));
  update public.autokit_member_scheduler m set active = not idle where m.user_id = s.user_id and m.program = 'insta';
  return idle;
end $$;

revoke execute on function public.autokit_insta_claim(text), public.autokit_insta_finish(text, uuid, jsonb), public.autokit_insta_idle(text) from public;
grant execute on function public.autokit_insta_claim(text), public.autokit_insta_finish(text, uuid, jsonb), public.autokit_insta_idle(text) to anon, authenticated;
