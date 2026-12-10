-- FLOW-B-IMPL-01 결과물 공개(공개 사례) — 설계 Plan/Claude-Backend-20261210/FLOW-B-SHOWCASE-DESIGN.md 추천안(주인님 확정, Claude-master msg_2538526f983d)
--
-- 원칙
--   1) 공개 글·사진은 고객 프로젝트와 따로 둔다(app.public_cases). 이름·연락처·문의 내용 칸은 없다.
--   2) 공개는 「철회되지 않은 동의」가 있고, 그 동의가 지금 사례 판(revision)을 본 것일 때만. 동의 범위를 넘는 칸이 있으면 거절.
--      공개 중인 사례는 고칠 수 없다(내린 뒤 고치고 다시 동의 → 공개). 동의가 철회되면 같은 트랜잭션에서 내린다.
--   3) 동의 방식: 고객이 진행 조회 화면에서 직접(client_self, 기본) / 관리자가 받은 동의를 근거와 함께 기록(admin_recorded, 예외).
--      고객 쓰기 RPC 는 진행 조회와 같은 서버 서명·실패 잠금·한 번 쓰는 nonce 를 쓴다. 남의 요청은 「찾을 수 없음」과 같은 응답.
--   4) 익명은 표를 직접 못 읽는다. 공개 목록·상세 RPC 2개만(공개 칸만).
--   5) 사진은 공개 버킷 public-cases(<case_id>/<무작위>.webp|jpg|png). 쓰기·지우기는 관리자만. 내릴 때·바꿀 때 RPC 가 지울 키를 돌려주고
--      앱이 저장소에서 지운다(기록 먼저, 파일 나중).
--   6) 공개 전환·내림·동의·철회는 고칠 수 없는 기록(app.public_case_log)과 관리자 감사 기록(admin_access_log)에 남긴다.
-- 되돌림: Plan/Claude-Backend-20261210/FLOW-B-IMPL-01/rollback_20261210003000.sql

-- ─────────────────────────────────────────────
-- 1) 표
-- ─────────────────────────────────────────────
create table app.public_cases (
  id              uuid primary key default gen_random_uuid(),
  slug            text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{1,58})[a-z0-9]$'),
  project_id      uuid references app.request_projects (id) on delete set null,
  status          text not null default 'draft' check (status in ('draft', 'published', 'withdrawn')),
  category        text not null check (category in ('website', 'detail', 'logo', 'image', 'sns', 'video', 'music')),
  title           text not null check (char_length(btrim(title)) between 1 and 80),
  tagline         text not null check (char_length(btrim(tagline)) between 1 and 120),
  summary         text not null check (char_length(btrim(summary)) between 1 and 2000),
  industry        text check (industry is null or char_length(industry) between 1 and 40),
  period          text check (period is null or char_length(period) between 1 and 40),
  deliverables    text[] not null default '{}' check (cardinality(deliverables) <= 10),
  live_url        text check (live_url is null or (char_length(live_url) <= 2000 and live_url ~* '^https://[^[:space:]]+$')),
  preset_services text[] not null default '{}' check (cardinality(preset_services) <= 10),
  preset_other    text check (preset_other is null or char_length(preset_other) between 1 and 40),
  cover_key       text,
  cover_alt       text check (cover_alt is null or char_length(btrim(cover_alt)) between 1 and 200),
  gallery         jsonb not null default '[]'::jsonb check (jsonb_typeof(gallery) = 'array' and jsonb_array_length(gallery) <= 8),
  sort_order      integer not null default 0,
  published_at    timestamptz,
  withdrawn_at    timestamptz,
  revision        integer not null default 1,
  created_by      uuid references auth.users (id) on delete set null,
  updated_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check ((cover_key is null) = (cover_alt is null)),
  check (status <> 'published' or (published_at is not null and cover_key is not null))
);
create index public_cases_published_idx on app.public_cases (sort_order, published_at desc, id) where status = 'published';

-- 관리자가 거는 동의 요청(고객이 진행 조회 화면에서 본다). 사례 판(preview_revision)을 고정한다
create table app.public_case_consent_requests (
  id               uuid primary key default gen_random_uuid(),
  case_id          uuid not null references app.public_cases (id) on delete cascade,
  project_id       uuid not null references app.request_projects (id) on delete cascade,
  preview_revision integer not null,
  requested_scope  jsonb not null,
  status           text not null default 'open' check (status in ('open', 'answered', 'cancelled')),
  requested_by     uuid references auth.users (id) on delete set null,
  requested_at     timestamptz not null default now(),
  expires_at       timestamptz not null default now() + interval '30 days',
  answered_at      timestamptz
);
create index public_case_consent_requests_project_idx on app.public_case_consent_requests (project_id, status);

create table app.public_case_consents (
  id                   uuid primary key default gen_random_uuid(),
  case_id              uuid not null references app.public_cases (id) on delete restrict,
  request_id           uuid references app.public_case_consent_requests (id) on delete set null,
  method               text not null check (method in ('client_self', 'admin_recorded')),
  actor                text not null check (actor in ('client', 'admin')),
  scope                jsonb not null,
  preview_revision     integer not null,
  consent_text_version text not null,
  client_ref           text,            -- 접수번호(계정 단계 D 에서는 auth.users id). 이름·전화번호는 저장하지 않는다
  client_hash          text check (client_hash is null or client_hash ~ '^[0-9a-f]{64}$'),
  evidence             text check (evidence is null or char_length(evidence) between 1 and 500),
  recorded_by          uuid references auth.users (id) on delete set null,
  consented_at         timestamptz not null default now(),
  withdrawn_at         timestamptz,
  withdraw_actor       text check (withdraw_actor is null or withdraw_actor in ('client', 'admin')),
  withdraw_note        text check (withdraw_note is null or char_length(withdraw_note) <= 500),
  check ((method = 'client_self') = (actor = 'client')),
  check (method <> 'admin_recorded' or evidence is not null),
  check ((withdrawn_at is null) = (withdraw_actor is null))
);
create index public_case_consents_case_idx on app.public_case_consents (case_id, consented_at desc);

