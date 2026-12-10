-- FLOW-C-IMPL-01 C1 결과물별 승인·수정 요청·댓글 — 설계 Plan/Claude-Backend-20261210/FLOW-C-DESIGN.md
-- 주인님 결정(2026-12-10 「6~8번 가안대로」): 고객 「승인」은 계약 효력 없는 확인 표시, 관리자 쪽 의견 알림은 기존 받는 사람에게 바로(30분 묶음),
-- 고객 쪽 알림은 문자 먼저(이 migration 에는 넣지 않음 — C3).
-- 원칙
--   1) 고객 쓰기는 기록뿐(승인·수정 요청·댓글과 그 취소). 단계·파일·공개는 관리자만.
--   2) 관리자가 「확인」하기 전에는 고객이 취소할 수 있다. 지우지 않고 표시만(삭제는 상위 행이 지워질 때만).
--   3) 승인·수정 요청은 고객이 본 자료 판(revision)을 적는다. 관리자가 자료를 고치면 「다시 확인 필요」.
--   4) 고객 RPC 는 FLOW-B 와 같은 서버 서명·한 번 쓰는 nonce·실패 잠금(app.public_case_client_verify / _inquiry). 남의 것은 NOT_FOUND.
--   5) 쓰기 횟수는 따로 센다(실패 잠금은 틀린 시도만 센다).
--   6) 알림: 기존 app.notify_outbox 에 kind·item_count 를 더해 관리자에게 「고객 의견 N건」만(본문 없음). 카카오는 서식이 새 상담용뿐이라 넣지 않는다.
-- 되돌림: Plan/Claude-Backend-20261210/FLOW-C-IMPL-01/rollback_20261211001000.sql

-- ─────────────────────────────────────────────
-- 1) 표
-- ─────────────────────────────────────────────
create table app.request_item_reviews (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references app.request_projects (id) on delete cascade,
  item_id       uuid not null references app.request_project_items (id) on delete cascade,
  item_revision integer not null check (item_revision >= 1),
  action        text not null check (action in ('approve', 'revise')),
  note          text check (note is null or char_length(note) between 1 and 1000),
  client_hash   text not null check (client_hash ~ '^[0-9a-f]{64}$'),
  created_at    timestamptz not null default now(),
  cancelled_at  timestamptz,
  acked_at      timestamptz,
  acked_by      uuid references auth.users (id) on delete set null,
  check (action = 'approve' or note is not null),
  check (cancelled_at is null or acked_at is null)
);
create index request_item_reviews_item_idx on app.request_item_reviews (item_id, created_at desc);
create index request_item_reviews_open_idx on app.request_item_reviews (created_at) where acked_at is null and cancelled_at is null;

create table app.request_feedback_comments (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references app.request_projects (id) on delete cascade,
  item_id         uuid references app.request_project_items (id) on delete cascade,
  author_kind     text not null check (author_kind in ('client', 'admin')),
  author_id       uuid references auth.users (id) on delete set null,
  client_hash     text check (client_hash is null or client_hash ~ '^[0-9a-f]{64}$'),
  body            text not null check (char_length(body) between 1 and 1000),
  created_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  deleted_by_kind text check (deleted_by_kind is null or deleted_by_kind in ('client', 'admin')),
  acked_at        timestamptz,
  acked_by        uuid references auth.users (id) on delete set null,
  check ((author_kind = 'client') = (client_hash is not null)),
  check ((deleted_at is null) = (deleted_by_kind is null))
);
create index request_feedback_comments_project_idx on app.request_feedback_comments (project_id, created_at);
create index request_feedback_comments_open_idx on app.request_feedback_comments (created_at)
  where author_kind = 'client' and acked_at is null and deleted_at is null;

-- 고칠 수 없는 기록. 상위 행이 지워져도 남도록 외래 키 없이 값만 둔다(개인정보 칸 없음)
create table app.request_feedback_log (
  seq         bigint generated always as identity primary key,
  inquiry_id  uuid not null,
  project_id  uuid not null,
  action      text not null check (action in ('review', 'review_cancel', 'comment', 'comment_delete', 'ack', 'reply', 'hide')),
  target_id   uuid,
  actor       text not null check (actor in ('client', 'admin')),
  actor_id    uuid,
  client_hash text,
  at          timestamptz not null default now()
);
create index request_feedback_log_inquiry_idx on app.request_feedback_log (inquiry_id, at) where actor = 'client';
create index request_feedback_log_client_idx on app.request_feedback_log (client_hash, at) where actor = 'client';

