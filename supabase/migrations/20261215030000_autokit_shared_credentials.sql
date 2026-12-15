-- AUTOKIT-SHARED-KEYS-01: 주인님 결정(2026-12-14) — 자동화 도구 API 키와 쓰레드·인스타·NewsBlur 연동은 모든 관리자 계정이 함께 쓴다.
-- 제공자마다 키 1줄, 도구마다 연동 1줄만 둔다. 어느 관리자가 저장하든 그 줄을 바꾼다.
-- 암호문은 저장한 관리자 id 에 묶여 있으므로(앱 AES-GCM AAD) 다시 암호화하지 않고, 읽는 쪽이 줄 주인 id 로 푼다.

-- 1) 겹친 줄 정리: 가장 최근에 저장한 1줄만 남긴다(NewsBlur 는 저장 시각이 없어 id 가 큰 줄)
delete from public.autokit_api_keys k using public.autokit_api_keys n
 where n.provider = k.provider and (n.updated_at, n.user_id) > (k.updated_at, k.user_id);
delete from public.autokit_threads_accounts a using public.autokit_threads_accounts n where (n.updated_at, n.user_id) > (a.updated_at, a.user_id);
delete from public.autokit_insta_accounts a using public.autokit_insta_accounts n where (n.updated_at, n.user_id) > (a.updated_at, a.user_id);
delete from public.autokit_newsblur_accounts a using public.autokit_newsblur_accounts n where n.user_id > a.user_id;

-- 2) 앞으로도 1줄만. 저장은 이 고유 키를 충돌 기준으로 한 문장 upsert 로 해서(지우고 다시 쓰기 없음) 중간 실패·동시 저장에도 줄이 사라지지 않는다
create unique index autokit_api_keys_shared on public.autokit_api_keys (provider);
-- 연동 3표는 기본 키가 user_id 라 「공용 1줄」 충돌 기준이 없다: 늘 true 인 고유 열을 둔다(PostgREST onConflict 는 식 색인을 못 씀)
alter table public.autokit_threads_accounts add column shared boolean not null default true check (shared), add constraint autokit_threads_accounts_shared unique (shared);
alter table public.autokit_insta_accounts add column shared boolean not null default true check (shared), add constraint autokit_insta_accounts_shared unique (shared);
alter table public.autokit_newsblur_accounts add column shared boolean not null default true check (shared), add constraint autokit_newsblur_accounts_shared unique (shared);

-- 3) 권한: 관리자면 누가 저장한 줄이든 읽고 바꾸고 지운다. 새로 쓰는 줄의 주인은 늘 쓰는 본인(암호문이 그 id 에 묶이므로)
do $$
declare t text;
begin
  foreach t in array array['autokit_api_keys', 'autokit_threads_accounts', 'autokit_insta_accounts', 'autokit_newsblur_accounts'] loop
    execute format('drop policy %I on public.%I', t || '_own', t);
    execute format('create policy %I on public.%I for all to authenticated using ((select public.admin_whoami())) with check (user_id = (select auth.uid()) and (select public.admin_whoami()))', t || '_admins', t);
  end loop;
end $$;

-- 4) 예약 발행: 예약 글은 지금처럼 토큰 주인 것만, 키·연동은 공용 1줄. cron 키는 주인 id 를 같이 내준다(복호화용)
create or replace function public.autokit_threads_claim(p_token text) returns jsonb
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
    'cronKey', (select k.api_key from public.autokit_api_keys k where k.provider = 'cronjob_org_api_key'),
    'cronKeyOwner', (select k.user_id from public.autokit_api_keys k where k.provider = 'cronjob_org_api_key'),
    'account', (select to_jsonb(a) from public.autokit_threads_accounts a));
end $$;

create or replace function public.autokit_insta_claim(p_token text) returns jsonb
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
    'cronKey', (select k.api_key from public.autokit_api_keys k where k.provider = 'cronjob_org_api_key'),
    'cronKeyOwner', (select k.user_id from public.autokit_api_keys k where k.provider = 'cronjob_org_api_key'),
    'account', (select to_jsonb(a) from public.autokit_insta_accounts a));
end $$;

-- 5) Meta 제거·삭제 콜백: 공용 앱 시크릿으로 확인하고, 그 Threads 사용자 연동 줄을 지운다(누가 저장했든)
create or replace function public.autokit_threads_meta(p_threads_user_id text, p_delete_user uuid, p_signed_at bigint, p_nonce uuid, p_signature text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.notify_check_signature('autokit_threads_meta|' || p_signed_at || '|' || p_nonce || '|' || p_threads_user_id || '|' || coalesce(p_delete_user::text, ''), p_signed_at, p_nonce, p_signature);
  if p_delete_user is not null then
    delete from public.autokit_threads_accounts a where a.threads_user_id = p_threads_user_id;
    return '[]';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('userId', k.user_id, 'secret', k.api_key)), '[]')
            from public.autokit_threads_accounts a join public.autokit_api_keys k on k.provider = 'threads_app_secret'
           where a.threads_user_id = p_threads_user_id);
end $$;