create table app.public_case_log (
  seq        bigint generated always as identity primary key,
  case_id    uuid not null references app.public_cases (id) on delete restrict,
  action     text not null,
  actor      text not null check (actor in ('client', 'admin')),
  actor_id   uuid,
  from_status text,
  to_status  text,
  note       text check (note is null or char_length(note) <= 500),
  at         timestamptz not null default now()
);
create index public_case_log_case_idx on app.public_case_log (case_id, seq);

do $$
declare t text;
begin
  foreach t in array array['public_cases', 'public_case_consent_requests', 'public_case_consents', 'public_case_log'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- 기록은 고치거나 지울 수 없다
create or replace function app.public_case_log_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'FORBIDDEN: 공개 사례 기록은 고칠 수 없습니다' using errcode = '42501';
end $$;
revoke execute on function app.public_case_log_immutable() from public, anon, authenticated;
create trigger public_case_log_immutable before update or delete on app.public_case_log
  for each statement execute function app.public_case_log_immutable();

-- 동의는 지울 수 없고, 고칠 수 있는 것은 철회 칸을 한 번 채우는 것과 요청이 지워질 때 request_id 를 비우는 것뿐
create or replace function app.public_case_consent_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'FORBIDDEN: 동의 기록은 지울 수 없습니다' using errcode = '42501';
  end if;
  if (to_jsonb(new) - array['request_id', 'withdrawn_at', 'withdraw_actor', 'withdraw_note'])
       is distinct from (to_jsonb(old) - array['request_id', 'withdrawn_at', 'withdraw_actor', 'withdraw_note'])
     or (new.request_id is distinct from old.request_id and new.request_id is not null)
     or (old.withdrawn_at is not null and (new.withdrawn_at, new.withdraw_actor, new.withdraw_note)
                                            is distinct from (old.withdrawn_at, old.withdraw_actor, old.withdraw_note)) then
    raise exception 'FORBIDDEN: 동의 기록은 철회 표시만 할 수 있습니다' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function app.public_case_consent_guard() from public, anon, authenticated;
create trigger public_case_consent_guard before update or delete on app.public_case_consents
  for each row execute function app.public_case_consent_guard();

-- ─────────────────────────────────────────────
-- 2) 공개 사진 버킷과 정책
-- ─────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('public-cases', 'public-cases', true, 5242880, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

-- 경로는 <있는 사례 id>/<무작위 이름>.<webp|jpg|png> 만
create or replace function app.public_case_key_ok(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_admin()
     and p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9_-]{8,64}[.](webp|jpg|png)$'
     and exists (select 1 from app.public_cases c where c.id = split_part(p_name, '/', 1)::uuid)
$$;
revoke execute on function app.public_case_key_ok(text) from public, anon;
grant execute on function app.public_case_key_ok(text) to authenticated;

create or replace function app.public_case_admin_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_admin()
$$;
revoke execute on function app.public_case_admin_ok() from public, anon;
grant execute on function app.public_case_admin_ok() to authenticated;

-- 공개 버킷은 주소로 바로 읽힌다(읽기 정책 필요 없음). 관리자는 목록·쓰기·지우기
create policy public_cases_objects_admin_select on storage.objects
  for select to authenticated
  using (bucket_id = 'public-cases' and app.public_case_admin_ok());
create policy public_cases_objects_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'public-cases' and app.public_case_key_ok(name));
create policy public_cases_objects_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'public-cases' and app.public_case_admin_ok());

-- ─────────────────────────────────────────────
-- 3) 도우미
-- ─────────────────────────────────────────────
-- 지금 고객에게 보여 주는 동의 문구 판. 문구를 바꾸면 이 함수만 새 migration 으로 바꾼다(예전 판 동의는 그대로 유효)
create or replace function app.public_case_consent_version() returns text
language sql immutable set search_path = '' as $$
  select 'case-consent-2026-12-10'
$$;
revoke execute on function app.public_case_consent_version() from public, anon, authenticated;

