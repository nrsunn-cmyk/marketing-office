-- FLOW-D-IMPL-01 D1: 고객 초대 가입·고객 계정(설계 Plan/Claude-Backend-20261210/FLOW-D-DESIGN.md)
-- 주인님 결정(2026-12-10 「6~8번 가안대로」): 초대 링크는 관리자가 복사해 직접 전달(시스템 발송 없음)·기한 7일,
--   상담당 고객 계정 5개까지, 계정을 만든 뒤에도 접수번호+4자리 조회 유지, 가입 동의 2개는 화면(D2)에서 새 버전으로.
--
-- 원칙
--   1) 초대로만 가입한다. 가입 허용 트리거를 「allowlist 또는 열린 초대 이메일」로 넓힌다(업무 계정 목록과 섞지 않는다).
--   2) 고객 계정(app.client_accounts)은 업무실을 만들 수 없다(workspaces BEFORE INSERT 트리거). 업무 데이터는 모두 업무실 소유 RLS 라 읽을 것이 없다.
--   3) 고객이 보는 것·할 수 있는 일은 접수번호 경로(진행 조회·FLOW-B 동의·FLOW-C 의견)와 같다. 본문을 내부 함수로 빼서 두 입구가 함께 쓴다.
--      기존 공개 RPC 는 서명·4자리 확인 뒤 같은 내부 함수를 부르도록 다시 정의한다(돌려주는 값은 그대로).
--   4) 초대 토큰 원문은 앱 서버가 만들고 DB 에는 sha256 만 온다. 수락은 이메일 확인을 마친 계정이, 초대와 같은 이메일일 때만.
--   5) 업무 계정(업무실 소유자)·관리자는 고객 계정이 될 수 없다(STAFF_ACCOUNT). 고객 정지는 기존 admin_suspend_account·api_pre_request 를 그대로 쓴다.

-- ─────────────────────────────────────────────
-- 1) 표
-- ─────────────────────────────────────────────
create table app.client_accounts (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  created_at   timestamptz not null default now()
);

create table app.client_invites (
  id               uuid primary key default gen_random_uuid(),
  inquiry_id       uuid not null references public.public_inquiries (id) on delete cascade,
  email            text not null check (email = lower(btrim(email)) and char_length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'),
  token_hash       text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at       timestamptz not null,
  status           text not null default 'open' check (status in ('open', 'accepted', 'revoked', 'expired')),
  attempts         integer not null default 0 check (attempts between 0 and 5),
  accepted_user_id uuid references auth.users (id) on delete set null,
  accepted_at      timestamptz,
  created_by       uuid not null references auth.users (id),
  created_at       timestamptz not null default now()
);
create unique index client_invites_open_uq on app.client_invites (inquiry_id, email) where status = 'open';
create index client_invites_email_idx on app.client_invites (email) where status = 'open';

create table app.client_account_inquiries (
  user_id     uuid not null references app.client_accounts (user_id) on delete cascade,
  inquiry_id  uuid not null references public.public_inquiries (id) on delete cascade,
  linked_at   timestamptz not null default now(),
  linked_by   uuid,
  unlinked_at timestamptz,
  unlinked_by uuid,
  primary key (user_id, inquiry_id)
);
create index client_account_inquiries_inquiry_idx on app.client_account_inquiries (inquiry_id) where unlinked_at is null;

-- 고칠 수 없는 기록. 외래 키 없이 값만(상위가 지워져도 남는다). 이메일은 남기지 않는다
create table app.client_account_log (
  id         uuid primary key default gen_random_uuid(),
  inquiry_id uuid,
  user_id    uuid,
  invite_id  uuid,
  action     text not null check (action in ('invite_create', 'invite_revoke', 'invite_accept', 'invite_wrong_email', 'unlink')),
  actor      text not null check (actor in ('client', 'admin')),
  actor_id   uuid,
  at         timestamptz not null default now()
);

alter table app.client_accounts enable row level security;
alter table app.client_invites enable row level security;
alter table app.client_account_inquiries enable row level security;
alter table app.client_account_log enable row level security;
revoke all on app.client_accounts, app.client_invites, app.client_account_inquiries, app.client_account_log from public, anon, authenticated;

create or replace function app.client_account_log_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'IMMUTABLE: 고객 계정 기록은 고칠 수 없습니다' using errcode = '42501';
end $$;
create trigger client_account_log_immutable before update or delete or truncate on app.client_account_log
  for each statement execute function app.client_account_log_immutable();

-- ─────────────────────────────────────────────
-- 2) 가입 허용(기존 함수 다시 정의) · 업무실 막기
-- ─────────────────────────────────────────────
create or replace function app.enforce_signup_allowlist() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email is null
     or not (exists (select 1 from public.signup_allowlist a where a.email = lower(btrim(new.email)))
             or exists (select 1 from app.client_invites v where v.email = lower(btrim(new.email)) and v.status = 'open' and v.expires_at > now())) then
    raise exception 'SIGNUP_NOT_ALLOWED: 허용되지 않은 이메일은 가입할 수 없습니다'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function app.enforce_signup_allowlist() from public, anon, authenticated;