do $$
declare t text;
begin
  foreach t in array array['request_item_reviews', 'request_feedback_comments', 'request_feedback_log'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
  end loop;
end $$;

create or replace function app.request_feedback_log_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'FORBIDDEN: 의견 기록은 고칠 수 없습니다' using errcode = '42501';
end $$;
revoke execute on function app.request_feedback_log_immutable() from public, anon, authenticated;
create trigger request_feedback_log_immutable before update or delete on app.request_feedback_log
  for each statement execute function app.request_feedback_log_immutable();

-- 승인·수정 요청: 고칠 수 있는 것은 취소 표시 한 번, 확인 표시 한 번뿐. 지우기는 상위(프로젝트·자료)가 지워질 때(cascade)만
create or replace function app.request_item_review_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from app.request_project_items i where i.id = old.item_id) then
      raise exception 'FORBIDDEN: 승인·수정 요청 기록은 지울 수 없습니다' using errcode = '42501';
    end if;
    return old;
  end if;
  if (to_jsonb(new) - array['cancelled_at', 'acked_at', 'acked_by']) is distinct from (to_jsonb(old) - array['cancelled_at', 'acked_at', 'acked_by'])
     or (old.cancelled_at is not null and new.cancelled_at is distinct from old.cancelled_at)
     or (old.acked_at is not null and (new.acked_at, new.acked_by) is distinct from (old.acked_at, old.acked_by)) then
    raise exception 'FORBIDDEN: 승인·수정 요청 기록은 취소·확인 표시만 할 수 있습니다' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function app.request_item_review_guard() from public, anon, authenticated;
create trigger request_item_review_guard before update or delete on app.request_item_reviews
  for each row execute function app.request_item_review_guard();

-- 댓글: 고칠 수 있는 것은 삭제 표시 한 번, 확인 표시 한 번뿐. 지우기는 상위가 지워질 때만
create or replace function app.request_feedback_comment_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from app.request_projects p where p.id = old.project_id)
       and (old.item_id is null or exists (select 1 from app.request_project_items i where i.id = old.item_id)) then
      raise exception 'FORBIDDEN: 댓글 기록은 지울 수 없습니다' using errcode = '42501';
    end if;
    return old;
  end if;
  if (to_jsonb(new) - array['deleted_at', 'deleted_by_kind', 'acked_at', 'acked_by'])
       is distinct from (to_jsonb(old) - array['deleted_at', 'deleted_by_kind', 'acked_at', 'acked_by'])
     or (old.deleted_at is not null and (new.deleted_at, new.deleted_by_kind) is distinct from (old.deleted_at, old.deleted_by_kind))
     or (old.acked_at is not null and (new.acked_at, new.acked_by) is distinct from (old.acked_at, old.acked_by)) then
    raise exception 'FORBIDDEN: 댓글 기록은 삭제·확인 표시만 할 수 있습니다' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function app.request_feedback_comment_guard() from public, anon, authenticated;
create trigger request_feedback_comment_guard before update or delete on app.request_feedback_comments
  for each row execute function app.request_feedback_comment_guard();

-- ─────────────────────────────────────────────
-- 2) 알림 대기열: 종류·건수(기존 줄은 inquiry_new·1)
-- ─────────────────────────────────────────────
alter table app.notify_outbox
  add column kind text not null default 'inquiry_new' check (kind in ('inquiry_new', 'client_feedback')),
  add column item_count integer not null default 1 check (item_count between 1 and 100000);

-- 돌려주는 칸이 늘어나 다시 만든다(DB 먼저 → 앱. 예전 앱은 늘어난 칸을 무시한다)
drop function public.notify_claim(text[], integer, bigint, uuid, text);
create function public.notify_claim(p_channels text[], p_limit integer, p_signed_at bigint, p_nonce uuid, p_signature text)
returns table (id uuid, channel text, recipient text, ref_code text, summary text, received_at timestamptz, attempts integer, kind text, item_count integer)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  lim int := least(50, greatest(1, coalesce(p_limit, 20)));
begin
  perform app.notify_check_signature('notify_claim|' || p_signed_at || '|' || p_nonce || '|' || array_to_string(coalesce(p_channels, '{}'), ',') || '|' || lim,
                                     p_signed_at, p_nonce, p_signature);
  return query
    with picked as (
      select o.id from app.notify_outbox o
       where o.channel = any (coalesce(p_channels, '{}'))
         and coalesce(o.retried_at, o.created_at) > now() - interval '1 day'
         and o.attempts < app.notify_max_attempts()
         and (o.status in ('pending', 'failed') or (o.status = 'sending' and o.lease_until < now()))
       order by o.created_at
       limit lim
       for update skip locked
    )
    update app.notify_outbox o set status = 'sending', attempts = o.attempts + 1, lease_until = now() + interval '2 minutes'
      from picked where o.id = picked.id
    returning o.id, o.channel, o.recipient, o.ref_code, o.summary, o.received_at, o.attempts, o.kind, o.item_count;
