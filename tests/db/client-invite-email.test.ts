// JOIN-J1-PRECHECK-01: 가입 전 초대 이메일 확인(20261211024000). 규칙은 accept_client_invite 와 같다
import { createHash, randomBytes } from "node:crypto";
import { beforeAll, expect, it } from "vitest";
import { asUser, createDb, one, seedOwner, type Db } from "./harness";

let db: Db;
let adminId: string;
let seq = 0;
const rpc = <T = Record<string, unknown>>(uid: string | null, sql: string, params: unknown[] = []) => asUser(db, uid, (tx) => one<{ r: T }>(tx, `select ${sql} as r`, params)).then((x) => x.r);
const check = (hash: string | null, email: string | null) => rpc(null, "public.public_check_invite_email($1, $2)", [hash, email]);
const inv = (hash: string) => one<{ status: string; attempts: number }>(db, "select status, attempts from app.client_invites where token_hash = $1", [hash]);

async function invite(email: string) {
  seq += 1;
  const q = await one<{ id: string }>(db,
    `insert into public.public_inquiries (ref_code, company_name, contact_name, phone, phone_digits, services, message, consent_version, privacy_consent_at, client_hash)
     values ($1, '합성 상회', '한합성', '010-7600-0001', '01076000001', '{logo}', '내용', 'privacy-v2-20261130', now(), repeat('a', 64)) returning id`, [`ND-261212-00CD0${seq}`]);
  const hash = createHash("sha256").update(randomBytes(32)).digest("hex");
  await rpc(adminId, "public.admin_create_client_invite($1, $2, $3)", [q.id, email, hash]);
  return hash;
}

beforeAll(async () => {
  db = await createDb();
  adminId = (await seedOwner(db, "em-admin@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
}, 60_000);

it("같은 이메일(대소문자·앞뒤 공백 정리)이면 ok, 횟수·기록은 그대로", async () => {
  const h = await invite("em-ok@example.test");
  expect(await check(h, "  EM-OK@Example.test ")).toEqual({ ok: true });
  expect(await inv(h)).toEqual({ status: "open", attempts: 0 });
  expect((await one<{ n: number }>(db, "select count(*)::int n from app.client_account_log where action = 'invite_wrong_email'")).n).toBe(0);
});

it("다르면 EMAIL 로 세고 5번째에 CLOSED 로 닫는다. 응답과 기록에 이메일·토큰이 없다", async () => {
  const h = await invite("em-real@example.test");
  for (let i = 1; i <= 4; i++) {
    const r = await check(h, `typo${i}@example.test`);
    expect(r).toEqual({ ok: false, error: "EMAIL" });
    expect(JSON.stringify(r)).not.toContain("em-real");
    expect(await inv(h)).toEqual({ status: "open", attempts: i });
  }
  expect(await check(h, "typo5@example.test")).toEqual({ ok: false, error: "CLOSED" });
  expect(await inv(h)).toEqual({ status: "revoked", attempts: 5 });
  expect(await check(h, "em-real@example.test")).toEqual({ ok: false, error: "INVALID" }); // 닫힌 뒤엔 맞는 이메일도 무효
  const log = await db.query<Record<string, unknown>>(
    "select l.* from app.client_account_log l join app.client_invites v on v.id = l.invite_id where v.token_hash = $1 and l.action = 'invite_wrong_email'", [h]);
  expect(log.rows).toHaveLength(5);
  const raw = JSON.stringify(log.rows);
  for (const s of ["typo", "em-real", h]) expect(raw).not.toContain(s);
  expect(log.rows.every((r) => r.user_id === null && r.actor === "client")).toBe(true);
});

it("수락 때 틀린 횟수와 합쳐 5번이다", async () => {
  const h = await invite("em-mix@example.test");
  await db.query("update app.client_invites set attempts = 3 where token_hash = $1", [h]); // 수락에서 3번 틀렸다고 둔다
  expect(await check(h, "x@example.test")).toEqual({ ok: false, error: "EMAIL" });
  expect(await check(h, "y@example.test")).toEqual({ ok: false, error: "CLOSED" });
  expect(await inv(h)).toEqual({ status: "revoked", attempts: 5 });
});

it("형식 틀린 토큰·없는 토큰·취소·만료는 INVALID, 만료는 expired 로 바꾼다", async () => {
  for (const bad of [null, "", "x", "G".repeat(64), "a".repeat(64)]) expect(await check(bad, "a@example.test")).toEqual({ ok: false, error: "INVALID" });
  const r = await invite("em-rev@example.test");
  await db.query("update app.client_invites set status = 'revoked' where token_hash = $1", [r]);
  expect(await check(r, "em-rev@example.test")).toEqual({ ok: false, error: "INVALID" });
  const e = await invite("em-exp@example.test");
  await db.query("update app.client_invites set expires_at = now() - interval '1 second' where token_hash = $1", [e]);
  expect(await check(e, "em-exp@example.test")).toEqual({ ok: false, error: "INVALID" });
  expect(await inv(e)).toEqual({ status: "expired", attempts: 0 });
  expect(await check(await invite("em-null@example.test"), null)).toEqual({ ok: false, error: "EMAIL" });
});

it("로그인한 사람도 부를 수 있고, 결과는 같다", async () => {
  const h = await invite("em-auth@example.test");
  expect(await rpc(adminId, "public.public_check_invite_email($1, $2)", [h, "em-auth@example.test"])).toEqual({ ok: true });
});