create or replace function app.block_client_workspace() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from app.client_accounts c where c.user_id = new.owner_user_id) then
    raise exception 'CLIENT_ACCOUNT: 고객 계정은 업무실을 만들 수 없습니다' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function app.block_client_workspace() from public, anon, authenticated;
create trigger block_client_workspace before insert on public.workspaces
  for each row execute function app.block_client_workspace();

-- ─────────────────────────────────────────────
-- 3) 공통 본문(접수번호 경로와 계정 경로가 함께 쓴다)
-- ─────────────────────────────────────────────
-- 글 앞뒤 공백 정리. btrim 이 못 지우는 줄바꿈·탭·전각 공백까지(Tester QA-FLOWC-C1-01 제안 S1). 빈 글은 null
create or replace function app.feedback_clean(p text) returns text
language sql immutable set search_path = '' as $$
  select nullif(regexp_replace(coalesce(p, ''), '^[\s\u3000]+|[\s\u3000]+$', '', 'g'), '')
$$;
revoke execute on function app.feedback_clean(text) from public, anon, authenticated;

-- 진행 조회 결과(ok 빼고). public_lookup_progress 와 같은 모양
create or replace function app.progress_json(q public.public_inquiries) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'ref_code', q.ref_code,
    'company_name', q.company_name,
    'received_at', q.created_at,
    'projects', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'kind', p.kind, 'title', p.title, 'stage', p.stage, 'stage_changed_at', p.stage_changed_at,
        'stage_dates', (select coalesce(jsonb_object_agg(z.to_stage, z.at), '{}'::jsonb)
                          from (select l.to_stage, max(l.changed_at) as at from app.request_project_stage_log l where l.project_id = p.id group by l.to_stage) z),
        'items', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', i.id, 'kind', i.kind, 'title', i.title, 'description', i.description, 'stage', i.stage,
                    'link_url', i.link_url, 'has_file', i.file_key is not null, 'file_name', i.file_name, 'file_mime', i.file_mime,
                    'file_bytes', i.file_bytes, 'doc_status', i.doc_status, 'updated_at', i.updated_at) order by i.created_at, i.id), '[]'::jsonb)
                    from app.request_project_items i where i.project_id = p.id and i.hidden_at is null and i.client_visible),
        'updates', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', u.id, 'stage', u.stage, 'title', u.title, 'body', u.body, 'created_at', u.created_at,
                    'item_ids', (select coalesce(jsonb_agg(x order by o), '[]'::jsonb) from unnest(u.item_ids) with ordinality as t(x, o)
                                  where exists (select 1 from app.request_project_items i where i.id = x and i.hidden_at is null and i.client_visible)))
                    order by u.created_at desc, u.id), '[]'::jsonb)
                    from app.request_project_updates u where u.project_id = p.id and u.hidden_at is null and u.client_visible))
      order by p.sort_order, p.created_at, p.id), '[]'::jsonb)
      from app.request_projects p where p.inquiry_id = q.id))
$$;
revoke execute on function app.progress_json(public.public_inquiries) from public, anon, authenticated;

