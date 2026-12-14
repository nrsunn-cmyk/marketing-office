// FLOW-C3-CLIENT-NOTICE-01 (20261211019000): 관리자가 확인한 뒤 보내는 고객 진행 소식 문자(합성 데이터, 실제 발송 없음)
import { createHmac, randomUUID } from "node:crypto";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({}) }));
import { PUBLIC_INQUIRY_CONSENT_VERSION } from "@/features/public-inquiries/contract";
import { clientHashOf, signPublicInquiry } from "@/features/public-inquiries/server";
import { asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

let db: Db;
let key: string;
let adminId: string;
let staffId: string;
let seq = 0;
let inquiryId: string;
let phone: string;
let projectId: string;
type J = Record<string, unknown>;
const sign = (m: string) => createHmac("sha256", key).update(m, "utf8").digest("hex");
const rpc = (fn: string, id: string, uid: string | null = adminId) => asUser(db, uid, (tx) => one<{ r: J }>(tx, `select public.${fn}($1) as r`, [id])).then((x) => x.r);
const preview = (uid?: string | null) => rpc("admin_preview_client_notice", projectId, uid);
const send = (uid?: string | null) => rpc("admin_send_client_notice", projectId, uid);
const rows = () => db.query<J>("select * from app.notify_outbox where inquiry_id = $1", [inquiryId]).then((r) => r.rows);
async function claim(channels = ["email", "sms", "client_sms"]) {
  const at = Date.now(), nonce = randomUUID();
  return asUser(db, null, (tx) => tx.query<J>("select * from public.notify_claim($1, 50, $2, $3, $4)", [channels, at, nonce, sign(`notify_claim|${at}|${nonce}|${channels.join(",")}|50`)])).then((r) => r.rows);
}
async function report(id: unknown, ok: boolean, err: string | null) {
  const at = Date.now(), nonce = randomUUID();
  await asUser(db, null, (tx) => tx.query("select public.notify_report($1, $2, $3, $4, $5, $6)", [id, ok, err, at, nonce, sign(`notify_report|${at}|${nonce}|${id}|${ok}`)]));
}

beforeAll(async () => {
  db = await createDb();
  key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
  adminId = (await seedOwner(db, "cn-admin@example.test")).userId;
  staffId = (await seedOwner(db, "cn-staff@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
}, 60_000);

// 시험마다 새 상담 + 공개 소식 하나
beforeEach(async () => {
  const s = ++seq;
  phone = `0107300${1000 + s}`;
  const payload = JSON.stringify({
    company_name: "합성 상회", contact_name: "김합성", phone, services: ["로고 제작"], other_service: "", message: "비밀", reference_url: "", desired_timeline: "", budget_range: "",
    privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION,
  });
  const client = clientHashOf(key, `198.18.9.${s}`);
  const at = Date.now(), nonce = randomUUID();
  const r = await asUser(db, null, (tx) => one<{ ref_code: string }>(tx, "select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, client, at, nonce, signPublicInquiry(key, at, nonce, client, payload)]));
  inquiryId = (await one<{ id: string }>(db, "select id from public.public_inquiries where ref_code = $1", [r.ref_code])).id;
  projectId = (await one<{ id: string }>(db, "select id from app.request_projects where inquiry_id = $1", [inquiryId])).id;
  await db.query("insert into app.request_project_updates (project_id, stage, title, client_visible) values ($1, 'received', '합성 소식', true)", [projectId]);
});

it("관리자만. 미리보기는 번호를 가리고, 소식을 공개하는 것만으로는 아무것도 생기지 않는다", async () => {
  for (const uid of [null, staffId]) for (const f of [preview, send]) await expectDbError(f(uid), uid ? /FORBIDDEN/ : /permission denied/);
  await expectDbError(rpc("admin_send_client_notice", randomUUID()), /NOT_FOUND/);
  expect(await preview()).toEqual({ ref_code: expect.stringMatching(/^ND-/), block: null, phone_masked: `010-****-${phone.slice(-4)}`, last: null, active_accounts: 0 });
  expect(await rows()).toEqual([]);
});

it("보내기: 한 줄만 들어가고 번호는 저장되지 않으며, 가져갈 때만 번호가 나온다. 예전 앱은 가져가지 못한다", async () => {
  expect(await send()).toMatchObject({ ok: true });
  expect(await send()).toEqual({ ok: false, block: "TOO_SOON" });
  const all = await rows();
  expect(all).toHaveLength(1);
  expect(all[0]).toMatchObject({ channel: "client_sms", kind: "client_update", recipient: "client" });
  expect(JSON.stringify(all)).not.toContain(phone);
  expect(await claim(["email", "sms", "kakao"])).toEqual([]);
  const got = await claim();
  expect(got).toHaveLength(1);
  expect(got[0]).toMatchObject({ channel: "client_sms", kind: "client_update", recipient: phone });
  await report(got[0]!.id, true, null);
  expect(await preview()).toMatchObject({ block: "TOO_SOON", last: { status: "sent" } });
});

it("실패: 오류에 번호가 남지 않고, 자동·수동 재발송이 없으며, 새로 보내기는 된다", async () => {
  const { id } = await send();
  await claim();
  await report(id, false, `Solapi 400: ${phone} 잘못된 번호`);
  expect(await rows()).toMatchObject([{ status: "failed", last_error: "Solapi 400" }]);
  expect(await claim()).toEqual([]);
  await expectDbError(asUser(db, adminId, (tx) => tx.query("select public.admin_retry_notify($1)", [id])), /NOT_FOUND/);
  const list = await asUser(db, adminId, (tx) => tx.query<J>("select * from public.admin_list_notify_outbox(50)"));
  expect(list.rows.find((r) => r.id === id)).toMatchObject({ can_retry: false, recipient: "client" });
  expect(await send()).toMatchObject({ ok: true });
  // 결과를 모르는 채 끊겨도(sending, 임대 시간 지남) 다시 보내지 않는다
  await claim();
  await db.query("update app.notify_outbox set lease_until = now() - interval '1 hour' where inquiry_id = $1 and status = 'sending'", [inquiryId]);
  expect(await claim()).toEqual([]);
});

it("보낼 수 없는 까닭: 앞선 동의, 휴대전화 아님, 공개한 것 없음. 30분이 지나면 다시 보낼 수 있다", async () => {
  const blocked = async (b: string) => {
    expect((await preview()).block).toBe(b);
    expect(await send()).toEqual({ ok: false, block: b });
  };
  await db.query("update public.public_inquiries set consent_version = 'privacy-v2-20261124' where id = $1", [inquiryId]);
  await blocked("NO_CONSENT");
  await db.query("update public.public_inquiries set consent_version = '모르는 판' where id = $1", [inquiryId]);
  await blocked("NO_CONSENT");
  await db.query("update public.public_inquiries set consent_version = $2, phone_digits = '0212345678' where id = $1", [inquiryId, PUBLIC_INQUIRY_CONSENT_VERSION]);
  await blocked("NOT_MOBILE");
  await db.query("update public.public_inquiries set phone_digits = $2 where id = $1", [inquiryId, phone]);
  for (const set of ["hidden_at = now()", "hidden_at = null, client_visible = false"]) {
    await db.query(`update app.request_project_updates set ${set} where project_id = $1`, [projectId]);
    await blocked("NOTHING_VISIBLE");
  }
  await db.query("update app.request_project_updates set client_visible = true where project_id = $1", [projectId]);
  expect(await send()).toMatchObject({ ok: true });
  await db.query("update app.notify_outbox set created_at = now() - interval '31 minutes' where inquiry_id = $1", [inquiryId]);
  expect(await send()).toMatchObject({ ok: true });
});

it("상담이 지워지면 보내지 않는다. 대기열 표는 고객 줄에 번호를 넣지 못하게 한다", async () => {
  const { id } = await send();
  await expectDbError(db.query("update app.notify_outbox set recipient = $2 where id = $1", [id, phone]), /notify_outbox_client_check/);
  await db.query("delete from public.public_inquiries where id = $1", [inquiryId]);
  expect((await claim()).filter((r) => r.id === id)).toEqual([]);
});

// QA-FLOWC3-NOTICE-01 N1 (20261211021000)
const waiting = async () => {
  await db.query("update app.notify_outbox set status = 'failed' where channel = 'client_sms'"); // 앞 시험이 남긴 줄
  return (await send()).id;
};
it("대기로 남은 뒤 조건이 바뀌면 가져가지 않고 닫는다", async () => {
  const changes = [
    "update public.public_inquiries set consent_version = 'privacy-v2-20261124' where id = $1",
    "update public.public_inquiries set phone_digits = '0212345678' where id = $1",
    "update app.request_project_updates set hidden_at = now() where project_id in (select id from app.request_projects where inquiry_id = $1)",
    "update app.request_project_updates set client_visible = false where project_id in (select id from app.request_projects where inquiry_id = $1)",
    "delete from app.request_projects where inquiry_id = $1",
  ];
  for (const sql of changes) {
    await db.query("update public.public_inquiries set consent_version = $2, phone_digits = $3 where id = $1", [inquiryId, PUBLIC_INQUIRY_CONSENT_VERSION, phone]);
    await db.query("update app.request_project_updates set hidden_at = null, client_visible = true where project_id = $1", [projectId]);
    const id = await waiting();
    expect(id, sql).toBeTruthy();
    await db.query(sql, [inquiryId]);
    expect(await claim(), sql).toEqual([]);
    expect(await one(db, "select status, last_error, attempts from app.notify_outbox where id = $1", [id])).toEqual({ status: "failed", last_error: "보내지 않음", attempts: 0 });
  }
});

it("번호가 다른 휴대전화로 바뀌면 최신 번호로 한 번 보낸다", async () => {
  await waiting();
  await db.query("update public.public_inquiries set phone_digits = '01099998888' where id = $1", [inquiryId]);
  expect(await claim()).toMatchObject([{ recipient: "01099998888" }]);
  expect(await claim()).toEqual([]);
});

it("5분 넘게 밀린 줄은 나가지 않고, 31분 뒤 다시 누르면 새 것 1통만 나간다", async () => {
  const old = await waiting();
  await db.query("update app.notify_outbox set created_at = now() - interval '31 minutes' where id = $1", [old]);
  const fresh = await send();
  expect(fresh).toMatchObject({ ok: true });
  expect((await claim()).map((r) => r.id)).toEqual([fresh.id]);
  // 새로 누르지 않아도 밀린 줄은 나가지 않는다
  const late = await (async () => { const x = await waiting(); await db.query("update app.notify_outbox set created_at = now() - interval '6 minutes' where id = $1", [x]); return x; })();
  expect(late).toBeTruthy();
  expect(await claim()).toEqual([]);
  expect(await preview()).toMatchObject({ block: null, last: { status: "failed" } });
});

it("관리자 알림(메일·문자)은 그대로다", async () => {
  await db.query("insert into app.notify_outbox (inquiry_id, ref_code, received_at, channel, recipient, created_at) values ($1, 'ND-261211-AAAAAA', now(), 'email', 'x@example.test', now() - interval '2 hours')", [inquiryId]);
  expect(await claim(["email"])).toHaveLength(1);
});

// NOTICE-WITHDRAWN-A (20261211025000): 연결된 계정이 모두 이용 종료면 미리보기·발송·발송 직전 모두 막는다
async function account(tag: string) {
  const uid = (await seedOwner(db, `cn-wd-${tag}-${seq}@example.test`)).userId;
  await db.query("insert into app.client_accounts (user_id, display_name) values ($1, '합성 고객')", [uid]);
  await db.query("insert into app.client_account_inquiries (user_id, inquiry_id) values ($1, $2)", [uid, inquiryId]);
  return uid;
}
const withdraw = (uid: string) => db.query("insert into app.account_suspensions (user_id, suspended_by, kind) values ($1, $1, 'withdrawn')", [uid]);
it("연결 계정이 하나 이상이고 전부 탈퇴면 WITHDRAWN, 하나라도 남거나 계정이 없으면 그대로 보낸다", async () => {
  expect((await preview()).block).toBeNull(); // 계정 없이 접수만 한 상담
  const a = await account("a");
  const b = await account("b");
  await withdraw(a);
  expect((await preview()).block).toBeNull(); // b 가 남아 있다
  await db.query("insert into app.account_suspensions (user_id, suspended_by) values ($1, $2)", [b, adminId]); // 관리자 정지는 탈퇴가 아니다
  expect((await preview()).block).toBeNull();
  await db.query("delete from app.account_suspensions where user_id = $1", [b]);
  const id = (await send()).id; // 대기 줄 하나
  expect(id).toBeTruthy();
  await withdraw(b); // 이제 전부 탈퇴
  expect((await preview()).block).toBe("WITHDRAWN");
  expect(await claim()).toEqual([]); // 발송 직전 재확인에서 닫힌다
  expect(await one(db, "select status, attempts from app.notify_outbox where id = $1", [id])).toEqual({ status: "failed", attempts: 0 });
  expect(await send()).toEqual({ ok: false, block: "WITHDRAWN" });
  await db.query("update app.client_account_inquiries set unlinked_at = now() where user_id = $1", [b]); // 끊긴 연결은 세지 않는다
  expect((await preview()).block).toBe("WITHDRAWN");
  await db.query("update app.client_account_inquiries set unlinked_at = now() where user_id = $1", [a]);
  expect((await preview()).block).toBe("WITHDRAWN"); // 연결이 모두 끊겨도 탈퇴 이력이 남아 막힌다(026000)
});

// NOTICE-WITHDRAWN-HISTORY (20261211026000): 관리자가 탈퇴 계정 연결을 끊어도 막힘이 풀리지 않는다. 탈퇴 아닌 계정이 연결돼 있으면 기존 조건
it("탈퇴 계정 연결을 관리자가 끊어도 WITHDRAWN, 탈퇴 아닌 계정이 연결되면 다시 보내고, 목록은 withdrawn 을 따로 알려 준다", async () => {
  const unlink = (uid: string) => asUser(db, adminId, (tx) => tx.query("select public.admin_unlink_client_account($1, $2)", [uid, inquiryId]));
  const list = async () => {
    const r = await asUser(db, adminId, (tx) => one<{ r: { accounts: J[] } }>(tx, "select public.admin_list_client_accounts($1) as r", [inquiryId]));
    return Object.fromEntries(r.r.accounts.map((a) => [a.user_id, [a.suspended, a.withdrawn, a.unlinked_at !== null]]));
  };
  const off = await account("off");
  await unlink(off); // 탈퇴 없이 끊긴 연결은 이력에 들지 않는다
  expect((await preview()).block).toBeNull();
  const w = await account("w");
  const s = await account("s");
  await withdraw(w);
  await db.query("insert into app.account_suspensions (user_id, suspended_by) values ($1, $2)", [s, adminId]);
  expect(await list()).toEqual({ [off]: [false, false, true], [w]: [true, true, false], [s]: [true, false, false] });
  expect(await preview()).toMatchObject({ block: null, active_accounts: 1 }); // 관리자 정지 계정이 연결돼 있으면 지금처럼 나머지 조건만
  await unlink(s);
  expect((await preview()).block).toBe("WITHDRAWN");
  await unlink(w); // 마지막 탈퇴 계정 연결을 끊어도 풀리지 않는다(025 빈틈)
  expect((await preview()).block).toBe("WITHDRAWN");
  expect(await preview()).toMatchObject({ block: "WITHDRAWN", active_accounts: 0 });
  expect(await send()).toEqual({ ok: false, block: "WITHDRAWN" });
  expect(await rows()).toEqual([]);
  expect(await list()).toEqual({ [off]: [false, false, true], [w]: [true, true, true], [s]: [true, false, true] });
  const c = await account("c"); // 탈퇴하지 않은 계정이 새로 연결되면 기존 조건으로 보낸다
  expect(await preview()).toMatchObject({ block: null, active_accounts: 1 });
  const id = (await send()).id;
  expect(id).toBeTruthy();
  expect((await claim(["client_sms"])).map((r) => r.id)).toEqual([id]); // 모의 발송: 가져가기까지만, 실제 문자는 없음
  await withdraw(c);
  expect((await preview()).block).toBe("WITHDRAWN");
});