-- 범위: 다섯 불린 칸만, 빠짐·남는 칸 없이
create or replace function app.public_case_scope_ok(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(p) = 'object'
     and (select array_agg(k order by k) from jsonb_object_keys(p) k)
         = array['show_client_name', 'show_images', 'show_industry', 'show_live_url', 'show_logo']
     and (select bool_and(jsonb_typeof(v) = 'boolean') from jsonb_each(p) as e(k, v))
$$;
revoke execute on function app.public_case_scope_ok(jsonb) from public, anon, authenticated;

-- 서명용 범위 문자열: 정해진 순서의 다섯 값(true/false, 없거나 다른 형식이면 빈칸). 앱 서명과 같다
create or replace function app.public_case_scope_sig(p jsonb) returns text
language sql immutable set search_path = '' as $$
  select concat_ws(',', p ->> 'show_client_name', p ->> 'show_logo', p ->> 'show_images', p ->> 'show_industry', p ->> 'show_live_url')
$$;
revoke execute on function app.public_case_scope_sig(jsonb) from public, anon, authenticated;

-- a 가 b 를 넘지 않는다(b 에서 false 인 칸은 a 에서도 false)
create or replace function app.public_case_scope_within(a jsonb, b jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select not exists (select 1 from jsonb_each(a) as e(k, v) where v = 'true'::jsonb and (b -> k) is distinct from 'true'::jsonb)
$$;
revoke execute on function app.public_case_scope_within(jsonb, jsonb) from public, anon, authenticated;

-- 지금 판에 유효한 동의(철회 안 됨·지금 판을 본 것) 중 가장 최근
create or replace function app.public_case_valid_consent(p_case uuid) returns app.public_case_consents
language sql stable security definer set search_path = '' as $$
  select k.* from app.public_case_consents k join app.public_cases c on c.id = k.case_id
   where k.case_id = p_case and k.withdrawn_at is null and k.preview_revision = c.revision
   order by k.consented_at desc, k.id desc limit 1
$$;
revoke execute on function app.public_case_valid_consent(uuid) from public, anon, authenticated;

-- 사례 칸이 동의 범위 안인가(공개 때 검사). 사진은 공개에 꼭 필요하다
create or replace function app.public_case_fits_scope(c app.public_cases, s jsonb) returns text
language sql immutable set search_path = '' as $$
  select case
    when (s ->> 'show_images')::boolean is not true then '사진 공개 동의가 없어 공개할 수 없습니다'
    when c.live_url is not null and (s ->> 'show_live_url')::boolean is not true then '실제 주소 공개 동의가 없습니다. 주소를 지우거나 다시 동의를 받아 주세요'
    when c.industry is not null and (s ->> 'show_industry')::boolean is not true then '업종 공개 동의가 없습니다. 업종을 지우거나 다시 동의를 받아 주세요'
  end
$$;
revoke execute on function app.public_case_fits_scope(app.public_cases, jsonb) from public, anon, authenticated;

-- 사례에 쓰인 사진 키 전부
create or replace function app.public_case_keys(c app.public_cases) returns text[]
language sql immutable set search_path = '' as $$
  select array_remove(array[c.cover_key] || coalesce((select array_agg(g ->> 'key') from jsonb_array_elements(c.gallery) g), '{}'), null)
$$;
revoke execute on function app.public_case_keys(app.public_cases) from public, anon, authenticated;

-- 내리기(관리자 내림·동의 철회 공용). 사진 키를 비우고 지울 키를 돌려준다(기록 먼저, 파일 나중)
create or replace function app.public_case_take_down(p_case uuid, p_actor text, p_actor_id uuid, p_note text) returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  c    app.public_cases;
  keys text[];
begin
  select * into c from app.public_cases x where x.id = p_case for update;
  if c.status <> 'published' then
    return '{}';
  end if;
  keys := app.public_case_keys(c);
  update app.public_cases x
     set status = 'withdrawn', withdrawn_at = now(), cover_key = null, cover_alt = null, gallery = '[]'::jsonb,
         revision = x.revision + 1, updated_at = now()
   where x.id = p_case;
  insert into app.public_case_log (case_id, action, actor, actor_id, from_status, to_status, note)
  values (p_case, 'take_down', p_actor, p_actor_id, 'published', 'withdrawn', left(p_note, 500));
  return keys;
end $$;
revoke execute on function app.public_case_take_down(uuid, text, uuid, text) from public, anon, authenticated;

-- 공개 칸만(익명 목록·상세, 고객 미리 보기 공용). 고객사 이름은 title·summary 에 관리자가 범위 안에서 적는다
create or replace function app.public_case_json(c app.public_cases) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'slug', c.slug, 'category', c.category, 'title', c.title, 'tagline', c.tagline, 'summary', c.summary,
    'industry', c.industry, 'period', c.period, 'deliverables', to_jsonb(c.deliverables), 'live_url', c.live_url,
    'preset_services', to_jsonb(c.preset_services), 'preset_other', c.preset_other,
    'cover_key', c.cover_key, 'cover_alt', c.cover_alt, 'gallery', c.gallery, 'published_at', c.published_at)
$$;
revoke execute on function app.public_case_json(app.public_cases) from public, anon, authenticated;

-- 고객 쓰기 공통: 서명(5분)·한 번 쓰는 nonce·접속 구분 값 확인. 실패는 예외
create or replace function app.public_case_client_verify(p_msg text, p_client_hash text, p_signed_at bigint, p_nonce uuid, p_signature text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  secret text;
  now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  select s.value into secret from app.server_secrets s where s.name = 'public_inquiry_signing';
  if secret is null then
    raise exception 'NOT_CONFIGURED: 서명 키가 DB 에 없습니다' using errcode = 'P0001';
  end if;
  if p_msg is null or p_client_hash is null or p_signed_at is null or p_nonce is null or p_signature is null
     or lower(p_signature) <> app.hmac_sha256(convert_to(secret, 'UTF8'), convert_to(p_msg, 'UTF8')) then
    raise exception 'BAD_SIGNATURE: 서버 서명이 맞지 않습니다' using errcode = '42501';
  end if;
  if abs(now_ms - p_signed_at) > 300000 then
    raise exception 'BAD_SIGNATURE: 서명 시각이 너무 오래되었습니다' using errcode = '42501';
  end if;
  if p_client_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'VALIDATION: 접속 구분 값이 올바르지 않습니다' using errcode = '22023';
  end if;
  delete from app.public_inquiry_nonces where used_at < now() - interval '1 day';
  insert into app.public_inquiry_nonces (nonce) values (p_nonce) on conflict do nothing;
  if not found then
    raise exception 'BAD_SIGNATURE: 이미 처리한 요청입니다' using errcode = '42501';
  end if;
end $$;
revoke execute on function app.public_case_client_verify(text, text, bigint, uuid, text) from public, anon, authenticated;

-- 고객 확인(접수번호 + 전화 끝 4자리). 진행 조회와 같은 잠금. 성공이면 상담 id, 아니면 null(+ error)
create or replace function app.public_case_client_inquiry(p_ref text, p_last4 text, p_client_hash text, out inquiry_id uuid, out error text)
language plpgsql security definer set search_path = '' as $$
declare
  rc text := upper(btrim(coalesce(p_ref, '')));
  l4 text := btrim(coalesce(p_last4, ''));
begin
  if rc !~ '^ND-[0-9]{6}-[0-9A-F]{6}$' or l4 !~ '^[0-9]{4}$' then
    error := 'INVALID'; return;
  end if;
  if app.progress_lookup_gate(rc, p_client_hash) <> 'OK' then
    error := 'RATE_LIMITED'; return;
  end if;
  select i.id into inquiry_id from public.public_inquiries i where i.ref_code = rc and right(i.phone_digits, 4) = l4;
  insert into app.progress_lookup_attempts (ref_code, client_hash, ok) values (rc, p_client_hash, inquiry_id is not null);
  if inquiry_id is null then
    error := 'NOT_FOUND';
  end if;
end $$;
revoke execute on function app.public_case_client_inquiry(text, text, text) from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 4) 익명 공개 읽기(정의자 RPC 2개)
-- ─────────────────────────────────────────────
-- shortcut: 이어 보기(cursor) 없이 최대 48개. 공개 사례가 48개를 넘으면 (sort_order, published_at, id) 기준 cursor 를 더한다
create or replace function public.public_list_cases(p_category text default null, p_limit integer default 24) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(app.public_case_json(c) order by c.sort_order, c.published_at desc, c.id), '[]'::jsonb)
    from (select x.* from app.public_cases x
           where x.status = 'published' and (p_category is null or x.category = p_category)
             and (app.public_case_valid_consent(x.id)).id is not null
           order by x.sort_order, x.published_at desc, x.id
           limit greatest(1, least(coalesce(p_limit, 24), 48))) c