end;
$$;
revoke execute on function public.notify_claim(text[], integer, bigint, uuid, text) from public;
grant execute on function public.notify_claim(text[], integer, bigint, uuid, text) to anon, authenticated;

create or replace function app.feedback_notify_one(q public.public_inquiries, p_channel text, p_recipient text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update app.notify_outbox o set item_count = o.item_count + 1
   where o.inquiry_id = q.id and o.kind = 'client_feedback' and o.channel = p_channel and o.recipient = p_recipient
     and o.status = 'pending' and o.attempts = 0 and o.created_at > now() - interval '30 minutes';
  if not found then
    insert into app.notify_outbox (inquiry_id, ref_code, summary, received_at, channel, recipient, kind)
    values (q.id, q.ref_code, '고객 의견', now(), p_channel, p_recipient, 'client_feedback');
  end if;
end $$;
revoke execute on function app.feedback_notify_one(public.public_inquiries, text, text) from public, anon, authenticated;

-- 고객 의견 → 관리자 알림. 같은 상담에 30분 안에 아직 가져가지 않은 의견 알림이 있으면 건수만 올린다.
-- 알림이 실패해도 고객 기록은 지킨다(예외는 삼킨다). 카카오는 서식이 없어 넣지 않는다(이메일·문자만).
create or replace function app.feedback_notify(p_inquiry uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s app.notify_settings;
  q public.public_inquiries;
  r text;
begin
  select * into s from app.notify_settings where id = 1;
  if s.id is null or not (s.email_enabled or s.sms_enabled) then return; end if;
  select * into q from public.public_inquiries i where i.id = p_inquiry;
  if q.id is null then return; end if;
  begin
    -- 받는 사람마다: 아직 가져가지 않은(pending·시도 0) 30분 안 줄이 있으면 건수만, 없으면 새 줄
    if s.email_enabled then
      foreach r in array s.email_to loop
        perform app.feedback_notify_one(q, 'email', r);
      end loop;
    end if;
    if s.sms_enabled then
      foreach r in array s.phone_to loop
        perform app.feedback_notify_one(q, 'sms', r);
      end loop;
    end if;
  exception when others then
    null;
  end;
end $$;
revoke execute on function app.feedback_notify(uuid) from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 3) 도우미
-- ─────────────────────────────────────────────
create or replace function app.feedback_limit(p_name text) returns int
language sql immutable set search_path = '' as $$
  select case p_name
    when 'per_inquiry_10min' then 20   -- 한 상담에서 10분에 쓰기 20번
    when 'per_inquiry_day' then 200    -- 한 상담에서 하루 200번
    when 'per_client_10min' then 30    -- 한 접속자가(상담 상관없이) 10분에 30번
  end
$$;
revoke execute on function app.feedback_limit(text) from public, anon, authenticated;

-- 쓰기 횟수 확인. 같은 상담 쓰기는 한 줄로 세운다(동시 요청으로 한도를 넘지 못하게)
create or replace function app.feedback_write_ok(p_inquiry uuid, p_client text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform pg_advisory_xact_lock(hashtext('feedback_write_client:' || p_client));
  perform pg_advisory_xact_lock(hashtext('feedback_write_inquiry:' || p_inquiry));
  select count(*) into n from app.request_feedback_log l where l.actor = 'client' and l.inquiry_id = p_inquiry and l.at > now() - interval '10 minutes';
  if n >= app.feedback_limit('per_inquiry_10min') then return false; end if;
  select count(*) into n from app.request_feedback_log l where l.actor = 'client' and l.inquiry_id = p_inquiry and l.at > now() - interval '1 day';
  if n >= app.feedback_limit('per_inquiry_day') then return false; end if;
  select count(*) into n from app.request_feedback_log l where l.actor = 'client' and l.client_hash = p_client and l.at > now() - interval '10 minutes';
  if n >= app.feedback_limit('per_client_10min') then return false; end if;
  return true;
end $$;
revoke execute on function app.feedback_write_ok(uuid, text) from public, anon, authenticated;

-- 글자 sha256(서명에 본문 대신 넣는다. 구분 기호·줄바꿈이 있어도 서명이 흔들리지 않게). null 은 빈칸
create or replace function app.feedback_text_hash(p text) returns text
language sql immutable set search_path = '' as $$
  select case when p is null then '' else encode(sha256(convert_to(p, 'UTF8')), 'hex') end
$$;
revoke execute on function app.feedback_text_hash(text) from public, anon, authenticated;

-- 승인·수정 요청을 받을 수 있는 자료인가
create or replace function app.feedback_reviewable(i app.request_project_items) returns boolean
language sql immutable set search_path = '' as $$
  select i.kind in ('deliverable', 'image') and i.client_visible and i.hidden_at is null
$$;
revoke execute on function app.feedback_reviewable(app.request_project_items) from public, anon, authenticated;

-- 자료의 지금 상태: none(확인 전) / approved(지금 판 승인) / stale(이전 판 승인) / revise(수정 요청)
create or replace function app.item_review_state(i app.request_project_items) returns text
language sql stable set search_path = '' as $$
  select coalesce((
    select case when r.action = 'revise' then 'revise' when r.item_revision = i.revision then 'approved' else 'stale' end
      from app.request_item_reviews r where r.item_id = i.id and r.cancelled_at is null
     order by r.created_at desc, r.id desc limit 1), 'none')
$$;
revoke execute on function app.item_review_state(app.request_project_items) from public, anon, authenticated;

-- 고객에게 보이는 의견 묶음(한 상담). 관리자 이름·확인한 사람·접속 구분 값은 내지 않는다
create or replace function app.client_feedback_json(p_inquiry uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', i.id, 'revision', i.revision, 'reviewable', app.feedback_reviewable(i),
                'state', case when app.feedback_reviewable(i) then app.item_review_state(i) end,
                'reviews', (select coalesce(jsonb_agg(jsonb_build_object(
                              'id', r.id, 'action', r.action, 'note', r.note, 'item_revision', r.item_revision, 'created_at', r.created_at,
                              'cancelled', r.cancelled_at is not null, 'acked', r.acked_at is not null,
                              'can_cancel', r.cancelled_at is null and r.acked_at is null) order by r.created_at desc, r.id), '[]'::jsonb)
                              from app.request_item_reviews r where r.item_id = i.id)) order by i.created_at, i.id), '[]'::jsonb)
                from app.request_project_items i where i.project_id = p.id and i.hidden_at is null and i.client_visible),
    'comments', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', c.id, 'item_id', c.item_id, 'author', c.author_kind, 'created_at', c.created_at,
                   'deleted', c.deleted_at is not null, 'body', case when c.deleted_at is null then c.body end, 'acked', c.acked_at is not null,
                   'can_delete', c.author_kind = 'client' and c.deleted_at is null and c.acked_at is null and c.created_at > now() - interval '10 minutes')
                   order by c.created_at, c.id), '[]'::jsonb)
                   from app.request_feedback_comments c
                  where c.project_id = p.id
                    and (c.item_id is null or exists (select 1 from app.request_project_items i where i.id = c.item_id and i.hidden_at is null and i.client_visible))))
    order by p.sort_order, p.created_at, p.id), '[]'::jsonb)
  from app.request_projects p where p.inquiry_id = p_inquiry
