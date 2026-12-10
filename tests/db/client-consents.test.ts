// FLOW-D-D2-BACKEND-IMPL-01: 고객 가입 동의 판·기록(20261211012000). 문구는 합성
import { createHash, randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

type Json = Record<string, unknown>;
let db: Db;
let adminId: string;
let inquiryId: string;
let me: string;
let token: string;
const rpc = (uid: string | null, sql: string, params: unknown[] = []) => asUser(db, uid, (tx) => one<{ r: Json }>(tx, `select ${sql} as r`, params)).then((x) => x.r);
const newToken = () => createHash("sha256").update(randomBytes(32)).digest("hex");
const version = (kind: string, v: string, at = "now()") =>
  db.query(`insert into app.client_consent_versions (kind, version, title, body, effective_at) values ($1, $2, '제목', '본문', ${at})`, [kind, v]);
const agree = (t: string, terms: unknown, privacy: unknown, uid: string | null = null) => rpc(uid, "public.public_record_client_consent($1, $2, $3)", [t, terms, privacy]);
/** 로그인한 본인 동의(20261211013000) */
const mine = (uid: string | null, t: string, terms: unknown, privacy: unknown) => rpc(uid, "public.record_my_client_consent($1, $2, $3)", [t, terms, privacy]);
const accept = () => rpc(me, "public.accept_client_invite($1)", [token]);
const myCount = async () => (await one<{ n: number }>(db, "select count(*)::int as n from app.client_account_consents")).n;
const count = async () => (await one<{ n: number }>(db, "select count(*)::int as n from app.client_consents")).n;

beforeEach(async () => {
  db = await createDb();
  adminId = (await seedOwner(db, "cc-admin@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
  inquiryId = (await one<{ id: string }>(db,
    `insert into public.public_inquiries (ref_code, company_name, contact_name, phone, phone_digits, services, message, consent_version, privacy_consent_at, client_hash)
     values ('ND-261211-00AB01', '합성 상회', '한합성', '010-7600-0001', '01076000001', '{logo}', '내용', 'privacy-v2-20261130', now(), repeat('a', 64)) returning id`)).id;
  token = newToken();
  await rpc(adminId, "public.admin_create_client_invite($1, $2, $3)", [inquiryId, "cc@example.test", token]);
  me = (await one<{ id: string }>(db, "insert into auth.users (email, email_confirmed_at) values ('cc@example.test', now()) returning id")).id;
}, 60_000);

describe("고객 가입 동의", () => {
  it("문구가 없거나 하나뿐이거나 효력 전이면 가입이 닫힌다", async () => {
    expect(await rpc(null, "public.public_client_consent_texts()")).toEqual({ ok: false });
    expect(await accept()).toEqual({ ok: false, error: "CONSENT" });
    expect(await agree(token, null, null)).toEqual({ ok: false, error: "VERSION" });
    await version("terms", "t1");
    await version("privacy", "p-later", "now() + interval '1 day'");
    expect(await rpc(null, "public.public_client_consent_texts()")).toEqual({ ok: false });
    expect(await agree(token, "t1", "p-later")).toEqual({ ok: false, error: "VERSION" });
    expect(await agree(token, "t1", null)).toEqual({ ok: false, error: "VERSION" });
    expect(await accept()).toEqual({ ok: false, error: "CONSENT" });
    expect(await count()).toBe(0);
  });

  it("두 문구에 동의해야 수락되고, 두 번 눌러도 기록은 한 벌", async () => {
    await version("terms", "t1");
    await version("privacy", "p1");
    expect(await rpc(null, "public.public_client_consent_texts()")).toEqual({
      ok: true, terms: { version: "t1", title: "제목", body: "본문" }, privacy: { version: "p1", title: "제목", body: "본문" },
    });
    expect(await agree(newToken(), "t1", "p1")).toEqual({ ok: false, error: "INVALID" });
    expect(await agree(token, "p1", "t1")).toEqual({ ok: false, error: "VERSION" });
    expect(await agree(token, "t1", "p1")).toEqual({ ok: true });
    expect(await agree(token, "t1", "p1", me)).toEqual({ ok: true });
    expect(await count()).toBe(2);
    expect(await accept()).toEqual({ ok: false, error: "CONSENT" }); // 링크로 남긴 동의만으로는 안 된다(O1)
    for (let n = 0; n < 2; n++) expect(await mine(me, token, "t1", "p1")).toEqual({ ok: true });
    expect(await myCount()).toBe(2);
    expect(await accept()).toMatchObject({ ok: true, inquiry_id: inquiryId });
    expect(await agree(token, "t1", "p1")).toEqual({ ok: false, error: "INVALID" }); // 이미 쓴 초대
  });

  it("동의한 뒤 문구가 새 판이 되면 다시 동의해야 하고, 다른 초대의 동의로는 안 된다", async () => {
    await version("terms", "t1", "now() - interval '1 day'");
    await version("privacy", "p1", "now() - interval '1 day'");
    const other = newToken();
    await rpc(adminId, "public.admin_create_client_invite($1, $2, $3)", [inquiryId, "cc-other@example.test", other]);
    await agree(other, "t1", "p1");
    expect(await accept()).toEqual({ ok: false, error: "CONSENT" });
    await mine(me, token, "t1", "p1");
    await version("privacy", "p2");
    expect(await accept()).toEqual({ ok: false, error: "CONSENT" });
    expect(await mine(me, token, "t1", "p1")).toEqual({ ok: false, error: "VERSION" });
    expect(await mine(me, token, "t1", "p2")).toEqual({ ok: true });
    expect(await accept()).toMatchObject({ ok: true });
  });

  it("동의 안내는 초대 이메일이 맞는 사람에게만 나오고, 동의가 없어도 틀린 횟수는 늘지 않는다", async () => {
    const { id: x } = await one<{ id: string }>(db, "insert into public.signup_allowlist (email) values ('cc-x@example.test') returning gen_random_uuid() as id");
    await db.query("insert into auth.users (id, email, email_confirmed_at) values ($1, 'cc-x@example.test', now())", [x]);
    expect(await rpc(x, "public.accept_client_invite($1)", [token])).toEqual({ ok: false, error: "INVALID" });
    for (let n = 0; n < 6; n++) expect(await accept()).toEqual({ ok: false, error: "CONSENT" });
    expect(await one(db, "select attempts, status from app.client_invites where token_hash = $1", [token])).toEqual({ attempts: 1, status: "open" });
  });

  it("표는 직접 못 읽고 못 쓰며, 문구와 기록은 관리자 권한으로도 고치거나 지우지 못한다", async () => {
    await version("terms", "t1");
    await version("privacy", "p1");
    await agree(token, "t1", "p1");
    await mine(me, token, "t1", "p1");
    for (const t of ["app.client_consents", "app.client_account_consents", "app.client_consent_versions"]) {
      for (const uid of [null, me, adminId]) await expectDbError(asUser(db, uid, (tx) => tx.query(`select * from ${t}`)), /permission denied/);
      for (const sql of [`delete from ${t}`, `update ${t} set version = 'x'`, `truncate ${t} cascade`]) await expectDbError(db.query(sql), /IMMUTABLE_ROW/);
    }
    for (const f of ["app.client_consent_current('terms')", "app.client_consent_done(gen_random_uuid(), gen_random_uuid())"])
      await expectDbError(asUser(db, me, (tx) => tx.query(`select ${f}`)), /permission denied/);
  });

  it("이미 고객인 계정도 새 초대는 그 초대에 동의해야 연결되고, 거절되면 앞 연결은 그대로다", async () => {
    await version("terms", "t1");
    await version("privacy", "p1");
    await mine(me, token, "t1", "p1");
    expect(await accept()).toMatchObject({ ok: true });
    const links = async () => (await one<{ n: number }>(db, "select count(*)::int as n from app.client_account_inquiries where user_id = $1 and unlinked_at is null", [me])).n;
    const q2 = (await one<{ id: string }>(db,
      `insert into public.public_inquiries (ref_code, company_name, contact_name, phone, phone_digits, services, message, consent_version, privacy_consent_at, client_hash)
       values ('ND-261211-00AB02', '합성 상회', '한합성', '010-7600-0002', '01076000002', '{logo}', '내용', 'privacy-v2-20261130', now(), repeat('b', 64)) returning id`)).id;
    token = newToken();
    await rpc(adminId, "public.admin_create_client_invite($1, $2, $3)", [q2, "cc@example.test", token]);
    expect(await accept()).toEqual({ ok: false, error: "CONSENT" });
    expect(await links()).toBe(1);
    expect(await mine(me, token, "t1", "p1")).toEqual({ ok: true });
    expect(await accept()).toMatchObject({ ok: true, inquiry_id: q2 });
    expect(await links()).toBe(2);
  });

  it("닫힌 초대(취소·기한 지남·새 초대로 바뀜)는 동의도 수락도 되지 않는다", async () => {
    await version("terms", "t1");
    await version("privacy", "p1");
    const bad = { ok: false, error: "INVALID" };
    const next = newToken();
    await mine(me, token, "t1", "p1");
    const inv = await rpc(adminId, "public.admin_create_client_invite($1, $2, $3)", [inquiryId, "cc@example.test", next]); // 같은 이메일로 다시 초대
    expect(await agree(token, "t1", "p1")).toEqual(bad);
    expect(await mine(me, token, "t1", "p1")).toEqual(bad);
    expect(await accept()).toEqual(bad);
    token = next;
    expect(await accept()).toEqual({ ok: false, error: "CONSENT" }); // 앞 초대의 동의를 물려받지 않는다
    await mine(me, token, "t1", "p1");
    await db.query("update app.client_invites set expires_at = now() - interval '1 minute' where id = $1", [inv.id]);
    expect(await agree(token, "t1", "p1")).toEqual(bad);
    expect(await mine(me, token, "t1", "p1")).toEqual(bad);
    expect(await accept()).toEqual(bad);
    const last = newToken();
    const inv2 = await rpc(adminId, "public.admin_create_client_invite($1, $2, $3)", [inquiryId, "cc@example.test", last]);
    token = last;
    await mine(me, token, "t1", "p1");
    await asUser(db, adminId, (tx) => tx.query("select public.admin_revoke_client_invite($1)", [inv2.id]));
    expect(await agree(token, "t1", "p1")).toEqual(bad);
    expect(await mine(me, token, "t1", "p1")).toEqual(bad);
    expect(await accept()).toEqual(bad);
  });

  it("O1: 다른 사람(계정 B·비로그인)의 동의로 A 가 연결되지 않고, 거절된 시도는 아무것도 쓰지 않는다", async () => {
    await version("terms", "t1");
    await version("privacy", "p1");
    const user = async (email: string, confirmed = true) => {
      await db.query("insert into public.signup_allowlist (email) values ($1) on conflict do nothing", [email]);
      return (await one<{ id: string }>(db, `insert into auth.users (email, email_confirmed_at) values ($1, ${confirmed ? "now()" : "null"}) returning id`, [email])).id;
    };
    const b = await user("cc-b@example.test");
    const snap = () => one(db,
      `select (select jsonb_agg(to_jsonb(i)) from app.client_invites i) as invites, (select count(*)::int from app.client_account_inquiries) as links,
              (select count(*)::int from app.client_accounts) as accounts, (select count(*)::int from app.client_account_log) as log, (select count(*)::int from app.client_account_consents) as consents`);
    // 링크를 가진 사람(비로그인·B)이 링크 동의를 남겨도
    await agree(token, "t1", "p1");
    await agree(token, "t1", "p1", b);
    const before = await snap();
    // B 는 본인 동의를 남기지 못하고, A 는 본인 동의가 없어 연결되지 않는다
    expect(await mine(b, token, "t1", "p1")).toEqual({ ok: false, error: "INVALID" });
    await expectDbError(mine(null, token, "t1", "p1"), /permission denied/);
    expect(await accept()).toEqual({ ok: false, error: "CONSENT" });
    expect(await mine(me, newToken(), "t1", "p1")).toEqual({ ok: false, error: "INVALID" });
    for (const [t, p] of [["t0", "p1"], ["t1", null], ["p1", "t1"]]) expect(await mine(me, token, t, p)).toEqual({ ok: false, error: "VERSION" });
    await db.query("update auth.users set email_confirmed_at = null where id = $1", [me]); // 메일 확인 전
    expect(await mine(me, token, "t1", "p1")).toEqual({ ok: false, error: "INVALID" });
    await db.query("update auth.users set email_confirmed_at = now() where id = $1", [me]);
    expect(await snap()).toEqual(before);

    // B 의 초대에 B 가 동의한 것으로 A 의 초대를, 또는 A 가 B 의 초대를 쓸 수 없다
    const tokenB = newToken();
    await rpc(adminId, "public.admin_create_client_invite($1, $2, $3)", [inquiryId, "cc-b@example.test", tokenB]);
    expect(await mine(b, tokenB, "t1", "p1")).toEqual({ ok: true });
    expect(await mine(me, tokenB, "t1", "p1")).toEqual({ ok: false, error: "INVALID" });
    expect(await accept()).toEqual({ ok: false, error: "CONSENT" });
    // 본인이 동의하면 연결되고, 다 쓴 링크는 다시 쓰지 못한다
    expect(await mine(me, token, "t1", "p1")).toEqual({ ok: true });
    expect(await accept()).toMatchObject({ ok: true, inquiry_id: inquiryId });
    const after = await snap();
    expect(await mine(me, token, "t1", "p1")).toEqual({ ok: false, error: "INVALID" });
    expect(await accept()).toEqual({ ok: false, error: "INVALID" });
    expect(await snap()).toEqual(after);
  });

  it("O1: 초대 뒤 업무 계정이 된 사람은 동의도 남기지 못하고, 문구가 없으면 본인 동의·수락이 모두 막힌다", async () => {
    expect(await mine(me, token, "t1", "p1")).toEqual({ ok: false, error: "VERSION" });
    expect(await mine(me, token, null, null)).toEqual({ ok: false, error: "VERSION" });
    expect(await accept()).toEqual({ ok: false, error: "CONSENT" });
    await version("terms", "t1");
    await version("privacy", "p1");
    await db.query("insert into workspaces (owner_user_id, name) values ($1, '나중 업무실')", [me]);
    expect(await mine(me, token, "t1", "p1")).toEqual({ ok: false, error: "STAFF_ACCOUNT" });
    expect(await accept()).toEqual({ ok: false, error: "STAFF_ACCOUNT" });
    expect(await myCount()).toBe(0);
  });
});