$$;
revoke execute on function public.public_list_cases(text, integer) from public;
grant execute on function public.public_list_cases(text, integer) to anon, authenticated;

create or replace function public.public_get_case(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select app.public_case_json(c) from app.public_cases c
   where c.slug = lower(btrim(coalesce(p_slug, ''))) and c.status = 'published' and (app.public_case_valid_consent(c.id)).id is not null
$$;
revoke execute on function public.public_get_case(text) from public;
grant execute on function public.public_get_case(text) to anon, authenticated;

-- ─────────────────────────────────────────────
-- 5) 고객 RPC(진행 조회 화면): 요청 보기·동의·철회
-- ─────────────────────────────────────────────
-- 내 의뢰에 걸린 열린 요청(미리 보기 포함)과 내 사례의 철회 가능한 동의
create or replace function public.public_progress_case_requests(
  p_ref_code text, p_phone_last4 text, p_client_hash text, p_signed_at bigint, p_nonce uuid, p_signature text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  g record;
begin
  perform app.public_case_client_verify('public_case_requests|' || p_signed_at || '|' || p_nonce || '|' || p_client_hash || '|' || p_ref_code || '|' || p_phone_last4,
                                        p_client_hash, p_signed_at, p_nonce, p_signature);
  select * into g from app.public_case_client_inquiry(p_ref_code, p_phone_last4, p_client_hash);
  if g.error is not null then
    return jsonb_build_object('ok', false, 'error', g.error);
  end if;
  return jsonb_build_object(
    'ok', true,
    'consent_text_version', app.public_case_consent_version(),
    'requests', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id, 'requested_scope', r.requested_scope, 'expires_at', r.expires_at, 'preview', app.public_case_json(c))
        order by r.requested_at), '[]'::jsonb)
        from app.public_case_consent_requests r
        join app.public_cases c on c.id = r.case_id
        join app.request_projects p on p.id = r.project_id
       where p.inquiry_id = g.inquiry_id and r.status = 'open' and r.expires_at > now() and r.preview_revision = c.revision),
    'consents', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', k.id, 'case_title', c.title, 'status', c.status, 'scope', k.scope, 'consented_at', k.consented_at)
        order by k.consented_at), '[]'::jsonb)
        from app.public_case_consents k
        join app.public_cases c on c.id = k.case_id
        join app.request_projects p on p.id = c.project_id
       where p.inquiry_id = g.inquiry_id and k.withdrawn_at is null));
end $$;
revoke execute on function public.public_progress_case_requests(text, text, text, bigint, uuid, text) from public;
grant execute on function public.public_progress_case_requests(text, text, text, bigint, uuid, text) to anon, authenticated;

