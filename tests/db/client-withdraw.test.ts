// FLOW-D-WITHDRAW-01: 고객 탈퇴 = 이용 종료(20261211022000). 지우지 않고 막는다
import { createHash, randomBytes } from "node:crypto";
import { beforeAll, expect, it } from "vitest";
import { asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

let db: Db;
let adminId: string;
let seq = 0;
const rpc = <T = Record<string, unknown>>(uid: string | null, sql: string, params: unknown[] = []) => asUser(db, uid, (tx) => one<{ r: T }>(tx, `select ${sql} as r`, params)).then((x) => x.r);
const count = async (sql: string, params: unknown[] = []) => (await one<{ n: number }>(db, `select count(*)::int as n from ${sql}`, params)).n;
const now = () => Math.floor(Date.now() / 1000);
const fresh = () => [{ method: "password", timestamp: now() }];
const leave = (uid: string | null, email: string | null, amr: unknown) =>
  asUser(db, uid, async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, amr })]);
    return tx.query("select public.withdraw_my_client_account($1)", [email]);
  });

async function inquiry() {
  seq += 1;
  const q = await one<{ id: string }>(db,
    `insert into public.public_inquiries (ref_code, company_name, contact_name, phone, phone_digits, services, message, consent_version, privacy_consent_at, client_hash)
     values ($1, '합성 상회', '한합성', '010-7600-0001', '01076000001', '{logo}', '내용', 'privacy-v2-20261130', now(), repeat('a', 64)) returning id`, [`ND-261212-00CD0${seq}`]);
  const p = await one<{ id: string }>(db, "select id from app.request_projects where inquiry_id = $1", [q.id]);
  return { id: q.id, pid: p.id };
}
async function invite(inquiryId: string, email: string) {
  const token = createHash("sha256").update(randomBytes(32)).digest("hex");
  await rpc(adminId, "public.admin_create_client_invite($1, $2, $3)", [inquiryId, email, token]);
  return token;
}
async function join(inquiryId: string, email: string) {
  const token = await invite(inquiryId, email);
  const { id } = await one<{ id: string }>(db, "insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id", [email]);
  await rpc(id, "public.record_my_client_consent($1, 't1', 'p1')", [token]);
  expect(await rpc(id, "public.accept_client_invite($1)", [token])).toMatchObject({ ok: true });
  return id;
}