create or replace function app.fb_review(p_inquiry uuid, p_client text, p_item_id uuid, p_item_revision integer, p_action text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  i   app.request_project_items;
  p   app.request_projects;
  nt  text := app.feedback_clean(p_note);
  rid uuid;
begin
  if p_action is null or p_action not in ('approve', 'revise') or (p_action = 'revise' and nt is null) or char_length(coalesce(nt, '')) > 1000 then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  select i2.* into i from app.request_project_items i2 join app.request_projects p2 on p2.id = i2.project_id
   where i2.id = p_item_id and p2.inquiry_id = p_inquiry
   for update of i2;
  if i.id is null or not app.feedback_reviewable(i) then
    return jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  end if;
  select * into p from app.request_projects x where x.id = i.project_id;
  if p.stage = 'stopped' then
    return jsonb_build_object('ok', false, 'error', 'LOCKED');
  end if;
  if p_item_revision is distinct from i.revision then
    return jsonb_build_object('ok', false, 'error', 'STALE');
  end if;
  if not app.feedback_write_ok(p_inquiry, p_client) then
    return jsonb_build_object('ok', false, 'error', 'RATE_LIMITED');
  end if;
  update app.request_item_reviews r set cancelled_at = now() where r.item_id = i.id and r.cancelled_at is null and r.acked_at is null;
  insert into app.request_item_reviews (project_id, item_id, item_revision, action, note, client_hash)
  values (i.project_id, i.id, i.revision, p_action, nt, p_client) returning id into rid;
  insert into app.request_feedback_log (inquiry_id, project_id, action, target_id, actor, client_hash) values (p_inquiry, i.project_id, 'review', rid, 'client', p_client);
  perform app.feedback_notify(p_inquiry);
  return jsonb_build_object('ok', true, 'id', rid, 'state', app.item_review_state(i));
end $$;
revoke execute on function app.fb_review(uuid, text, uuid, integer, text, text) from public, anon, authenticated;

create or replace function app.fb_review_cancel(p_inquiry uuid, p_client text, p_review_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r app.request_item_reviews;
begin
  select r2.* into r from app.request_item_reviews r2 join app.request_projects p on p.id = r2.project_id
   where r2.id = p_review_id and p.inquiry_id = p_inquiry and r2.cancelled_at is null
   for update of r2;
  if r.id is null then
    return jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  end if;
  if r.acked_at is not null then
    return jsonb_build_object('ok', false, 'error', 'ACKED');
  end if;
  if not app.feedback_write_ok(p_inquiry, p_client) then
    return jsonb_build_object('ok', false, 'error', 'RATE_LIMITED');
  end if;
  update app.request_item_reviews x set cancelled_at = now() where x.id = r.id;
  insert into app.request_feedback_log (inquiry_id, project_id, action, target_id, actor, client_hash) values (p_inquiry, r.project_id, 'review_cancel', r.id, 'client', p_client);
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function app.fb_review_cancel(uuid, text, uuid) from public, anon, authenticated;

create or replace function app.fb_comment(p_inquiry uuid, p_client text, p_project_id uuid, p_item_id uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p   app.request_projects;
  b   text := app.feedback_clean(p_body);
  cid uuid;
begin
  if b is null or char_length(b) > 1000 then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  select * into p from app.request_projects x where x.id = p_project_id and x.inquiry_id = p_inquiry;
  if p.id is null
     or (p_item_id is not null and not exists (select 1 from app.request_project_items i where i.id = p_item_id and i.project_id = p.id and i.hidden_at is null and i.client_visible)) then
    return jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  end if;
  if p.stage = 'stopped' then
    return jsonb_build_object('ok', false, 'error', 'LOCKED');
  end if;
  if not app.feedback_write_ok(p_inquiry, p_client) then
    return jsonb_build_object('ok', false, 'error', 'RATE_LIMITED');
  end if;
  insert into app.request_feedback_comments (project_id, item_id, author_kind, client_hash, body) values (p.id, p_item_id, 'client', p_client, b) returning id into cid;
  insert into app.request_feedback_log (inquiry_id, project_id, action, target_id, actor, client_hash) values (p_inquiry, p.id, 'comment', cid, 'client', p_client);
  perform app.feedback_notify(p_inquiry);
  return jsonb_build_object('ok', true, 'id', cid);
end $$;
revoke execute on function app.fb_comment(uuid, text, uuid, uuid, text) from public, anon, authenticated;

create or replace function app.fb_comment_delete(p_inquiry uuid, p_client text, p_comment_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.request_feedback_comments;
begin
  select c2.* into c from app.request_feedback_comments c2 join app.request_projects p on p.id = c2.project_id
   where c2.id = p_comment_id and p.inquiry_id = p_inquiry and c2.author_kind = 'client' and c2.deleted_at is null
   for update of c2;
  if c.id is null then
    return jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  end if;
  if c.acked_at is not null then
    return jsonb_build_object('ok', false, 'error', 'ACKED');
  end if;
  if c.created_at <= now() - interval '10 minutes' then
    return jsonb_build_object('ok', false, 'error', 'EXPIRED');
  end if;
  if not app.feedback_write_ok(p_inquiry, p_client) then
    return jsonb_build_object('ok', false, 'error', 'RATE_LIMITED');
  end if;
  update app.request_feedback_comments x set deleted_at = now(), deleted_by_kind = 'client' where x.id = c.id;
  insert into app.request_feedback_log (inquiry_id, project_id, action, target_id, actor, client_hash) values (p_inquiry, c.project_id, 'comment_delete', c.id, 'client', p_client);
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function app.fb_comment_delete(uuid, text, uuid) from public, anon, authenticated;

-- FLOW-B 고객 동의: 요청·내 동의 목록(한 상담)
create or replace function app.case_requests_json(p_inquiry uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'requests', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id, 'requested_scope', r.requested_scope, 'expires_at', r.expires_at, 'preview', app.public_case_json(c))
        order by r.requested_at), '[]'::jsonb)
        from app.public_case_consent_requests r
        join app.public_cases c on c.id = r.case_id
        join app.request_projects p on p.id = r.project_id
       where p.inquiry_id = p_inquiry and r.status = 'open' and r.expires_at > now() and r.preview_revision = c.revision),
    'consents', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', k.id, 'case_title', c.title, 'status', c.status, 'scope', k.scope, 'consented_at', k.consented_at)
        order by k.consented_at), '[]'::jsonb)
        from app.public_case_consents k
        join app.public_cases c on c.id = k.case_id
        join app.request_projects p on p.id = c.project_id
       where p.inquiry_id = p_inquiry and k.withdrawn_at is null))
$$;
revoke execute on function app.case_requests_json(uuid) from public, anon, authenticated;

