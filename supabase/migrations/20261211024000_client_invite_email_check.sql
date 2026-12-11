-- JOIN-J1-PRECHECK-01: 가입 요청 전에 초대 토큰과 이메일이 맞는지 확인한다(Codex-master msg_c78475e2d924, QA-JOIN-SUBMIT-02 J1)
-- 실제 SDK 에서는 초대 밖 이메일 거절이 「Database error saving new user」(500)로만 와서 앱이 결과 불명으로밖에 볼 수 없었다.
-- 가입 전에 이 토큰의 초대와 같은 이메일인지 먼저 보고, 틀리면 폼에서 바로 알린다. 권한은 주지 않는다(안내용).
-- 최종 강제 검증은 그대로: 가입 트리거(enforce_signup_allowlist), 수락 때 이메일 대조(accept_client_invite).
--
-- 규칙은 accept_client_invite 와 같다
--   - 토큰 해시 64자리 16진수, 초대 행을 잠그고(for update) 열림이 아니면 INVALID, 만료면 expired 로 바꾸고 INVALID
--   - 이메일은 lower(btrim()) 로 비교(초대 이메일은 저장 때 이미 정규화)
--   - 틀리면 같은 attempts 칸을 +1, 5번째에 초대를 닫는다(revoked). 수락 때 틀린 횟수와 합쳐 초대 하나당 5번.
--     행 잠금 안에서 세므로 동시 요청도 하나씩 차례로 센다
-- 돌려줌: { ok: true } | { ok: false, error: INVALID | EMAIL | CLOSED }. 초대 이메일은 돌려주지 않는다.
-- 기록: invite_wrong_email(초대 id·의뢰 id 만, 토큰·입력 이메일은 남기지 않음)

create function public.public_check_invite_email(p_token_hash text, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v app.client_invites;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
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
  if lower(btrim(coalesce(p_email, ''))) = v.email then
    return jsonb_build_object('ok', true);
  end if;
  update app.client_invites x set attempts = x.attempts + 1, status = case when x.attempts + 1 >= 5 then 'revoked' else x.status end where x.id = v.id;
  insert into app.client_account_log (inquiry_id, user_id, invite_id, action, actor, actor_id) values (v.inquiry_id, null, v.id, 'invite_wrong_email', 'client', null);
  return jsonb_build_object('ok', false, 'error', case when v.attempts + 1 >= 5 then 'CLOSED' else 'EMAIL' end);
end $$;
revoke execute on function public.public_check_invite_email(text, text) from public;
grant execute on function public.public_check_invite_email(text, text) to anon, authenticated;