-- 동의. 범위는 요청 범위 안에서만(줄이기만), 문구 판은 지금 판만. 공개는 관리자가 확인한 뒤 따로 한다
create or replace function public.public_progress_case_consent(
  p_ref_code text, p_phone_last4 text, p_client_hash text, p_signed_at bigint, p_nonce uuid, p_signature text,
  p_request_id uuid, p_scope jsonb, p_text_version text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  g  record;
  r  app.public_case_consent_requests;
  c  app.public_cases;
  kid uuid;
begin
  perform app.public_case_client_verify('public_case_consent|' || p_signed_at || '|' || p_nonce || '|' || p_client_hash || '|' || p_ref_code || '|' || p_phone_last4
                                        || '|' || p_request_id || '|' || coalesce(app.public_case_scope_sig(p_scope), '') || '|' || coalesce(p_text_version, ''),
                                        p_client_hash, p_signed_at, p_nonce, p_signature);
  select * into g from app.public_case_client_inquiry(p_ref_code, p_phone_last4, p_client_hash);
  if g.error is not null then
    return jsonb_build_object('ok', false, 'error', g.error);
  end if;
  select x.* into r from app.public_case_consent_requests x join app.request_projects p on p.id = x.project_id
   where x.id = p_request_id and p.inquiry_id = g.inquiry_id
   for update of x;
  if r.id is null then
    return jsonb_build_object('ok', false, 'error', 'NOT_FOUND');  -- 남의 요청도 같은 응답
  end if;
  select * into c from app.public_cases x where x.id = r.case_id for update;
  if r.status <> 'open' or r.expires_at <= now() or r.preview_revision <> c.revision then
    return jsonb_build_object('ok', false, 'error', 'EXPIRED');
  end if;
  if p_text_version is distinct from app.public_case_consent_version() then
    return jsonb_build_object('ok', false, 'error', 'STALE_TEXT');
  end if;
  if not coalesce(app.public_case_scope_ok(p_scope), false) or not app.public_case_scope_within(p_scope, r.requested_scope) then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  insert into app.public_case_consents (case_id, request_id, method, actor, scope, preview_revision, consent_text_version, client_ref, client_hash)
  values (c.id, r.id, 'client_self', 'client', p_scope, c.revision, p_text_version, upper(btrim(p_ref_code)), p_client_hash)
  returning id into kid;
  update app.public_case_consent_requests x set status = 'answered', answered_at = now() where x.id = r.id;
  insert into app.public_case_log (case_id, action, actor, from_status, to_status) values (c.id, 'consent', 'client', c.status, c.status);
  return jsonb_build_object('ok', true, 'consent_id', kid);
end $$;
revoke execute on function public.public_progress_case_consent(text, text, text, bigint, uuid, text, uuid, jsonb, text) from public;
grant execute on function public.public_progress_case_consent(text, text, text, bigint, uuid, text, uuid, jsonb, text) to anon, authenticated;

-- 철회. 언제든. 공개 중이면 바로 내리고 지울 사진 키를 돌려준다(앱이 저장소에서 지운다)
create or replace function public.public_progress_case_withdraw(
  p_ref_code text, p_phone_last4 text, p_client_hash text, p_signed_at bigint, p_nonce uuid, p_signature text, p_consent_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  g    record;
  k    app.public_case_consents;
  keys text[] := '{}';
begin
  perform app.public_case_client_verify('public_case_withdraw|' || p_signed_at || '|' || p_nonce || '|' || p_client_hash || '|' || p_ref_code || '|' || p_phone_last4
                                        || '|' || p_consent_id, p_client_hash, p_signed_at, p_nonce, p_signature);
  select * into g from app.public_case_client_inquiry(p_ref_code, p_phone_last4, p_client_hash);
  if g.error is not null then
    return jsonb_build_object('ok', false, 'error', g.error);
  end if;
  select k2.* into k from app.public_case_consents k2
    join app.public_cases c on c.id = k2.case_id join app.request_projects p on p.id = c.project_id
   where k2.id = p_consent_id and p.inquiry_id = g.inquiry_id and k2.withdrawn_at is null
   for update of k2;
  if k.id is null then
    return jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  end if;
  update app.public_case_consents x set withdrawn_at = now(), withdraw_actor = 'client' where x.id = k.id;
  insert into app.public_case_log (case_id, action, actor, note) values (k.case_id, 'consent_withdraw', 'client', null);
  -- 지금 판의 유효 동의가 더 없으면 내린다
  if (app.public_case_valid_consent(k.case_id)).id is null then
    keys := app.public_case_take_down(k.case_id, 'client', null, '고객 동의 철회');
  end if;
  return jsonb_build_object('ok', true, 'remove_keys', to_jsonb(keys));
end $$;
revoke execute on function public.public_progress_case_withdraw(text, text, text, bigint, uuid, text, uuid) from public;
grant execute on function public.public_progress_case_withdraw(text, text, text, bigint, uuid, text, uuid) to anon, authenticated;

-- ─────────────────────────────────────────────
-- 6) 관리자 RPC
-- ─────────────────────────────────────────────
create or replace function app.public_case_admin_json(c app.public_cases) returns jsonb
language sql stable security definer set search_path = '' as $$
  select app.public_case_json(c) || jsonb_build_object(
    'id', c.id, 'project_id', c.project_id, 'status', c.status, 'sort_order', c.sort_order, 'revision', c.revision,
    'withdrawn_at', c.withdrawn_at, 'created_at', c.created_at, 'updated_at', c.updated_at,
    'has_valid_consent', (app.public_case_valid_consent(c.id)).id is not null)
$$;
revoke execute on function app.public_case_admin_json(app.public_cases) from public, anon, authenticated;

create or replace function public.admin_list_public_cases() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me  uuid := app.assert_admin();
  out jsonb;
begin
  select coalesce(jsonb_agg(app.public_case_admin_json(c) order by c.updated_at desc, c.id), '[]'::jsonb) into out from app.public_cases c;
  perform app.admin_log(me, 'admin_list_public_cases', '{}'::jsonb, jsonb_array_length(out));
  return out;
end $$;
revoke execute on function public.admin_list_public_cases() from public, anon;
grant execute on function public.admin_list_public_cases() to authenticated;

create or replace function public.admin_get_public_case(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  c  app.public_cases;
begin
  select * into c from app.public_cases x where x.id = p_id;
  if c.id is null then
    raise exception 'NOT_FOUND: 공개 사례를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  perform app.admin_log(me, 'admin_get_public_case', jsonb_build_object('id', p_id), 1);
  return app.public_case_admin_json(c) || jsonb_build_object(
    'consents', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', k.id, 'method', k.method, 'scope', k.scope, 'preview_revision', k.preview_revision, 'consent_text_version', k.consent_text_version,
        'evidence', k.evidence, 'consented_at', k.consented_at, 'withdrawn_at', k.withdrawn_at, 'withdraw_actor', k.withdraw_actor,
        'withdraw_note', k.withdraw_note) order by k.consented_at desc, k.id), '[]'::jsonb)
        from app.public_case_consents k where k.case_id = c.id),
    'requests', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id, 'project_id', r.project_id, 'preview_revision', r.preview_revision, 'requested_scope', r.requested_scope,
        'status', r.status, 'requested_at', r.requested_at, 'expires_at', r.expires_at, 'answered_at', r.answered_at)
        order by r.requested_at desc, r.id), '[]'::jsonb)
        from app.public_case_consent_requests r where r.case_id = c.id),
    'log', (select coalesce(jsonb_agg(jsonb_build_object('action', l.action, 'actor', l.actor, 'from_status', l.from_status,
        'to_status', l.to_status, 'note', l.note, 'at', l.at) order by l.seq), '[]'::jsonb)
        from app.public_case_log l where l.case_id = c.id));