$$;
revoke execute on function app.client_feedback_json(uuid) from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 4) 고객 RPC(진행 조회 화면, 익명 실행·서버 서명)
--    서명 메시지: public_feedback_<종류>|signedAt|nonce|clientHash|ref|last4 [|추가 값]
--    돌려줌: { ok: true, ... } 또는 { ok: false, error: INVALID | RATE_LIMITED | NOT_FOUND | STALE | LOCKED | ACKED | EXPIRED }
-- ─────────────────────────────────────────────
create or replace function public.public_progress_feedback(
  p_ref_code text, p_phone_last4 text, p_client_hash text, p_signed_at bigint, p_nonce uuid, p_signature text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g record;
begin
  perform app.public_case_client_verify('public_feedback_read|' || p_signed_at || '|' || p_nonce || '|' || p_client_hash || '|' || p_ref_code || '|' || p_phone_last4,
                                        p_client_hash, p_signed_at, p_nonce, p_signature);
  select * into g from app.public_case_client_inquiry(p_ref_code, p_phone_last4, p_client_hash);
  if g.error is not null then
    return jsonb_build_object('ok', false, 'error', g.error);
  end if;
  return jsonb_build_object('ok', true, 'projects', app.client_feedback_json(g.inquiry_id));
end $$;
revoke execute on function public.public_progress_feedback(text, text, text, bigint, uuid, text) from public;
grant execute on function public.public_progress_feedback(text, text, text, bigint, uuid, text) to anon, authenticated;

-- 승인(approve)·수정 요청(revise). 같은 자료의 확인 전 기록은 새 기록으로 대신한다(취소 표시)
create or replace function public.public_progress_review(
  p_ref_code text, p_phone_last4 text, p_client_hash text, p_signed_at bigint, p_nonce uuid, p_signature text,
  p_item_id uuid, p_item_revision integer, p_action text, p_note text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  g   record;
  i   app.request_project_items;
  p   app.request_projects;
  nt  text := nullif(btrim(coalesce(p_note, '')), '');
  rid uuid;
begin
  perform app.public_case_client_verify('public_feedback_review|' || p_signed_at || '|' || p_nonce || '|' || p_client_hash || '|' || p_ref_code || '|' || p_phone_last4
                                        || '|' || p_item_id || '|' || p_item_revision || '|' || coalesce(p_action, '') || '|' || app.feedback_text_hash(p_note),
                                        p_client_hash, p_signed_at, p_nonce, p_signature);
  select * into g from app.public_case_client_inquiry(p_ref_code, p_phone_last4, p_client_hash);
  if g.error is not null then
    return jsonb_build_object('ok', false, 'error', g.error);
  end if;
  if p_action is null or p_action not in ('approve', 'revise') or (p_action = 'revise' and nt is null) or char_length(coalesce(nt, '')) > 1000 then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  select i2.* into i from app.request_project_items i2 join app.request_projects p2 on p2.id = i2.project_id
   where i2.id = p_item_id and p2.inquiry_id = g.inquiry_id
   for update of i2;
  if i.id is null or not app.feedback_reviewable(i) then
    return jsonb_build_object('ok', false, 'error', 'NOT_FOUND');  -- 남의 자료·숨긴 자료도 같은 응답
  end if;
  select * into p from app.request_projects x where x.id = i.project_id;
  if p.stage = 'stopped' then
    return jsonb_build_object('ok', false, 'error', 'LOCKED');
  end if;
  if p_item_revision is distinct from i.revision then
    return jsonb_build_object('ok', false, 'error', 'STALE');
  end if;
  if not app.feedback_write_ok(g.inquiry_id, p_client_hash) then
    return jsonb_build_object('ok', false, 'error', 'RATE_LIMITED');
  end if;
  update app.request_item_reviews r set cancelled_at = now() where r.item_id = i.id and r.cancelled_at is null and r.acked_at is null;
  insert into app.request_item_reviews (project_id, item_id, item_revision, action, note, client_hash)
  values (i.project_id, i.id, i.revision, p_action, nt, p_client_hash) returning id into rid;
  insert into app.request_feedback_log (inquiry_id, project_id, action, target_id, actor, client_hash) values (g.inquiry_id, i.project_id, 'review', rid, 'client', p_client_hash);
  perform app.feedback_notify(g.inquiry_id);
  return jsonb_build_object('ok', true, 'id', rid, 'state', app.item_review_state(i));
end $$;
revoke execute on function public.public_progress_review(text, text, text, bigint, uuid, text, uuid, integer, text, text) from public;
grant execute on function public.public_progress_review(text, text, text, bigint, uuid, text, uuid, integer, text, text) to anon, authenticated;

-- 내 승인·수정 요청 취소(관리자 확인 전, 같은 상담)
create or replace function public.public_progress_review_cancel(
  p_ref_code text, p_phone_last4 text, p_client_hash text, p_signed_at bigint, p_nonce uuid, p_signature text, p_review_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  g record;
  r app.request_item_reviews;
begin
  perform app.public_case_client_verify('public_feedback_review_cancel|' || p_signed_at || '|' || p_nonce || '|' || p_client_hash || '|' || p_ref_code || '|' || p_phone_last4
                                        || '|' || p_review_id, p_client_hash, p_signed_at, p_nonce, p_signature);
  select * into g from app.public_case_client_inquiry(p_ref_code, p_phone_last4, p_client_hash);
  if g.error is not null then
    return jsonb_build_object('ok', false, 'error', g.error);
  end if;
  select r2.* into r from app.request_item_reviews r2 join app.request_projects p on p.id = r2.project_id
   where r2.id = p_review_id and p.inquiry_id = g.inquiry_id and r2.cancelled_at is null
   for update of r2;
  if r.id is null then
    return jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  end if;
  if r.acked_at is not null then
    return jsonb_build_object('ok', false, 'error', 'ACKED');
  end if;
  if not app.feedback_write_ok(g.inquiry_id, p_client_hash) then
    return jsonb_build_object('ok', false, 'error', 'RATE_LIMITED');
  end if;
  update app.request_item_reviews x set cancelled_at = now() where x.id = r.id;
  insert into app.request_feedback_log (inquiry_id, project_id, action, target_id, actor, client_hash) values (g.inquiry_id, r.project_id, 'review_cancel', r.id, 'client', p_client_hash);
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.public_progress_review_cancel(text, text, text, bigint, uuid, text, uuid) from public;
grant execute on function public.public_progress_review_cancel(text, text, text, bigint, uuid, text, uuid) to anon, authenticated;

-- 댓글(p_item_id null 이면 프로젝트 전체). 자료는 고객에게 보이는 것만
create or replace function public.public_progress_comment(
  p_ref_code text, p_phone_last4 text, p_client_hash text, p_signed_at bigint, p_nonce uuid, p_signature text,
  p_project_id uuid, p_item_id uuid, p_body text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  g   record;
  p   app.request_projects;
  b   text := nullif(btrim(coalesce(p_body, '')), '');
  cid uuid;
begin
  perform app.public_case_client_verify('public_feedback_comment|' || p_signed_at || '|' || p_nonce || '|' || p_client_hash || '|' || p_ref_code || '|' || p_phone_last4
                                        || '|' || p_project_id || '|' || coalesce(p_item_id::text, '-') || '|' || app.feedback_text_hash(p_body),
                                        p_client_hash, p_signed_at, p_nonce, p_signature);
  select * into g from app.public_case_client_inquiry(p_ref_code, p_phone_last4, p_client_hash);
  if g.error is not null then
    return jsonb_build_object('ok', false, 'error', g.error);
  end if;
  if b is null or char_length(b) > 1000 then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  select * into p from app.request_projects x where x.id = p_project_id and x.inquiry_id = g.inquiry_id;
  if p.id is null
     or (p_item_id is not null and not exists (select 1 from app.request_project_items i where i.id = p_item_id and i.project_id = p.id and i.hidden_at is null and i.client_visible)) then
    return jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  end if;
  if p.stage = 'stopped' then
    return jsonb_build_object('ok', false, 'error', 'LOCKED');
  end if;
  if not app.feedback_write_ok(g.inquiry_id, p_client_hash) then
    return jsonb_build_object('ok', false, 'error', 'RATE_LIMITED');
  end if;
  insert into app.request_feedback_comments (project_id, item_id, author_kind, client_hash, body) values (p.id, p_item_id, 'client', p_client_hash, b) returning id into cid;
  insert into app.request_feedback_log (inquiry_id, project_id, action, target_id, actor, client_hash) values (g.inquiry_id, p.id, 'comment', cid, 'client', p_client_hash);
  perform app.feedback_notify(g.inquiry_id);
  return jsonb_build_object('ok', true, 'id', cid);
end $$;
revoke execute on function public.public_progress_comment(text, text, text, bigint, uuid, text, uuid, uuid, text) from public;
grant execute on function public.public_progress_comment(text, text, text, bigint, uuid, text, uuid, uuid, text) to anon, authenticated;

-- 내 댓글 지우기(10분 안, 관리자 확인 전)
create or replace function public.public_progress_comment_delete(
  p_ref_code text, p_phone_last4 text, p_client_hash text, p_signed_at bigint, p_nonce uuid, p_signature text, p_comment_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  g record;
  c app.request_feedback_comments;
begin
  perform app.public_case_client_verify('public_feedback_comment_delete|' || p_signed_at || '|' || p_nonce || '|' || p_client_hash || '|' || p_ref_code || '|' || p_phone_last4
                                        || '|' || p_comment_id, p_client_hash, p_signed_at, p_nonce, p_signature);
  select * into g from app.public_case_client_inquiry(p_ref_code, p_phone_last4, p_client_hash);
  if g.error is not null then
    return jsonb_build_object('ok', false, 'error', g.error);
  end if;
  select c2.* into c from app.request_feedback_comments c2 join app.request_projects p on p.id = c2.project_id
   where c2.id = p_comment_id and p.inquiry_id = g.inquiry_id and c2.author_kind = 'client' and c2.deleted_at is null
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
  if not app.feedback_write_ok(g.inquiry_id, p_client_hash) then
    return jsonb_build_object('ok', false, 'error', 'RATE_LIMITED');
  end if;
  update app.request_feedback_comments x set deleted_at = now(), deleted_by_kind = 'client' where x.id = c.id;
  insert into app.request_feedback_log (inquiry_id, project_id, action, target_id, actor, client_hash) values (g.inquiry_id, c.project_id, 'comment_delete', c.id, 'client', p_client_hash);
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.public_progress_comment_delete(text, text, text, bigint, uuid, text, uuid) from public;
grant execute on function public.public_progress_comment_delete(text, text, text, bigint, uuid, text, uuid) to anon, authenticated;

-- ─────────────────────────────────────────────
-- 5) 관리자 RPC
-- ─────────────────────────────────────────────
-- 확인 전 고객 의견(모든 프로젝트). 대시보드 숫자에도 쓴다
create or replace function public.admin_list_feedback_inbox(p_limit integer default 50) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me  uuid := app.assert_admin();
  lim int := least(200, greatest(1, coalesce(p_limit, 50)));
  res jsonb;
begin
  with open_items as (
    select 'review' as kind, r.id, r.project_id, r.item_id, r.action, r.note as body, r.created_at
      from app.request_item_reviews r where r.acked_at is null and r.cancelled_at is null
    union all
    select 'comment', c.id, c.project_id, c.item_id, null, c.body, c.created_at
      from app.request_feedback_comments c where c.author_kind = 'client' and c.acked_at is null and c.deleted_at is null
  )
  select jsonb_build_object(
    'total', (select count(*) from open_items),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
               'kind', o.kind, 'id', o.id, 'project_id', o.project_id, 'project_title', p.title, 'ref_code', q.ref_code,
               'item_id', o.item_id, 'item_title', i.title, 'action', o.action, 'body', o.body, 'created_at', o.created_at) order by o.created_at, o.id)
             from (select * from open_items order by created_at, id limit lim) o
             join app.request_projects p on p.id = o.project_id
             join public.public_inquiries q on q.id = p.inquiry_id
             left join app.request_project_items i on i.id = o.item_id), '[]'::jsonb))
    into res;
  perform app.admin_log(me, 'admin_list_feedback_inbox', jsonb_build_object('limit', lim), jsonb_array_length(res -> 'items'));
  return res;