-- p_client_ref: 접수번호 경로는 접수번호, 계정 경로는 user id
create or replace function app.case_consent(p_inquiry uuid, p_client text, p_client_ref text, p_request_id uuid, p_scope jsonb, p_text_version text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r   app.public_case_consent_requests;
  c   app.public_cases;
  kid uuid;
begin
  select x.* into r from app.public_case_consent_requests x join app.request_projects p on p.id = x.project_id
   where x.id = p_request_id and p.inquiry_id = p_inquiry
   for update of x;
  if r.id is null then
    return jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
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
  values (c.id, r.id, 'client_self', 'client', p_scope, c.revision, p_text_version, p_client_ref, p_client)
  returning id into kid;
  update app.public_case_consent_requests x set status = 'answered', answered_at = now() where x.id = r.id;
  insert into app.public_case_log (case_id, action, actor, from_status, to_status) values (c.id, 'consent', 'client', c.status, c.status);
  return jsonb_build_object('ok', true, 'consent_id', kid);
end $$;
revoke execute on function app.case_consent(uuid, text, text, uuid, jsonb, text) from public, anon, authenticated;

create or replace function app.case_withdraw(p_inquiry uuid, p_consent_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  k    app.public_case_consents;
  keys text[] := '{}';
begin
  select k2.* into k from app.public_case_consents k2
    join app.public_cases c on c.id = k2.case_id join app.request_projects p on p.id = c.project_id
   where k2.id = p_consent_id and p.inquiry_id = p_inquiry and k2.withdrawn_at is null
   for update of k2;
  if k.id is null then
    return jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  end if;
  update app.public_case_consents x set withdrawn_at = now(), withdraw_actor = 'client' where x.id = k.id;
  insert into app.public_case_log (case_id, action, actor, note) values (k.case_id, 'consent_withdraw', 'client', null);
  if (app.public_case_valid_consent(k.case_id)).id is null then
    keys := app.public_case_take_down(k.case_id, 'client', null, '고객 동의 철회');
  end if;
  return jsonb_build_object('ok', true, 'remove_keys', to_jsonb(keys));
end $$;
revoke execute on function app.case_withdraw(uuid, uuid) from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 4) 기존 공개 RPC 다시 정의: 서명·4자리 확인은 그대로, 본문은 공통 함수(돌려주는 값 같음)
-- ─────────────────────────────────────────────
create or replace function public.public_lookup_progress(
  p_ref_code text, p_phone_last4 text, p_client_hash text, p_signed_at bigint, p_nonce uuid, p_signature text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  secret text;
  now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  rc     text := upper(btrim(coalesce(p_ref_code, '')));
  l4     text := btrim(coalesce(p_phone_last4, ''));
  q      public.public_inquiries;
begin
  select s.value into secret from app.server_secrets s where s.name = 'public_inquiry_signing';
  if secret is null then
    raise exception 'NOT_CONFIGURED: 서명 키가 DB 에 없습니다' using errcode = 'P0001';
  end if;
  if p_client_hash is null or p_signed_at is null or p_nonce is null or p_signature is null or p_ref_code is null or p_phone_last4 is null
     or lower(p_signature) <> app.hmac_sha256(convert_to(secret, 'UTF8'),
          convert_to('public_progress_lookup|' || p_signed_at || '|' || p_nonce || '|' || p_client_hash || '|' || p_ref_code || '|' || p_phone_last4, 'UTF8')) then
    raise exception 'BAD_SIGNATURE: 서버 서명이 맞지 않습니다' using errcode = '42501';
  end if;
  if abs(now_ms - p_signed_at) > 300000 then
    raise exception 'BAD_SIGNATURE: 서명 시각이 너무 오래되었습니다' using errcode = '42501';
  end if;
  if p_client_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'VALIDATION: 접속 구분 값이 올바르지 않습니다' using errcode = '22023';
  end if;
  if rc !~ '^ND-[0-9]{6}-[0-9A-F]{6}$' or l4 !~ '^[0-9]{4}$' then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  if app.progress_lookup_gate(rc, p_client_hash) <> 'OK' then
    return jsonb_build_object('ok', false, 'error', 'RATE_LIMITED');
  end if;
  select * into q from public.public_inquiries i where i.ref_code = rc and right(i.phone_digits, 4) = l4;
  insert into app.progress_lookup_attempts (ref_code, client_hash, ok) values (rc, p_client_hash, q.id is not null);
  if q.id is null then
    return jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  end if;
  return jsonb_build_object('ok', true) || app.progress_json(q);
end $$;

create or replace function public.public_progress_review(
  p_ref_code text, p_phone_last4 text, p_client_hash text, p_signed_at bigint, p_nonce uuid, p_signature text,
  p_item_id uuid, p_item_revision integer, p_action text, p_note text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g record;
begin
  perform app.public_case_client_verify('public_feedback_review|' || p_signed_at || '|' || p_nonce || '|' || p_client_hash || '|' || p_ref_code || '|' || p_phone_last4
                                        || '|' || p_item_id || '|' || p_item_revision || '|' || coalesce(p_action, '') || '|' || app.feedback_text_hash(p_note),
                                        p_client_hash, p_signed_at, p_nonce, p_signature);
  select * into g from app.public_case_client_inquiry(p_ref_code, p_phone_last4, p_client_hash);
  if g.error is not null then
    return jsonb_build_object('ok', false, 'error', g.error);
  end if;
  return app.fb_review(g.inquiry_id, p_client_hash, p_item_id, p_item_revision, p_action, p_note);
end $$;

create or replace function public.public_progress_review_cancel(
  p_ref_code text, p_phone_last4 text, p_client_hash text, p_signed_at bigint, p_nonce uuid, p_signature text, p_review_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g record;
begin
  perform app.public_case_client_verify('public_feedback_review_cancel|' || p_signed_at || '|' || p_nonce || '|' || p_client_hash || '|' || p_ref_code || '|' || p_phone_last4
                                        || '|' || p_review_id, p_client_hash, p_signed_at, p_nonce, p_signature);
  select * into g from app.public_case_client_inquiry(p_ref_code, p_phone_last4, p_client_hash);
  if g.error is not null then
    return jsonb_build_object('ok', false, 'error', g.error);
  end if;
  return app.fb_review_cancel(g.inquiry_id, p_client_hash, p_review_id);
end $$;

create or replace function public.public_progress_comment(
  p_ref_code text, p_phone_last4 text, p_client_hash text, p_signed_at bigint, p_nonce uuid, p_signature text,
  p_project_id uuid, p_item_id uuid, p_body text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g record;
begin
  perform app.public_case_client_verify('public_feedback_comment|' || p_signed_at || '|' || p_nonce || '|' || p_client_hash || '|' || p_ref_code || '|' || p_phone_last4
                                        || '|' || p_project_id || '|' || coalesce(p_item_id::text, '-') || '|' || app.feedback_text_hash(p_body),
                                        p_client_hash, p_signed_at, p_nonce, p_signature);
  select * into g from app.public_case_client_inquiry(p_ref_code, p_phone_last4, p_client_hash);
  if g.error is not null then
    return jsonb_build_object('ok', false, 'error', g.error);
  end if;
  return app.fb_comment(g.inquiry_id, p_client_hash, p_project_id, p_item_id, p_body);
end $$;

create or replace function public.public_progress_comment_delete(
  p_ref_code text, p_phone_last4 text, p_client_hash text, p_signed_at bigint, p_nonce uuid, p_signature text, p_comment_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g record;
begin
  perform app.public_case_client_verify('public_feedback_comment_delete|' || p_signed_at || '|' || p_nonce || '|' || p_client_hash || '|' || p_ref_code || '|' || p_phone_last4
                                        || '|' || p_comment_id, p_client_hash, p_signed_at, p_nonce, p_signature);
  select * into g from app.public_case_client_inquiry(p_ref_code, p_phone_last4, p_client_hash);
  if g.error is not null then
    return jsonb_build_object('ok', false, 'error', g.error);
  end if;
  return app.fb_comment_delete(g.inquiry_id, p_client_hash, p_comment_id);
end $$;

create or replace function public.public_progress_case_requests(
  p_ref_code text, p_phone_last4 text, p_client_hash text, p_signed_at bigint, p_nonce uuid, p_signature text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g record;
begin
  perform app.public_case_client_verify('public_case_requests|' || p_signed_at || '|' || p_nonce || '|' || p_client_hash || '|' || p_ref_code || '|' || p_phone_last4,
                                        p_client_hash, p_signed_at, p_nonce, p_signature);
  select * into g from app.public_case_client_inquiry(p_ref_code, p_phone_last4, p_client_hash);
  if g.error is not null then
    return jsonb_build_object('ok', false, 'error', g.error);
  end if;
  return jsonb_build_object('ok', true, 'consent_text_version', app.public_case_consent_version()) || app.case_requests_json(g.inquiry_id);
end $$;

create or replace function public.public_progress_case_consent(
  p_ref_code text, p_phone_last4 text, p_client_hash text, p_signed_at bigint, p_nonce uuid, p_signature text,
  p_request_id uuid, p_scope jsonb, p_text_version text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g record;
begin
  perform app.public_case_client_verify('public_case_consent|' || p_signed_at || '|' || p_nonce || '|' || p_client_hash || '|' || p_ref_code || '|' || p_phone_last4
                                        || '|' || p_request_id || '|' || coalesce(app.public_case_scope_sig(p_scope), '') || '|' || coalesce(p_text_version, ''),
                                        p_client_hash, p_signed_at, p_nonce, p_signature);
  select * into g from app.public_case_client_inquiry(p_ref_code, p_phone_last4, p_client_hash);
  if g.error is not null then
    return jsonb_build_object('ok', false, 'error', g.error);
  end if;
  return app.case_consent(g.inquiry_id, p_client_hash, upper(btrim(p_ref_code)), p_request_id, p_scope, p_text_version);
end $$;

create or replace function public.public_progress_case_withdraw(
  p_ref_code text, p_phone_last4 text, p_client_hash text, p_signed_at bigint, p_nonce uuid, p_signature text, p_consent_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g record;
begin
  perform app.public_case_client_verify('public_case_withdraw|' || p_signed_at || '|' || p_nonce || '|' || p_client_hash || '|' || p_ref_code || '|' || p_phone_last4
                                        || '|' || p_consent_id, p_client_hash, p_signed_at, p_nonce, p_signature);
  select * into g from app.public_case_client_inquiry(p_ref_code, p_phone_last4, p_client_hash);
  if g.error is not null then
    return jsonb_build_object('ok', false, 'error', g.error);
  end if;
  return app.case_withdraw(g.inquiry_id, p_consent_id);
end $$;

-- ─────────────────────────────────────────────
-- 5) 고객 계정 RPC(authenticated). 돌려줌: { ok: true, ... } 또는 { ok: false, error: NOT_CLIENT | SUSPENDED | NOT_FOUND | (C·B 와 같은 오류) }
-- ─────────────────────────────────────────────
-- 계정 경로의 접속 구분 값(쓰기 횟수 제한·기록용). 계정마다 고정
create or replace function app.client_account_hash(p_user uuid) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to('client_account:' || p_user, 'UTF8')), 'hex')
$$;
revoke execute on function app.client_account_hash(uuid) from public, anon, authenticated;

-- 지금 로그인한 고객의 상태. p_inquiry 가 있으면 그 상담에 연결됐는지도 본다. null 이면 통과
create or replace function app.client_gate(p_inquiry uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null or not exists (select 1 from app.client_accounts c where c.user_id = auth.uid()) then 'NOT_CLIENT'
    when exists (select 1 from app.account_suspensions s where s.user_id = auth.uid()) then 'SUSPENDED'
    when p_inquiry is not null and not exists (select 1 from app.client_account_inquiries l where l.user_id = auth.uid() and l.inquiry_id = p_inquiry and l.unlinked_at is null) then 'NOT_FOUND'
  end
$$;
revoke execute on function app.client_gate(uuid) from public, anon, authenticated;

-- 앱이 묻는 「나는 고객인가」. 업무 계정이면 client=false
create or replace function public.my_client_account() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('client', true, 'display_name', c.display_name,
                     'suspended', exists (select 1 from app.account_suspensions s where s.user_id = c.user_id))
                     from app.client_accounts c where c.user_id = auth.uid()),
                  jsonb_build_object('client', false))
$$;

create or replace function public.client_my_progress() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare e text := app.client_gate(null);
begin
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  return jsonb_build_object('ok', true, 'inquiries', (
    select coalesce(jsonb_agg(jsonb_build_object('inquiry_id', q.id) || app.progress_json(q) order by q.created_at desc, q.id), '[]'::jsonb)
      from public.public_inquiries q join app.client_account_inquiries l on l.inquiry_id = q.id
     where l.user_id = auth.uid() and l.unlinked_at is null));
end $$;

create or replace function public.client_my_feedback() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare e text := app.client_gate(null);
begin
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  return jsonb_build_object('ok', true, 'inquiries', (
    select coalesce(jsonb_agg(jsonb_build_object('inquiry_id', l.inquiry_id, 'projects', app.client_feedback_json(l.inquiry_id)) order by l.linked_at, l.inquiry_id), '[]'::jsonb)
      from app.client_account_inquiries l where l.user_id = auth.uid() and l.unlinked_at is null));
end $$;

create or replace function public.client_case_requests() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare e text := app.client_gate(null);
begin
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  return jsonb_build_object('ok', true, 'consent_text_version', app.public_case_consent_version(), 'inquiries', (
    select coalesce(jsonb_agg(jsonb_build_object('inquiry_id', l.inquiry_id) || app.case_requests_json(l.inquiry_id) order by l.linked_at, l.inquiry_id), '[]'::jsonb)
      from app.client_account_inquiries l where l.user_id = auth.uid() and l.unlinked_at is null));
end $$;

create or replace function public.client_review(p_inquiry_id uuid, p_item_id uuid, p_item_revision integer, p_action text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e text := app.client_gate(p_inquiry_id);
begin
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  return app.fb_review(p_inquiry_id, app.client_account_hash(auth.uid()), p_item_id, p_item_revision, p_action, p_note);
end $$;

create or replace function public.client_review_cancel(p_inquiry_id uuid, p_review_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e text := app.client_gate(p_inquiry_id);
begin
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  return app.fb_review_cancel(p_inquiry_id, app.client_account_hash(auth.uid()), p_review_id);
end $$;

create or replace function public.client_comment(p_inquiry_id uuid, p_project_id uuid, p_item_id uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e text := app.client_gate(p_inquiry_id);
begin
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  return app.fb_comment(p_inquiry_id, app.client_account_hash(auth.uid()), p_project_id, p_item_id, p_body);
end $$;

create or replace function public.client_comment_delete(p_inquiry_id uuid, p_comment_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e text := app.client_gate(p_inquiry_id);
begin
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  return app.fb_comment_delete(p_inquiry_id, app.client_account_hash(auth.uid()), p_comment_id);
end $$;

create or replace function public.client_case_consent(p_inquiry_id uuid, p_request_id uuid, p_scope jsonb, p_text_version text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e text := app.client_gate(p_inquiry_id);
begin
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  return app.case_consent(p_inquiry_id, app.client_account_hash(auth.uid()), auth.uid()::text, p_request_id, p_scope, p_text_version);
end $$;

create or replace function public.client_case_withdraw(p_inquiry_id uuid, p_consent_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e text := app.client_gate(p_inquiry_id);
begin
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  return app.case_withdraw(p_inquiry_id, p_consent_id);
end $$;

-- ─────────────────────────────────────────────
-- 6) 초대 확인(익명)·수락(로그인)
-- ─────────────────────────────────────────────
-- 링크가 쓸 수 있는지만. 이유는 나누지 않는다. 토큰은 32바이트 무작위라 추측 잠금은 두지 않는다
create or replace function public.public_check_client_invite(p_token_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('ok', true, 'email_masked', app.mask_email(v.email), 'company_name', q.company_name)
                     from app.client_invites v join public.public_inquiries q on q.id = v.inquiry_id
                    where p_token_hash ~ '^[0-9a-f]{64}$' and v.token_hash = p_token_hash and v.status = 'open' and v.expires_at > now()),
                  jsonb_build_object('ok', false))
$$;

-- 돌려줌: { ok: true, inquiry_id, ref_code } 또는 { ok: false, error: INVALID | STAFF_ACCOUNT | LIMIT }
create or replace function public.accept_client_invite(p_token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid  uuid := auth.uid();
  u    record;
  v    app.client_invites;
  q    public.public_inquiries;
begin
  if uid is null or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  select x.* into v from app.client_invites x where x.token_hash = p_token_hash for update;
  if v.id is null or v.status <> 'open' then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  if v.expires_at <= now() then
    update app.client_invites x set status = 'expired' where x.id = v.id;
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  select a.email, a.email_confirmed_at into u from auth.users a where a.id = uid;
  -- 이메일 확인을 마친, 초대와 같은 이메일만. 틀리면 5번째에 초대를 닫는다
  if u.email_confirmed_at is null or lower(btrim(coalesce(u.email, ''))) <> v.email then
    update app.client_invites x set attempts = x.attempts + 1, status = case when x.attempts + 1 >= 5 then 'revoked' else x.status end where x.id = v.id;
    insert into app.client_account_log (inquiry_id, user_id, invite_id, action, actor, actor_id) values (v.inquiry_id, uid, v.id, 'invite_wrong_email', 'client', uid);
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  if exists (select 1 from public.workspaces w where w.owner_user_id = uid) or exists (select 1 from app.admins a where a.user_id = uid) then
    return jsonb_build_object('ok', false, 'error', 'STAFF_ACCOUNT');
  end if;
  perform pg_advisory_xact_lock(hashtext('client_link:' || v.inquiry_id));
  if (select count(*) from app.client_account_inquiries l where l.inquiry_id = v.inquiry_id and l.unlinked_at is null and l.user_id <> uid) >= 5 then
    return jsonb_build_object('ok', false, 'error', 'LIMIT');
  end if;
  select * into q from public.public_inquiries i where i.id = v.inquiry_id;
  insert into app.client_accounts (user_id, display_name) values (uid, q.contact_name) on conflict (user_id) do nothing;
  insert into app.client_account_inquiries (user_id, inquiry_id, linked_by) values (uid, v.inquiry_id, v.created_by)
  on conflict (user_id, inquiry_id) do update set linked_at = now(), linked_by = excluded.linked_by, unlinked_at = null, unlinked_by = null;
  update app.client_invites x set status = 'accepted', accepted_user_id = uid, accepted_at = now() where x.id = v.id;
  insert into app.client_account_log (inquiry_id, user_id, invite_id, action, actor, actor_id) values (v.inquiry_id, uid, v.id, 'invite_accept', 'client', uid);
  return jsonb_build_object('ok', true, 'inquiry_id', q.id, 'ref_code', q.ref_code);
end $$;

-- ─────────────────────────────────────────────
-- 7) 관리자 RPC
-- ─────────────────────────────────────────────
-- 초대 만들기. 토큰 원문은 앱 서버가 만들어 sha256 만 넘긴다. 같은 상담·이메일의 열린 초대는 닫고 새로 만든다
create or replace function public.admin_create_client_invite(p_inquiry_id uuid, p_email text, p_token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me  uuid := app.assert_admin();
  e   text := lower(btrim(coalesce(p_email, '')));
  uid uuid;
  v   app.client_invites;
begin
  if not exists (select 1 from public.public_inquiries i where i.id = p_inquiry_id) then
    raise exception 'NOT_FOUND: 상담을 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if char_length(e) > 254 or e !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then
    raise exception 'VALIDATION: 이메일 형식을 확인해 주세요' using errcode = '22023';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'VALIDATION: 초대 토큰이 올바르지 않습니다' using errcode = '22023';
  end if;
  select u.id into uid from auth.users u where lower(u.email) = e;
  if uid is not null and (exists (select 1 from public.workspaces w where w.owner_user_id = uid) or exists (select 1 from app.admins a where a.user_id = uid)) then
    raise exception 'VALIDATION: 업무 계정 이메일은 고객으로 초대할 수 없습니다' using errcode = '22023';
  end if;
  if uid is not null and exists (select 1 from app.client_account_inquiries l where l.user_id = uid and l.inquiry_id = p_inquiry_id and l.unlinked_at is null) then
    raise exception 'VALIDATION: 이미 이 상담에 연결된 계정입니다' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('client_link:' || p_inquiry_id));
  if (select count(*) from app.client_account_inquiries l where l.inquiry_id = p_inquiry_id and l.unlinked_at is null) >= 5 then
    raise exception 'VALIDATION: 한 상담에는 고객 계정을 5개까지 연결할 수 있습니다' using errcode = '22023';
  end if;
  update app.client_invites x set status = 'revoked' where x.inquiry_id = p_inquiry_id and x.email = e and x.status = 'open';
  insert into app.client_invites (inquiry_id, email, token_hash, expires_at, created_by)
  values (p_inquiry_id, e, p_token_hash, now() + interval '7 days', me) returning * into v;
  insert into app.client_account_log (inquiry_id, invite_id, action, actor, actor_id) values (p_inquiry_id, v.id, 'invite_create', 'admin', me);
  perform app.admin_log(me, 'admin_create_client_invite', jsonb_build_object('inquiry_id', p_inquiry_id, 'email', app.mask_email(e)), 1);
  return jsonb_build_object('id', v.id, 'expires_at', v.expires_at);
end $$;

create or replace function public.admin_revoke_client_invite(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  v  app.client_invites;
begin
  update app.client_invites x set status = 'revoked' where x.id = p_id and x.status = 'open' returning * into v;
  if v.id is null then
    raise exception 'NOT_FOUND: 열린 초대가 아닙니다' using errcode = 'P0002';
  end if;
  insert into app.client_account_log (inquiry_id, invite_id, action, actor, actor_id) values (v.inquiry_id, v.id, 'invite_revoke', 'admin', me);
  perform app.admin_log(me, 'admin_revoke_client_invite', jsonb_build_object('id', p_id), 1);
end $$;

-- 한 상담의 고객 계정·초대(이메일은 가려서). 정지는 기존 admin_suspend_account 로
create or replace function public.admin_list_client_accounts(p_inquiry_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  r  jsonb;
begin
  r := jsonb_build_object(
    'accounts', (select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', l.user_id, 'email_masked', app.mask_email(u.email::text), 'display_name', c.display_name,
        'linked_at', l.linked_at, 'unlinked_at', l.unlinked_at,
        'suspended', exists (select 1 from app.account_suspensions s where s.user_id = l.user_id)) order by l.linked_at, l.user_id), '[]'::jsonb)
        from app.client_account_inquiries l join app.client_accounts c on c.user_id = l.user_id left join auth.users u on u.id = l.user_id
       where l.inquiry_id = p_inquiry_id),
    'invites', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', v.id, 'email_masked', app.mask_email(v.email),
        'status', case when v.status = 'open' and v.expires_at <= now() then 'expired' else v.status end,
        'expires_at', v.expires_at, 'created_at', v.created_at, 'accepted_at', v.accepted_at) order by v.created_at desc, v.id), '[]'::jsonb)
        from app.client_invites v where v.inquiry_id = p_inquiry_id));
  perform app.admin_log(me, 'admin_list_client_accounts', jsonb_build_object('inquiry_id', p_inquiry_id), jsonb_array_length(r -> 'accounts'));
  return r;
end $$;

create or replace function public.admin_unlink_client_account(p_user_id uuid, p_inquiry_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin();
begin
  update app.client_account_inquiries l set unlinked_at = now(), unlinked_by = me
   where l.user_id = p_user_id and l.inquiry_id = p_inquiry_id and l.unlinked_at is null;
  if not found then
    raise exception 'NOT_FOUND: 연결된 계정이 아닙니다' using errcode = 'P0002';
  end if;
  insert into app.client_account_log (inquiry_id, user_id, action, actor, actor_id) values (p_inquiry_id, p_user_id, 'unlink', 'admin', me);
  perform app.admin_log(me, 'admin_unlink_client_account', jsonb_build_object('user_id', p_user_id, 'inquiry_id', p_inquiry_id), 1);
end $$;

-- ─────────────────────────────────────────────
-- 8) 실행 권한
-- ─────────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array[
    'public.my_client_account()', 'public.client_my_progress()', 'public.client_my_feedback()', 'public.client_case_requests()',
    'public.client_review(uuid, uuid, integer, text, text)', 'public.client_review_cancel(uuid, uuid)',
    'public.client_comment(uuid, uuid, uuid, text)', 'public.client_comment_delete(uuid, uuid)',
    'public.client_case_consent(uuid, uuid, jsonb, text)', 'public.client_case_withdraw(uuid, uuid)',
    'public.accept_client_invite(text)',
    'public.admin_create_client_invite(uuid, text, text)', 'public.admin_revoke_client_invite(uuid)',
    'public.admin_list_client_accounts(uuid)', 'public.admin_unlink_client_account(uuid, uuid)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke execute on function public.public_check_client_invite(text) from public;
grant execute on function public.public_check_client_invite(text) to anon, authenticated;