beforeAll(async () => {
  db = await createDb();
  adminId = (await seedOwner(db, "wd-admin@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
  await db.query("insert into app.client_consent_versions (kind, version, title, body, effective_at) values ('terms', 't1', '제목', '본문', now()), ('privacy', 'p1', '제목', '본문', now())");
}, 60_000);

it("본인 확인: 10분 안 비밀번호 재로그인, 같은 이메일, 고객 계정만", async () => {
  const q = await inquiry();
  const me = await join(q.id, "wd-check@example.test");
  await expectDbError(leave(null, "wd-check@example.test", fresh()), /permission denied/);
  await expectDbError(leave(adminId, "wd-admin@example.test", fresh()), /FORBIDDEN/);
  for (const amr of [undefined, null, "password", [], {}, [{ method: "password", timestamp: now() - 700 }], [{ method: "otp", timestamp: now() }], [{ method: "password" }], [{ method: "password", timestamp: "x" }]])
    await expectDbError(leave(me, "wd-check@example.test", amr), /REAUTH/);
  for (const bad of [null, "", "wd-other@example.test"]) await expectDbError(leave(me, bad, fresh()), /VALIDATION/);
  // 관리자가 정지한 고객은 탈퇴로 덮지 않는다(사전 요청에서도 막힘)
  await db.query("insert into app.account_suspensions (user_id, suspended_by) values ($1, $2)", [me, adminId]);
  await expectDbError(leave(me, "wd-check@example.test", fresh()), /FORBIDDEN/);
  expect(await one(db, "select kind from app.account_suspensions where user_id = $1", [me])).toEqual({ kind: "admin" });
  expect(await count("app.client_account_log where user_id = $1 and action = 'account_withdraw'", [me])).toBe(0);
});

it("탈퇴하면 아무것도 지우지 않고 막는다: 정지(withdrawn), 로그인 차단, 세션 삭제, 열린 초대 닫기, 기록 1줄", async () => {
  const q = await inquiry();
  const other = await inquiry();
  const me = await join(q.id, "wd-me@example.test");
  const mate = await join(q.id, "wd-mate@example.test");
  await invite(other.id, "wd-me@example.test"); // 아직 열려 있는 다른 초대
  await rpc(me, "public.client_comment($1, $2, null, '남는 의견')", [q.id, q.pid]);
  const s = await one<{ id: string }>(db, "insert into auth.sessions (user_id) values ($1) returning id", [me]);
  await db.query("insert into auth.refresh_tokens (token, user_id, session_id) values ('t', $1, $2), ('t2', $1, null)", [me, s.id]);
  const ms = await one<{ id: string }>(db, "insert into auth.sessions (user_id) values ($1) returning id", [mate]);
  const before = await count("app.request_feedback_comments");

  await leave(me, " WD-Me@example.test ", [{ method: "otp", timestamp: now() - 9999 }, ...fresh()]);

  expect(await one(db, "select kind, suspended_by = user_id as self from app.account_suspensions where user_id = $1", [me])).toEqual({ kind: "withdrawn", self: true });
  expect(await one(db, "select banned_until > now() + interval '50 years' as banned from auth.users where id = $1", [me])).toEqual({ banned: true });
  expect(await count("auth.sessions where user_id = $1", [me])).toBe(0);
  expect(await count("auth.refresh_tokens where user_id = $1", [me])).toBe(0);
  expect(await count("app.client_invites where email = 'wd-me@example.test' and status = 'open'")).toBe(0);
  expect(await count("app.client_account_log where user_id = $1 and action = 'account_withdraw' and actor = 'client' and actor_id = $1", [me])).toBe(1);
  // 남는 것: 로그인 계정 행, 고객 계정, 의뢰 연결, 의견, 동의
  expect(await count("auth.users where id = $1", [me])).toBe(1);
  expect(await count("app.client_accounts where user_id = $1", [me])).toBe(1);
  expect(await count("app.client_account_inquiries where user_id = $1 and unlinked_at is null", [me])).toBe(1);
  expect(await count("app.request_feedback_comments")).toBe(before);
  expect(await count("app.client_account_consents where user_id = $1", [me])).toBe(2);
  // 다른 고객은 그대로
  expect(await count("auth.sessions where id = $1", [ms.id])).toBe(1);
  expect(await one(db, "select banned_until from auth.users where id = $1", [mate])).toEqual({ banned_until: null });
  expect(await rpc(mate, "public.client_my_progress()")).toMatchObject({ ok: true });

  // 남은 접근 토큰으로: 사전 요청이 모든 API 를 거절하고(실스택), 고객 함수 자체도 SUSPENDED
  await expectDbError(rpc(me, "public.api_pre_request()"), /ACCOUNT_SUSPENDED/);
  expect(await rpc(me, "public.client_my_progress()")).toEqual({ ok: false, error: "SUSPENDED" });

  // 두 번째 요청은 사전 단계에서 거절, 기록은 그대로 1줄
  await expectDbError(leave(me, "wd-me@example.test", fresh()), /FORBIDDEN/);
  expect(await count("app.client_account_log where user_id = $1 and action = 'account_withdraw'", [me])).toBe(1);

  // 관리자 재개로 되살리지 않는다(결정 전). 관리자 정지는 지금처럼 재개된다
  await expectDbError(rpc(adminId, "public.admin_resume_account($1)", [me]), /탈퇴한 계정은 재개할 수 없습니다/);
  expect(await count("app.account_suspensions where user_id = $1", [me])).toBe(1);
  await rpc(adminId, "public.admin_suspend_account($1, null)", ["wd-mate@example.test"]);
  await rpc(adminId, "public.admin_resume_account($1)", [mate]);
  expect(await count("app.account_suspensions where user_id = $1", [mate])).toBe(0);
  // 탈퇴 계정을 관리자가 다시 정지해도 종류는 탈퇴로 남는다
  await rpc(adminId, "public.admin_suspend_account($1, '메모')", ["wd-me@example.test"]);
  expect(await one(db, "select kind from app.account_suspensions where user_id = $1", [me])).toEqual({ kind: "withdrawn" });
});

it("즉시 삭제 함수는 이 후보에 없다", async () => {
  expect(await count("pg_proc where proname in ('delete_my_client_account', 'admin_delete_client_account', 'client_account_erase')")).toBe(0);
});