end $$;
revoke execute on function public.admin_list_feedback_inbox(integer) from public, anon;
grant execute on function public.admin_list_feedback_inbox(integer) to authenticated;

-- 한 프로젝트의 의견 전체. all_approved: 고객에게 보이는 승인 대상 자료가 모두 지금 판으로 승인됨(단계는 바꾸지 않는다)
create or replace function public.admin_get_project_feedback(p_project_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me  uuid := app.assert_admin();
  res jsonb;
begin
  if not exists (select 1 from app.request_projects p where p.id = p_project_id) then
    raise exception 'NOT_FOUND: 프로젝트를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  select jsonb_build_object(
    'project_id', p_project_id,
    'all_approved', exists (select 1 from app.request_project_items i where i.project_id = p_project_id and app.feedback_reviewable(i))
                    and not exists (select 1 from app.request_project_items i where i.project_id = p_project_id and app.feedback_reviewable(i)
                                      and app.item_review_state(i) <> 'approved'),
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', i.id, 'title', i.title, 'kind', i.kind, 'revision', i.revision, 'client_visible', i.client_visible,
                'state', case when app.feedback_reviewable(i) then app.item_review_state(i) end,
                'reviews', (select coalesce(jsonb_agg(jsonb_build_object(
                              'id', r.id, 'action', r.action, 'note', r.note, 'item_revision', r.item_revision, 'created_at', r.created_at,
                              'cancelled_at', r.cancelled_at, 'acked_at', r.acked_at) order by r.created_at desc, r.id), '[]'::jsonb)
                              from app.request_item_reviews r where r.item_id = i.id)) order by i.created_at, i.id), '[]'::jsonb)
                from app.request_project_items i where i.project_id = p_project_id and i.hidden_at is null),
    'comments', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', c.id, 'item_id', c.item_id, 'author', c.author_kind, 'created_at', c.created_at,
                   -- 고객이 지운 글은 관리자에게도 본문을 내지 않는다. 관리자가 숨긴 글은 관리자에게 보인다
                   'body', case when c.deleted_by_kind = 'client' then null else c.body end,
                   'deleted_at', c.deleted_at, 'deleted_by', c.deleted_by_kind, 'acked_at', c.acked_at) order by c.created_at, c.id), '[]'::jsonb)
                   from app.request_feedback_comments c where c.project_id = p_project_id))
    into res;
  perform app.admin_log(me, 'admin_get_project_feedback', jsonb_build_object('project_id', p_project_id), 1);
  return res;