end $$;
revoke execute on function public.admin_get_public_case(uuid) from public, anon;
grant execute on function public.admin_get_public_case(uuid) to authenticated;

-- 만들기(p_id null) / 고치기(draft·withdrawn 만, revision 확인). 고치면 판이 올라가 예전 동의·요청은 이 판에 쓸 수 없다.
-- 돌려줌: 사례 + remove_keys(이번 저장으로 더 쓰지 않는 사진 키)
create or replace function public.admin_save_public_case(p_id uuid, p_expected_revision integer, p_case jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me       uuid := app.assert_admin();
  c        app.public_cases;
  n        app.public_cases;
  old_keys text[] := '{}';
  svc      text;
  g        jsonb;
begin
  if jsonb_typeof(p_case) is distinct from 'object' then
    raise exception 'VALIDATION: 사례 형식이 올바르지 않습니다' using errcode = '22023';
  end if;
  if p_id is not null then
    select * into c from app.public_cases x where x.id = p_id for update;
    if c.id is null then
      raise exception 'NOT_FOUND: 공개 사례를 찾을 수 없습니다' using errcode = 'P0002';
    end if;
    if c.revision is distinct from p_expected_revision then
      raise exception 'CONFLICT: 다른 곳에서 먼저 고쳤습니다. 새로 고친 뒤 다시 해 주세요' using errcode = 'P0001';
    end if;
    if c.status = 'published' then
      raise exception 'INVALID_TRANSITION: 공개 중인 사례는 고칠 수 없습니다. 먼저 내려 주세요' using errcode = 'P0001';
    end if;
    old_keys := app.public_case_keys(c);
  end if;

  -- 서비스는 상담 폼의 한글 이름만(app.public_inquiry_service_code 로 확인)
  for svc in select jsonb_array_elements_text(coalesce(p_case -> 'preset_services', '[]'::jsonb)) loop
    if app.public_inquiry_service_code(svc) is null then
      raise exception 'VALIDATION: preset_services: 알 수 없는 서비스입니다' using errcode = '22023';
    end if;
  end loop;
  -- 사진 키는 이 사례 폴더에 실제로 올라간 것만
  for g in select x from jsonb_array_elements(coalesce(p_case -> 'gallery', '[]'::jsonb)) x
           union all select jsonb_build_object('key', p_case ->> 'cover_key', 'alt', p_case ->> 'cover_alt') where p_case ->> 'cover_key' is not null loop
    if p_id is null then
      raise exception 'VALIDATION: 사진은 사례를 먼저 저장한 뒤 올려 주세요' using errcode = '22023';
    end if;
    if jsonb_typeof(g) <> 'object' or (g ->> 'key') is null or char_length(btrim(coalesce(g ->> 'alt', ''))) not between 1 and 200
       or split_part(g ->> 'key', '/', 1) <> p_id::text
       or not exists (select 1 from storage.objects o where o.bucket_id = 'public-cases' and o.name = g ->> 'key') then
      raise exception 'VALIDATION: 사진 정보가 올바르지 않습니다(이 사례에 올린 사진과 설명 1~200자)' using errcode = '22023';
    end if;
  end loop;

  begin
    if p_id is null then
      insert into app.public_cases (slug, project_id, category, title, tagline, summary, industry, period, deliverables, live_url,
                                    preset_services, preset_other, sort_order, created_by, updated_by)
      values (lower(btrim(p_case ->> 'slug')), (p_case ->> 'project_id')::uuid, p_case ->> 'category', btrim(p_case ->> 'title'),
              btrim(p_case ->> 'tagline'), btrim(p_case ->> 'summary'), nullif(btrim(p_case ->> 'industry'), ''), nullif(btrim(p_case ->> 'period'), ''),
              coalesce((select array_agg(btrim(d)) from jsonb_array_elements_text(p_case -> 'deliverables') d where btrim(d) <> ''), '{}'),
              nullif(btrim(p_case ->> 'live_url'), ''),
              coalesce((select array_agg(s) from jsonb_array_elements_text(p_case -> 'preset_services') s), '{}'),
              nullif(btrim(p_case ->> 'preset_other'), ''), coalesce((p_case ->> 'sort_order')::int, 0), me, me)
      returning * into n;
    else
      update app.public_cases x set
        slug = lower(btrim(p_case ->> 'slug')), project_id = (p_case ->> 'project_id')::uuid, category = p_case ->> 'category',
        title = btrim(p_case ->> 'title'), tagline = btrim(p_case ->> 'tagline'), summary = btrim(p_case ->> 'summary'),
        industry = nullif(btrim(p_case ->> 'industry'), ''), period = nullif(btrim(p_case ->> 'period'), ''),
        deliverables = coalesce((select array_agg(btrim(d)) from jsonb_array_elements_text(p_case -> 'deliverables') d where btrim(d) <> ''), '{}'),
        live_url = nullif(btrim(p_case ->> 'live_url'), ''),
        preset_services = coalesce((select array_agg(s) from jsonb_array_elements_text(p_case -> 'preset_services') s), '{}'),
        preset_other = nullif(btrim(p_case ->> 'preset_other'), ''), sort_order = coalesce((p_case ->> 'sort_order')::int, 0),
        cover_key = p_case ->> 'cover_key', cover_alt = nullif(btrim(p_case ->> 'cover_alt'), ''),
        gallery = coalesce((select jsonb_agg(jsonb_build_object('key', x2 ->> 'key', 'alt', btrim(x2 ->> 'alt'))) from jsonb_array_elements(p_case -> 'gallery') x2), '[]'::jsonb),
        status = 'draft', revision = x.revision + 1, updated_by = me, updated_at = now()
       where x.id = p_id
      returning * into n;
    end if;
  exception
    when check_violation or not_null_violation or invalid_text_representation or foreign_key_violation then
      raise exception 'VALIDATION: 사례 내용을 확인해 주세요(주소 이름·분류·제목·한 줄 소개·요약·사진 설명 길이·https 주소)' using errcode = '22023';
    when unique_violation then
      raise exception 'VALIDATION: slug: 이미 쓰는 주소 이름입니다' using errcode = '22023';
  end;
  -- 그 판의 열린 요청은 이제 쓸 수 없다(고객이 본 것과 달라짐)
  update app.public_case_consent_requests r set status = 'cancelled' where r.case_id = n.id and r.status = 'open';
  insert into app.public_case_log (case_id, action, actor, actor_id, from_status, to_status)
  values (n.id, case when p_id is null then 'create' else 'edit' end, 'admin', me, c.status, n.status);
  perform app.admin_log(me, 'admin_save_public_case', jsonb_build_object('id', n.id, 'created', p_id is null), 1);
  return app.public_case_admin_json(n)
      || jsonb_build_object('remove_keys', to_jsonb(coalesce((select array_agg(k) from unnest(old_keys) k where k <> all (app.public_case_keys(n))), '{}')));
end $$;
revoke execute on function public.admin_save_public_case(uuid, integer, jsonb) from public, anon;
grant execute on function public.admin_save_public_case(uuid, integer, jsonb) to authenticated;

-- 고객에게 동의 요청(그 사례의 연결 프로젝트로). 같은 사례의 열린 요청은 닫는다. 고객 안내 발송은 관리자가 따로 한다
create or replace function public.admin_request_case_consent(p_case_id uuid, p_scope jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me  uuid := app.assert_admin();
  c   app.public_cases;
  rid uuid;
begin
  select * into c from app.public_cases x where x.id = p_case_id for update;
  if c.id is null then
    raise exception 'NOT_FOUND: 공개 사례를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if c.project_id is null then
    raise exception 'VALIDATION: 의뢰 진행에 연결된 사례만 고객에게 동의를 요청할 수 있습니다' using errcode = '22023';
  end if;
  if c.status = 'published' then
    raise exception 'INVALID_TRANSITION: 이미 공개 중입니다' using errcode = 'P0001';
  end if;
  if not coalesce(app.public_case_scope_ok(p_scope), false) then
    raise exception 'VALIDATION: 공개 범위 형식이 올바르지 않습니다' using errcode = '22023';
  end if;
  update app.public_case_consent_requests r set status = 'cancelled' where r.case_id = c.id and r.status = 'open';
  insert into app.public_case_consent_requests (case_id, project_id, preview_revision, requested_scope, requested_by)
  values (c.id, c.project_id, c.revision, p_scope, me) returning id into rid;
  insert into app.public_case_log (case_id, action, actor, actor_id) values (c.id, 'consent_request', 'admin', me);
  perform app.admin_log(me, 'admin_request_case_consent', jsonb_build_object('case_id', c.id, 'request_id', rid), 1);
  return jsonb_build_object('request_id', rid);
end $$;
revoke execute on function public.admin_request_case_consent(uuid, jsonb) from public, anon;
grant execute on function public.admin_request_case_consent(uuid, jsonb) to authenticated;

-- 관리자가 받은 동의 기록(예외 경로, 근거 필수). 지금 판에 대한 동의로 남는다
create or replace function public.admin_record_case_consent(p_case_id uuid, p_scope jsonb, p_evidence text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me  uuid := app.assert_admin();
  c   app.public_cases;
  kid uuid;
begin
  select * into c from app.public_cases x where x.id = p_case_id for update;
  if c.id is null then
    raise exception 'NOT_FOUND: 공개 사례를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if not coalesce(app.public_case_scope_ok(p_scope), false) then
    raise exception 'VALIDATION: 공개 범위 형식이 올바르지 않습니다' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_evidence, ''))) not between 1 and 500 then
    raise exception 'VALIDATION: evidence: 동의를 받은 근거(경로·날짜)를 1~500자로 적어 주세요' using errcode = '22023';
  end if;
  insert into app.public_case_consents (case_id, method, actor, scope, preview_revision, consent_text_version, evidence, recorded_by)
  values (c.id, 'admin_recorded', 'admin', p_scope, c.revision, app.public_case_consent_version(), btrim(p_evidence), me)
  returning id into kid;
  insert into app.public_case_log (case_id, action, actor, actor_id) values (c.id, 'consent_record', 'admin', me);
  perform app.admin_log(me, 'admin_record_case_consent', jsonb_build_object('case_id', c.id, 'consent_id', kid), 1);
  return jsonb_build_object('consent_id', kid);
