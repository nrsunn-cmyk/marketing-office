-- FLOW-D-D2-BACKEND-IMPL-01: 고객 가입 필수 동의 2종(이용약관·개인정보 수집·이용)의 판과 동의 기록
--
--   1) 문구(본문·판 이름)는 주인님이 확정한 뒤 별도 migration 으로 넣는다. 이 파일은 표만 만들고 문구를 넣지 않는다.
--      문구가 하나라도 없으면 동의를 받을 수 없고 초대 수락도 CONSENT 로 거절된다(닫힘이 기본).
--   2) 동의는 계정을 만들기 전에 초대 링크로 남긴다(개인정보를 받기 전 동의). 초대 하나·문구 판 하나에 한 줄, 고치거나 지울 수 없다.
--      누가 받았는지는 수락 기록(app.client_account_log 의 invite_accept)의 invite_id 로 잇는다. 이름·이메일은 남기지 않는다.
--   3) 수락 함수(accept_client_invite)는 확인 한 단계만 더하고 나머지는 20261211002000 그대로다.

create table app.client_consent_versions (
  kind         text not null check (kind in ('terms', 'privacy')),
  version      text not null check (version ~ '^[a-z0-9][a-z0-9._-]{0,39}$'),
  title        text not null check (char_length(btrim(title)) between 1 and 100),
  body         text not null check (char_length(btrim(body)) between 1 and 20000),
  effective_at timestamptz not null,
  created_at   timestamptz not null default now(),
  primary key (kind, version),
  unique (kind, effective_at)
);

create table app.client_consents (
  id         uuid primary key default gen_random_uuid(),
  invite_id  uuid not null,
  inquiry_id uuid not null,
  kind       text not null,
  version    text not null,
  agreed_at  timestamptz not null default now(),
  unique (invite_id, kind, version),
  foreign key (kind, version) references app.client_consent_versions (kind, version)
);

alter table app.client_consent_versions enable row level security;
alter table app.client_consents enable row level security;
revoke all on app.client_consent_versions, app.client_consents from public, anon, authenticated;

create function app.client_consent_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'IMMUTABLE_ROW: 고객 동의 문구와 동의 기록은 고치거나 지울 수 없습니다' using errcode = '42501';
end $$;
revoke execute on function app.client_consent_immutable() from public, anon, authenticated;
create trigger client_consent_versions_immutable before update or delete or truncate on app.client_consent_versions
  for each statement execute function app.client_consent_immutable();
create trigger client_consents_immutable before update or delete or truncate on app.client_consents
  for each statement execute function app.client_consent_immutable();

-- 지금 유효한 판(효력 시작이 지난 것 중 가장 최근)
create function app.client_consent_current(p_kind text) returns app.client_consent_versions
language sql stable security definer set search_path = '' as $$
  select v.* from app.client_consent_versions v where v.kind = p_kind and v.effective_at <= now() order by v.effective_at desc limit 1
$$;
revoke execute on function app.client_consent_current(text) from public, anon, authenticated;

create function app.client_consent_done(p_invite_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select count(*) = 2
    from (values ('terms'), ('privacy')) k(kind)
    cross join lateral app.client_consent_current(k.kind) cur
    join app.client_consents c on c.invite_id = p_invite_id and c.kind = cur.kind and c.version = cur.version
$$;
revoke execute on function app.client_consent_done(uuid) from public, anon, authenticated;

-- 가입 화면에 보일 문구. 돌려줌: { ok: true, terms: {version,title,body}, privacy: {…} } 또는 { ok: false }(문구 준비 전)
create function public.public_client_consent_texts() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when t.version is null or p.version is null then jsonb_build_object('ok', false)
              else jsonb_build_object('ok', true,
                     'terms', jsonb_build_object('version', t.version, 'title', t.title, 'body', t.body),
                     'privacy', jsonb_build_object('version', p.version, 'title', p.title, 'body', p.body)) end
    from app.client_consent_current('terms') t, app.client_consent_current('privacy') p
$$;

-- 초대 링크로 동의 남기기(로그인 전). 화면에 보여 준 판이 지금 판과 다르면 VERSION(문구를 다시 보여 준다)
-- 돌려줌: { ok: true } 또는 { ok: false, error: INVALID | VERSION }
create function public.public_record_client_consent(p_token_hash text, p_terms_version text, p_privacy_version text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v app.client_invites;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  select x.* into v from app.client_invites x where x.token_hash = p_token_hash and x.status = 'open' and x.expires_at > now();
  if v.id is null then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  if (app.client_consent_current('terms')).version is distinct from p_terms_version
     or (app.client_consent_current('privacy')).version is distinct from p_privacy_version
     or p_terms_version is null or p_privacy_version is null then
    return jsonb_build_object('ok', false, 'error', 'VERSION');
  end if;
  insert into app.client_consents (invite_id, inquiry_id, kind, version)
  values (v.id, v.inquiry_id, 'terms', p_terms_version), (v.id, v.inquiry_id, 'privacy', p_privacy_version)
  on conflict (invite_id, kind, version) do nothing;
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function public.public_client_consent_texts(), public.public_record_client_consent(text, text, text) from public;
grant execute on function public.public_client_consent_texts(), public.public_record_client_consent(text, text, text) to anon, authenticated;

-- 돌려줌: { ok: true, inquiry_id, ref_code } 또는 { ok: false, error: INVALID | STAFF_ACCOUNT | LIMIT | CONSENT }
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
  -- FLOW-D D2: 지금 유효한 동의 문구 두 가지에 이 초대로 동의한 기록이 있어야 한다(문구가 없으면 아무도 못 지나간다)
  if not app.client_consent_done(v.id) then
    return jsonb_build_object('ok', false, 'error', 'CONSENT');
  end if;
  select * into q from public.public_inquiries i where i.id = v.inquiry_id;
  insert into app.client_accounts (user_id, display_name) values (uid, q.contact_name) on conflict (user_id) do nothing;
  insert into app.client_account_inquiries (user_id, inquiry_id, linked_by) values (uid, v.inquiry_id, v.created_by)
  on conflict (user_id, inquiry_id) do update set linked_at = now(), linked_by = excluded.linked_by, unlinked_at = null, unlinked_by = null;
  update app.client_invites x set status = 'accepted', accepted_user_id = uid, accepted_at = now() where x.id = v.id;
  insert into app.client_account_log (inquiry_id, user_id, invite_id, action, actor, actor_id) values (v.inquiry_id, uid, v.id, 'invite_accept', 'client', uid);
  return jsonb_build_object('ok', true, 'inquiry_id', q.id, 'ref_code', q.ref_code);
end $$;