end $$;
revoke execute on function public.admin_get_project_feedback(uuid) from public, anon;
grant execute on function public.admin_get_project_feedback(uuid) to authenticated;

-- 확인 표시. 이 뒤로는 고객이 취소·삭제할 수 없다. 돌려줌: 표시한 개수
create or replace function public.admin_ack_feedback(p_review_ids uuid[], p_comment_ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  n1 int;
  n2 int;
begin
  if coalesce(cardinality(p_review_ids), 0) + coalesce(cardinality(p_comment_ids), 0) > 200 then
    raise exception 'VALIDATION: 한 번에 200개까지 확인할 수 있습니다' using errcode = '22023';
  end if;
  with u as (
    update app.request_item_reviews r set acked_at = now(), acked_by = me
     where r.id = any (coalesce(p_review_ids, '{}')) and r.acked_at is null and r.cancelled_at is null
    returning r.id, r.project_id)
  insert into app.request_feedback_log (inquiry_id, project_id, action, target_id, actor, actor_id)
  select p.inquiry_id, u.project_id, 'ack', u.id, 'admin', me from u join app.request_projects p on p.id = u.project_id;
  get diagnostics n1 = row_count;
  with u as (
    update app.request_feedback_comments c set acked_at = now(), acked_by = me
     where c.id = any (coalesce(p_comment_ids, '{}')) and c.author_kind = 'client' and c.acked_at is null and c.deleted_at is null
    returning c.id, c.project_id)
  insert into app.request_feedback_log (inquiry_id, project_id, action, target_id, actor, actor_id)
  select p.inquiry_id, u.project_id, 'ack', u.id, 'admin', me from u join app.request_projects p on p.id = u.project_id;
  get diagnostics n2 = row_count;
  perform app.admin_log(me, 'admin_ack_feedback', jsonb_build_object('reviews', n1, 'comments', n2), n1 + n2);
  return n1 + n2;
end $$;
revoke execute on function public.admin_ack_feedback(uuid[], uuid[]) from public, anon;
grant execute on function public.admin_ack_feedback(uuid[], uuid[]) to authenticated;

-- 관리자 답글(고객에게 바로 보인다. 고객 알림은 C3 에서 관리자가 따로 보낸다)
create or replace function public.admin_reply_feedback(p_project_id uuid, p_item_id uuid, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me  uuid := app.assert_admin();
  p   app.request_projects;
  b   text := nullif(btrim(coalesce(p_body, '')), '');
  cid uuid;
begin
  if b is null or char_length(b) > 1000 then
    raise exception 'VALIDATION: body: 답글은 1~1000자입니다' using errcode = '22023';
  end if;
  select * into p from app.request_projects x where x.id = p_project_id;
  if p.id is null or (p_item_id is not null and not exists (select 1 from app.request_project_items i where i.id = p_item_id and i.project_id = p.id)) then
    raise exception 'NOT_FOUND: 프로젝트나 자료를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  insert into app.request_feedback_comments (project_id, item_id, author_kind, author_id, body, acked_at, acked_by)
  values (p.id, p_item_id, 'admin', me, b, now(), me) returning id into cid;
  insert into app.request_feedback_log (inquiry_id, project_id, action, target_id, actor, actor_id) values (p.inquiry_id, p.id, 'reply', cid, 'admin', me);
  perform app.admin_log(me, 'admin_reply_feedback', jsonb_build_object('project_id', p.id, 'comment_id', cid), 1);
  return cid;
end $$;
revoke execute on function public.admin_reply_feedback(uuid, uuid, text) from public, anon;
grant execute on function public.admin_reply_feedback(uuid, uuid, text) to authenticated;

-- 부적절한 댓글 숨기기(고객 화면에서 「삭제된 댓글」)
create or replace function public.admin_hide_feedback_comment(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  c  app.request_feedback_comments;
begin
  select * into c from app.request_feedback_comments x where x.id = p_id and x.deleted_at is null for update;
  if c.id is null then
    raise exception 'NOT_FOUND: 숨길 댓글을 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  update app.request_feedback_comments x set deleted_at = now(), deleted_by_kind = 'admin' where x.id = c.id;
  insert into app.request_feedback_log (inquiry_id, project_id, action, target_id, actor, actor_id)
  select p.inquiry_id, c.project_id, 'hide', c.id, 'admin', me from app.request_projects p where p.id = c.project_id;
  perform app.admin_log(me, 'admin_hide_feedback_comment', jsonb_build_object('comment_id', c.id), 1);
end $$;
revoke execute on function public.admin_hide_feedback_comment(uuid) from public, anon;
grant execute on function public.admin_hide_feedback_comment(uuid) to authenticated;