end $$;
revoke execute on function public.admin_record_case_consent(uuid, jsonb, text) from public, anon;
grant execute on function public.admin_record_case_consent(uuid, jsonb, text) to authenticated;

-- 동의 철회 기록(고객이 다른 경로로 철회를 알려 왔을 때). 유효 동의가 없어지면 내리고 지울 키를 돌려준다
create or replace function public.admin_withdraw_case_consent(p_consent_id uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me   uuid := app.assert_admin();
  k    app.public_case_consents;
  keys text[] := '{}';
begin
  select * into k from app.public_case_consents x where x.id = p_consent_id for update;
  if k.id is null or k.withdrawn_at is not null then
    raise exception 'NOT_FOUND: 철회할 동의를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  update app.public_case_consents x set withdrawn_at = now(), withdraw_actor = 'admin', withdraw_note = left(nullif(btrim(p_note), ''), 500) where x.id = k.id;
  insert into app.public_case_log (case_id, action, actor, actor_id, note) values (k.case_id, 'consent_withdraw', 'admin', me, left(p_note, 500));
  if (app.public_case_valid_consent(k.case_id)).id is null then
    keys := app.public_case_take_down(k.case_id, 'admin', me, '동의 철회');
  end if;
  perform app.admin_log(me, 'admin_withdraw_case_consent', jsonb_build_object('consent_id', k.id, 'case_id', k.case_id), 1);
  return jsonb_build_object('remove_keys', to_jsonb(keys));
end $$;
revoke execute on function public.admin_withdraw_case_consent(uuid, text) from public, anon;
grant execute on function public.admin_withdraw_case_consent(uuid, text) to authenticated;

-- 공개. 유효 동의(지금 판)가 있고 사례 칸이 그 범위 안일 때만
create or replace function public.admin_publish_public_case(p_id uuid, p_expected_revision integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me  uuid := app.assert_admin();
  c   app.public_cases;
  k   app.public_case_consents;
  bad text;
begin
  select * into c from app.public_cases x where x.id = p_id for update;
  if c.id is null then
    raise exception 'NOT_FOUND: 공개 사례를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if c.revision is distinct from p_expected_revision then
    raise exception 'CONFLICT: 다른 곳에서 먼저 고쳤습니다. 새로 고친 뒤 다시 해 주세요' using errcode = 'P0001';
  end if;
  if c.status <> 'draft' then
    raise exception 'INVALID_TRANSITION: 초안만 공개할 수 있습니다' using errcode = 'P0001';
  end if;
  k := app.public_case_valid_consent(c.id);
  if k.id is null then
    raise exception 'NO_CONSENT: 이 내용에 대한 고객 동의가 없습니다. 동의를 받은 뒤 공개해 주세요' using errcode = 'P0001';
  end if;
  bad := app.public_case_fits_scope(c, k.scope);
  if bad is not null then
    raise exception 'NO_CONSENT: %', bad using errcode = 'P0001';
  end if;
  if c.cover_key is null then
    raise exception 'VALIDATION: 대표 사진을 넣어 주세요' using errcode = '22023';
  end if;
  update app.public_cases x set status = 'published', published_at = now(), withdrawn_at = null, updated_by = me, updated_at = now()
   where x.id = c.id returning * into c;
  insert into app.public_case_log (case_id, action, actor, actor_id, from_status, to_status) values (c.id, 'publish', 'admin', me, 'draft', 'published');
  perform app.admin_log(me, 'admin_publish_public_case', jsonb_build_object('id', c.id, 'consent_id', k.id), 1);
  return app.public_case_admin_json(c);
end $$;
revoke execute on function public.admin_publish_public_case(uuid, integer) from public, anon;
grant execute on function public.admin_publish_public_case(uuid, integer) to authenticated;

-- 관리자 내림. 지울 사진 키를 돌려준다
create or replace function public.admin_withdraw_public_case(p_id uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me   uuid := app.assert_admin();
  keys text[];
begin
  if not exists (select 1 from app.public_cases x where x.id = p_id and x.status = 'published') then
    raise exception 'INVALID_TRANSITION: 공개 중인 사례만 내릴 수 있습니다' using errcode = 'P0001';
  end if;
  keys := app.public_case_take_down(p_id, 'admin', me, nullif(btrim(p_note), ''));
  perform app.admin_log(me, 'admin_withdraw_public_case', jsonb_build_object('id', p_id), 1);
  return jsonb_build_object('remove_keys', to_jsonb(keys));
end $$;
revoke execute on function public.admin_withdraw_public_case(uuid, text) from public, anon;
grant execute on function public.admin_withdraw_public_case(uuid, text) to authenticated;

-- 어느 사례에도 쓰이지 않는 공개 사진(1시간 넘은 것, 오래된 순 50개). 고객 철회로 내려간 사진은 고객이 지울 수 없어서
-- 관리자 화면이 열릴 때 앱이 이 목록을 받아 지운다. 1시간 안의 것은 올린 뒤 아직 저장하지 않은 사진일 수 있어 둔다
create or replace function public.admin_orphan_case_images() returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  me   uuid := app.assert_admin();
  keys text[];
begin
  select coalesce(array_agg(o.name order by o.created_at), '{}') into keys
    from (select o2.name, o2.created_at from storage.objects o2
           where o2.bucket_id = 'public-cases' and o2.created_at < now() - interval '1 hour'
             and not exists (select 1 from app.public_cases c where o2.name = any (app.public_case_keys(c)))
           order by o2.created_at limit 50) o;
  if cardinality(keys) > 0 then
    perform app.admin_log(me, 'admin_orphan_case_images', jsonb_build_object('count', cardinality(keys)), cardinality(keys));
  end if;
  return keys;
end $$;
revoke execute on function public.admin_orphan_case_images() from public, anon;
grant execute on function public.admin_orphan_case_images() to authenticated;
