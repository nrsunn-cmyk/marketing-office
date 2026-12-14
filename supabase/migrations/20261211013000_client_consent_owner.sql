-- FLOW-D-D2 O1(QA-FLOWD-D2-INTEGRATION-01): 동의를 로그인한 본인 계정에 묶는다
--
--   문제: 20261211012000 의 동의 기록은 초대 링크에만 묶여, 링크를 가진 다른 사람이 동의하면 초대받은 본인은 동의하지 않고도 연결됐다.
--   고침: 가입 전 링크 동의(app.client_consents)는 그대로 남기되, 초대 수락은 「이 초대 + 로그인한 계정 + 지금 문구 판」의 본인 동의가 있을 때만 된다.
--         본인 동의는 이메일 확인을 마친, 초대와 같은 이메일의 계정만 남길 수 있다. 거절되면 아무것도 쓰지 않는다.

create table app.client_account_consents (
  user_id    uuid not null,
  invite_id  uuid not null,
  inquiry_id uuid not null,
  kind       text not null,
  version    text not null,
  agreed_at  timestamptz not null default now(),
  primary key (user_id, invite_id, kind, version),
  foreign key (kind, version) references app.client_consent_versions (kind, version)
);
alter table app.client_account_consents enable row level security;
revoke all on app.client_account_consents from public, anon, authenticated;
create trigger client_account_consents_immutable before update or delete or truncate on app.client_account_consents
  for each statement execute function app.client_consent_immutable();

drop function app.client_consent_done(uuid);
create function app.client_consent_done(p_invite_id uuid, p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select count(*) = 2
    from (values ('terms'), ('privacy')) k(kind)
    cross join lateral app.client_consent_current(k.kind) cur
    join app.client_account_consents c on c.invite_id = p_invite_id and c.user_id = p_user_id and c.kind = cur.kind and c.version = cur.version
$$;
revoke execute on function app.client_consent_done(uuid, uuid) from public, anon, authenticated;

-- 로그인한 본인이 동의 남기기. 돌려줌: { ok: true } 또는 { ok: false, error: INVALID | STAFF_ACCOUNT | VERSION }
create function public.record_my_client_consent(p_token_hash text, p_terms_version text, p_privacy_version text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  v   app.client_invites;
begin
  if uid is null or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  -- 초대와 같은 이메일이고 이메일 확인을 마친 계정만. 이유는 나누지 않는다
  select x.* into v
    from app.client_invites x
    join auth.users a on a.id = uid and a.email_confirmed_at is not null and lower(btrim(a.email)) = x.email
   where x.token_hash = p_token_hash and x.status = 'open' and x.expires_at > now();
  if v.id is null then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  if exists (select 1 from public.workspaces w where w.owner_user_id = uid) or exists (select 1 from app.admins a where a.user_id = uid) then
    return jsonb_build_object('ok', false, 'error', 'STAFF_ACCOUNT');
  end if;
  if p_terms_version is null or p_privacy_version is null
     or (app.client_consent_current('terms')).version is distinct from p_terms_version
     or (app.client_consent_current('privacy')).version is distinct from p_privacy_version then
    return jsonb_build_object('ok', false, 'error', 'VERSION');
  end if;
  insert into app.client_account_consents (user_id, invite_id, inquiry_id, kind, version)
  values (uid, v.id, v.inquiry_id, 'terms', p_terms_version), (uid, v.id, v.inquiry_id, 'privacy', p_privacy_version)
  on conflict (user_id, invite_id, kind, version) do nothing;
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.record_my_client_consent(text, text, text) from public, anon;
grant execute on function public.record_my_client_consent(text, text, text) to authenticated;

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
  -- FLOW-D D2: 지금 유효한 동의 문구 두 가지에 이 초대에 대해 로그인한 본인이 동의한 기록이 있어야 한다(문구가 없으면 아무도 못 지나간다)
  if not app.client_consent_done(v.id, uid) then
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
