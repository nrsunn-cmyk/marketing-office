-- AUTOKIT-RESTORE-01: 쓰레드 자동 포스팅. 표는 관리자 본인 것만, 예약 실행은 예약 전용 토큰(해시)으로만.

-- 1) 표
create table public.autokit_threads_accounts (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  threads_user_id text not null,
  username        text,
  access_token    text not null, -- 앱이 암호화한 값
  token_expires_at timestamptz,
  updated_at      timestamptz not null default now()
);
create table public.autokit_threads_posts (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  content           text not null,
  image_url         text,
  video_filename    text,
  status            text not null default 'draft' check (status in ('draft', 'scheduled', 'publishing', 'published', 'failed')),
  scheduled_at      timestamptz,
  threads_post_id   text,
  threads_permalink text,
  error_message     text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index autokit_threads_posts_user on public.autokit_threads_posts (user_id, status, created_at desc);
-- 「게시 중」에서 멈춘 글을 가려내려면 마지막 변경 시각이 필요하다
create function app.autokit_touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
revoke execute on function app.autokit_touch() from public, anon, authenticated;
create trigger autokit_threads_posts_touch before update on public.autokit_threads_posts for each row execute function app.autokit_touch();
create table public.autokit_threads_categories (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  name       text not null,
  color      text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create table public.autokit_threads_candidates (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  source_type  text not null check (source_type in ('http', 'rss', 'perplexity')),
  source_input text not null,
  title        text not null,
  content      text not null,
  keywords     text[] not null default '{}',
  status       text not null default 'collected' check (status in ('collected', 'used')),
  category_id  uuid references public.autokit_threads_categories (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index autokit_threads_candidates_user on public.autokit_threads_candidates (user_id, created_at desc);
create table public.autokit_newsblur_accounts (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  password text not null -- 앱이 암호화한 값
);
create table public.autokit_member_scheduler (
  user_id    uuid not null references auth.users (id) on delete cascade,
  program    text not null check (program ~ '^[a-z]{2,20}$'),
  token_hash text unique,
  active     boolean not null default false,
  paused     boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, program)
);

do $$
declare t text;
begin
  foreach t in array array['autokit_threads_accounts', 'autokit_threads_posts', 'autokit_threads_categories', 'autokit_threads_candidates', 'autokit_newsblur_accounts', 'autokit_member_scheduler'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for all to authenticated using (user_id = (select auth.uid()) and (select public.admin_whoami())) with check (user_id = (select auth.uid()) and (select public.admin_whoami()))', t || '_own', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- 2) 글 이미지. Meta 서버가 주소로 가져가야 해서 공개 버킷이다(주소는 추측할 수 없는 값). 올리기·목록·지우기는 관리자 본인 폴더만
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('autokit-post-images', 'autokit-post-images', true, 20971520, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;
create policy autokit_post_images_own on storage.objects for all to authenticated
  using (bucket_id = 'autokit-post-images' and split_part(name, '/', 1) = (select auth.uid())::text and (select public.admin_whoami()))
  with check (bucket_id = 'autokit-post-images' and split_part(name, '/', 1) = (select auth.uid())::text and (select public.admin_whoami()));

-- 3) 예약 실행(로그인 없음): 토큰 주인이 지금도 관리자일 때만
create function app.autokit_scheduler(p_program text, p_token text) returns public.autokit_member_scheduler
language sql stable security definer set search_path = '' as $$
  select s from public.autokit_member_scheduler s join app.admins a on a.user_id = s.user_id
   where s.program = p_program and s.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
$$;
revoke execute on function app.autokit_scheduler(text, text) from public, anon, authenticated;

create function public.autokit_threads_claim(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.autokit_member_scheduler; posts jsonb := '[]';
begin
  s := app.autokit_scheduler('threads', p_token);
  if s.user_id is null then return null; end if;
  -- 발행하다 서버가 죽어 「게시 중」에 멈춘 글. 이미 올라갔을 수 있어 자동으로 다시 올리지 않는다
  update public.autokit_threads_posts p set status = 'failed', error_message = '게시 결과를 확인하지 못했습니다. 실제로 올라갔는지 먼저 확인한 뒤 다시 게시해 주세요.'
   where p.user_id = s.user_id and p.status = 'publishing' and p.updated_at < now() - interval '10 minutes';
  if not s.paused then
    update public.autokit_threads_posts p set status = 'failed', error_message = '예약 시각이 24시간 넘게 지나 자동으로 올리지 않았습니다. 내용을 확인하고 다시 예약하거나 직접 게시해 주세요.'
     where p.user_id = s.user_id and p.status = 'scheduled' and p.scheduled_at < now() - interval '24 hours';
    -- 겹쳐 불려도 먼저 가져간 쪽만 발행한다
    with due as (
      select p.id from public.autokit_threads_posts p where p.user_id = s.user_id and p.status = 'scheduled' and p.scheduled_at <= now()
       order by p.scheduled_at limit 5 for update skip locked
    ), got as (
      update public.autokit_threads_posts p set status = 'publishing', error_message = null from due where p.id = due.id
      returning p.id, p.content, p.image_url
    ) select coalesce(jsonb_agg(to_jsonb(got)), '[]') into posts from got;
  end if;
  return jsonb_build_object(
    'userId', s.user_id, 'paused', s.paused, 'posts', posts,
    'cronKey', (select k.api_key from public.autokit_api_keys k where k.user_id = s.user_id and k.provider = 'cronjob_org_api_key'),
    'account', (select to_jsonb(a) from public.autokit_threads_accounts a where a.user_id = s.user_id));
end $$;

create function public.autokit_threads_finish(p_token text, p_post_id uuid, p_result jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.autokit_member_scheduler; ok boolean := coalesce((p_result ->> 'ok')::boolean, false);
begin
  s := app.autokit_scheduler('threads', p_token);
  update public.autokit_threads_posts p
     set status = case when ok then 'published' else 'failed' end,
         threads_post_id = p_result ->> 'threadsPostId', threads_permalink = p_result ->> 'permalink',
         error_message = case when ok then null else left(coalesce(p_result ->> 'error', '게시에 실패했습니다.'), 500) end
   where p.id = p_post_id and p.user_id = s.user_id and p.status = 'publishing';
end $$;

-- 남은 예약이 없으면 true(이때 켜짐 표시도 내린다)
create function public.autokit_threads_idle(p_token text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare s public.autokit_member_scheduler; idle boolean;
begin
  s := app.autokit_scheduler('threads', p_token);
  if s.user_id is null then return null; end if;
  idle := not exists (select 1 from public.autokit_threads_posts p where p.user_id = s.user_id and p.status in ('scheduled', 'publishing'));
  update public.autokit_member_scheduler m set active = not idle where m.user_id = s.user_id and m.program = 'threads';
  return idle;
end $$;

-- 4) Meta 「제거·삭제 콜백」: 우리 서버 서명이 맞을 때만. 먼저 앱 시크릿(암호문)을 내주고, 앱이 Meta 서명을 확인한 사용자만 지운다
create function public.autokit_threads_meta(p_threads_user_id text, p_delete_user uuid, p_signed_at bigint, p_nonce uuid, p_signature text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.notify_check_signature('autokit_threads_meta|' || p_signed_at || '|' || p_nonce || '|' || p_threads_user_id || '|' || coalesce(p_delete_user::text, ''), p_signed_at, p_nonce, p_signature);
  if p_delete_user is not null then
    delete from public.autokit_threads_accounts a where a.threads_user_id = p_threads_user_id and a.user_id = p_delete_user;
    return '[]';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('userId', a.user_id, 'secret', k.api_key)), '[]')
            from public.autokit_threads_accounts a join public.autokit_api_keys k on k.user_id = a.user_id and k.provider = 'threads_app_secret'
           where a.threads_user_id = p_threads_user_id);
end $$;

revoke execute on function public.autokit_threads_claim(text), public.autokit_threads_finish(text, uuid, jsonb), public.autokit_threads_idle(text), public.autokit_threads_meta(text, uuid, bigint, uuid, text) from public;
grant execute on function public.autokit_threads_claim(text), public.autokit_threads_finish(text, uuid, jsonb), public.autokit_threads_idle(text), public.autokit_threads_meta(text, uuid, bigint, uuid, text) to anon, authenticated;
