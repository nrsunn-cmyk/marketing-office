/**
 * ADM-B2-PURGE-01 마지막 단계: 영구 삭제를 마친 계정의 로그인 계정을 익명 처리한다(주인님 결정 2026-12-01 ②).
 * 관리자 키(SUPABASE_SECRET_KEY)가 필요한 Auth 관리 API 라 앱이 아닌 이 스크립트에서만 한다(규칙 C05).
 *
 *   미리 보기(기본, 아무것도 바꾸지 않음):
 *     node --env-file=.env.production.local scripts/anonymize-account.mts <user_id>
 *   실행:
 *     node --env-file=.env.production.local scripts/anonymize-account.mts <user_id> --apply
 *
 * 하는 일(실행 때)
 *   1) 관리자 화면에서 영구 삭제를 마친 계정인지 확인(public.ops_account_purge_status). 아니면 멈춘다. 관리자 계정도 멈춘다.
 *   2) 이메일을 deleted-<user_id>@anonymized.invalid 로 바꾸고(확인 메일 없이), 이름 등 사용자 정보를 비우고, 영구 정지(약 100년).
 *   3) 가입 허용 목록(public.signup_allowlist)에서 원래 이메일을 뺀다.
 * 화면·기록에는 원래 이메일을 찍지 않는다(가려서 보인다). 감사 기록은 그대로 남는다.
 */
import { createClient } from "@supabase/supabase-js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const args = process.argv.slice(2);
const userId = args.find((a) => !a.startsWith("--"))?.trim() ?? "";
const apply = args.includes("--apply");

const anonymizedEmail = (id: string) => `deleted-${id.toLowerCase()}@anonymized.invalid`;
const maskEmail = (e: string) => e.replace(/^(.).*?(@.*)$/, "$1***$2");

if (!UUID.test(userId)) {
  console.error("사용법: node --env-file=<환경 파일> scripts/anonymize-account.mts <user_id> [--apply]");
  process.exit(1);
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
if (!url || !secret) {
  console.error("NEXT_PUBLIC_SUPABASE_URL 과 SUPABASE_SECRET_KEY 가 필요합니다.");
  process.exit(1);
}
const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

const st = await admin.rpc("ops_account_purge_status", { p_user: userId });
if (st.error) {
  console.error("계정 상태를 읽지 못했습니다:", st.error.code ?? "UNKNOWN");
  process.exit(1);
}
const s = (st.data ?? {}) as { purged_at: string | null; email: string | null; is_admin: boolean };
if (!s.email) {
  console.error("계정을 찾을 수 없습니다.");
  process.exit(1);
}
const target = anonymizedEmail(userId);
if (s.email === target) {
  console.log("이미 익명 처리한 계정입니다. 할 일이 없습니다.");
  process.exit(0);
}
if (s.is_admin) {
  console.error("관리자 계정입니다. 먼저 관리자 명단에서 빼 주세요. 멈춥니다.");
  process.exit(1);
}
if (!s.purged_at) {
  console.error("아직 영구 삭제하지 않은 계정입니다. 관리자 화면(/admin/accounts/<id>)에서 먼저 영구 삭제해 주세요. 멈춥니다.");
  process.exit(1);
}

console.log(`대상: ${maskEmail(s.email)} (영구 삭제 ${s.purged_at})`);
console.log(`바꿀 이메일: ${target} · 사용자 정보 비움 · 영구 정지 · 가입 허용 목록에서 원래 이메일 빼기`);
if (!apply) {
  console.log("미리 보기만 했습니다. 실행하려면 --apply 를 붙여 다시 실행해 주세요.");
  process.exit(0);
}

const up = await admin.auth.admin.updateUserById(userId, {
  email: target,
  email_confirm: true,
  user_metadata: {},
  ban_duration: "876000h",
});
if (up.error) {
  console.error("계정을 익명 처리하지 못했습니다:", up.error.code ?? up.error.status ?? "UNKNOWN");
  process.exit(1);
}
const del = await admin.from("signup_allowlist").delete().eq("email", s.email.toLowerCase());
if (del.error) console.error("가입 허용 목록에서 빼지 못했습니다(계정 익명 처리는 끝남):", del.error.code ?? "UNKNOWN");

const check = await admin.auth.admin.getUserById(userId);
const u = check.data.user;
const ok = u?.email === target && !!u?.banned_until && new Date(u.banned_until).getTime() > Date.now() + 365 * 86_400_000;
console.log(ok ? "익명 처리를 마쳤습니다(이메일 바꿈·영구 정지 확인)." : "익명 처리 뒤 확인이 맞지 않습니다. 운영 담당이 직접 확인해 주세요.");
process.exit(ok ? 0 : 1);
