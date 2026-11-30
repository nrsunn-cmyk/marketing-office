// ADM-A3 (20261130012000): 새 공개 상담 알림 대기열·받는 사람 설정·서버 서명 가져가기/결과(합성 데이터, 실제 발송 없음)
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({}) }));
import { PUBLIC_INQUIRY_CONSENT_VERSION } from "@/features/public-inquiries/contract";
import { clientHashOf, signPublicInquiry } from "@/features/public-inquiries/server";
import { asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

let db: Db;
let key: string;
let adminId: string;
let ownerId: string;
let seq = 0;

async function submit() {
  const s = ++seq;
  const payload = JSON.stringify({
    company_name: "알림 합성 상회", contact_name: "알림담당", phone: `010-8500-${String(s).padStart(4, "0")}`, services: ["로고 제작", "SNS 콘텐츠"], other_service: "",
    message: "알림에 나오면 안 되는 내용", reference_url: "", desired_timeline: "", budget_range: "", privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION,
  });
  const client = clientHashOf(key, `198.19.0.${s}`);
  const at = Date.now();
  const nonce = randomUUID();
  const r = await asUser(db, null, (tx) =>
    one<{ ref_code: string }>(tx, "select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, client, at, nonce, signPublicInquiry(key, at, nonce, client, payload)]),
  );
  return r.ref_code;
}
const sign = (msg: string) => createHmac("sha256", key).update(msg, "utf8").digest("hex");
type Claimed = { id: string; channel: string; recipient: string; ref_code: string; summary: string; attempts: number };
async function claim(channels: string[], limit = 20, bad = false) {
  const at = Date.now();
  const nonce = randomUUID();
  const sig = bad ? "0".repeat(64) : sign(`notify_claim|${at}|${nonce}|${channels.join(",")}|${limit}`);
  return asUser(db, null, (tx) => tx.query<Claimed>("select * from public.notify_claim($1, $2, $3, $4, $5)", [channels, limit, at, nonce, sig])).then((r) => r.rows);
}
async function report(id: string, ok: boolean, err: string | null = null) {
  const at = Date.now();
  const nonce = randomUUID();
  await asUser(db, null, (tx) => tx.query("select public.notify_report($1, $2, $3, $4, $5, $6)", [id, ok, err, at, nonce, sign(`notify_report|${at}|${nonce}|${id}|${ok}`)]));
}
const settings = () => asUser(db, adminId, (tx) => one<{ r: { revision: number; emailTo: string[]; phoneTo: string[] } }>(tx, "select public.admin_get_notify_settings() as r")).then((x) => x.r);
const setSettings = (o: { email?: boolean; sms?: boolean; kakao?: boolean; emails?: string[]; phones?: string[]; rev: number }, uid = adminId) =>
  asUser(db, uid, (tx) => tx.query("select public.admin_set_notify_settings($1, $2, $3, $4, $5, $6)", [o.email ?? false, o.sms ?? false, o.kakao ?? false, o.emails ?? [], o.phones ?? [], o.rev]));
const outbox = (ref: string) => db.query<{ channel: string; recipient: string; status: string; summary: string; attempts: number }>("select channel, recipient, status, summary, attempts from app.notify_outbox where ref_code = $1 order by channel, recipient", [ref]).then((r) => r.rows);

beforeAll(async () => {
  db = await createDb();
  key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
  adminId = (await seedOwner(db, "nt-admin@example.test")).userId;
  ownerId = (await seedOwner(db, "nt-owner@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
}, 60_000);

describe("권한", () => {
  it("관리자 RPC 는 정의자·익명 불가, 서버 RPC 는 익명도 부르지만 서명이 있어야 한다", async () => {
    const props = (sig: string) =>
      one<{ definer: boolean; cfg: string[]; anon: boolean; auth: boolean }>(
        db,
        `select p.prosecdef as definer, p.proconfig as cfg, has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
                has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth from pg_proc p where p.oid = to_regprocedure($1)`,
        [sig],
      );
    for (const sig of ["public.admin_get_notify_settings()", "public.admin_set_notify_settings(boolean, boolean, boolean, text[], text[], integer)", "public.admin_list_notify_outbox(integer)", "public.admin_retry_notify(uuid)"]) {
      expect([sig, await props(sig)]).toEqual([sig, { definer: true, cfg: ['search_path=""'], anon: false, auth: true }]);
    }
    for (const sig of ["public.notify_claim(text[], integer, bigint, uuid, text)", "public.notify_report(uuid, boolean, text, bigint, uuid, text)"]) {
      expect([sig, await props(sig)]).toEqual([sig, { definer: true, cfg: ['search_path=""'], anon: true, auth: true }]);
    }
    await expectDbError(claim(["email"], 20, true), /BAD_SIGNATURE/);
    await expectDbError(asUser(db, ownerId, (tx) => tx.query("select public.admin_get_notify_settings()")), /FORBIDDEN/);
    await expectDbError(asUser(db, ownerId, (tx) => tx.query("select * from app.notify_outbox")), /permission denied/);
  });
});

describe("받는 사람 설정", () => {
  it("처음엔 모두 꺼짐 → 상담이 와도 대기열 없음", async () => {
    const ref = await submit();
    expect(await outbox(ref)).toEqual([]);
  });
  it("저장: 정리(소문자·중복 제거·숫자만), 형식·개수·켰는데 비었음 거절, 판 번호 CONFLICT", async () => {
    const s = await settings();
    await expectDbError(setSettings({ email: true, rev: s.revision }), /받는 이메일/);
    await expectDbError(setSettings({ sms: true, rev: s.revision }), /휴대전화 번호를 하나 이상/);
    await expectDbError(setSettings({ email: true, emails: ["not-mail"], rev: s.revision }), /이메일 형식/);
    await expectDbError(setSettings({ sms: true, phones: ["02-123-4567"], rev: s.revision }), /휴대전화 번호 형식/);
    await expectDbError(setSettings({ emails: ["a@x.kr", "b@x.kr", "c@x.kr", "d@x.kr", "e@x.kr", "f@x.kr"], rev: s.revision }), /5명까지/);
    await setSettings({ email: true, sms: true, kakao: true, emails: [" Boss@Example.test ", "boss@example.test"], phones: ["010-1234-5678", "01012345678"], rev: s.revision });
    const n = await settings();
    expect(n).toMatchObject({ revision: s.revision + 1, emailTo: ["boss@example.test"], phoneTo: ["01012345678"] });
    await expectDbError(setSettings({ rev: s.revision }), /CONFLICT/);
    const log = await one<{ rpc: string; params: Record<string, unknown> }>(db, "select rpc, params from public.admin_access_log where rpc = 'admin_set_notify_settings' order by seq desc limit 1");
    expect(log.params).toEqual({ email: true, sms: true, kakao: true, emails: 1, phones: 1 });
  });
});

describe("대기열·가져가기·결과", () => {
  it("상담 저장 → 켠 채널·받는 사람마다 한 줄, 내용은 참조 번호·서비스만(개인정보 없음)", async () => {
    const ref = await submit();
    const rows = await outbox(ref);
    expect(rows.map((r) => [r.channel, r.recipient, r.status])).toEqual([
      ["email", "boss@example.test", "pending"],
      ["kakao", "01012345678", "pending"],
      ["sms", "01012345678", "pending"],
    ]);
    expect(rows[0]!.summary).toBe("로고 제작, SNS 콘텐츠");
    const all = JSON.stringify(await db.query("select * from app.notify_outbox where ref_code = $1", [ref]).then((r) => r.rows));
    expect(all).not.toMatch(/알림담당|010-8500|알림에 나오면/);
  });
  it("키가 있는 채널만 가져간다(나머지는 대기), 가져간 건은 2분 동안 다시 안 나옴, 결과 적기", async () => {
    await db.query("delete from app.notify_outbox where status = 'pending' and ref_code not in (select ref_code from app.notify_outbox order by created_at desc limit 3)");
    const got = await claim(["email"]);
    expect(got.map((g) => g.channel)).toEqual(["email"]);
    expect(got[0]).toMatchObject({ attempts: 1, recipient: "boss@example.test" });
    expect(await claim(["email"])).toEqual([]);
    await report(got[0]!.id, true);
    const ref = got[0]!.ref_code;
    expect((await outbox(ref)).map((r) => [r.channel, r.status])).toEqual([
      ["email", "sent"],
      ["kakao", "pending"],
      ["sms", "pending"],
    ]);
  });
  it("실패는 3번까지 다시 가져가고 그 뒤엔 멈춘다, 관리자 다시 보내기로 처음부터", async () => {
    const [sms] = await claim(["sms"]);
    await report(sms!.id, false, "솔라피 오류(합성)");
    const again = await claim(["sms"]);
    expect(again.map((x) => x.attempts)).toEqual([2]);
    await report(again[0]!.id, false, "x");
    const third = await claim(["sms"]);
    await report(third[0]!.id, false, "x");
    expect(await claim(["sms"])).toEqual([]);
    const list = await asUser(db, adminId, (tx) => tx.query<{ id: string; status: string; attempts: number; can_retry: boolean; last_error: string }>("select * from public.admin_list_notify_outbox(10)")).then((r) => r.rows);
    const row = list.find((x) => x.id === sms!.id)!;
    expect(row).toMatchObject({ status: "failed", attempts: 3, can_retry: true, last_error: "x" });
    const before = await one<{ c: string }>(db, "select created_at::text as c from app.notify_outbox where id = $1", [sms!.id]);
    await asUser(db, adminId, (tx) => tx.query("select public.admin_retry_notify($1)", [sms!.id]));
    // 처음 대기열 시각은 그대로, 다시 보낸 시각만 따로(QA-ADM-A3-NOTIFY-01 O2)
    const after = await one<{ c: string; r: string | null }>(db, "select created_at::text as c, retried_at::text as r from app.notify_outbox where id = $1", [sms!.id]);
    expect(after.c).toBe(before.c);
    expect(after.r).not.toBeNull();
    expect((await claim(["sms"])).map((x) => [x.id, x.attempts])).toEqual([[sms!.id, 1]]);
    await expectDbError(asUser(db, adminId, (tx) => tx.query("select public.admin_retry_notify($1)", [randomUUID()])), /NOT_FOUND/);
  });
  it("같은 서명을 두 번 쓰면 거절(일회용 번호), 오래된 서명 거절", async () => {
    const at = Date.now();
    const nonce = randomUUID();
    const sig = sign(`notify_claim|${at}|${nonce}|email|20`);
    await asUser(db, null, (tx) => tx.query("select * from public.notify_claim($1, 20, $2, $3, $4)", [["email"], at, nonce, sig]));
    await expectDbError(asUser(db, null, (tx) => tx.query("select * from public.notify_claim($1, 20, $2, $3, $4)", [["email"], at, nonce, sig])), /이미 쓴 요청/);
    const old = Date.now() - 600_000;
    const n2 = randomUUID();
    await expectDbError(asUser(db, null, (tx) => tx.query("select * from public.notify_claim($1, 20, $2, $3, $4)", [["email"], old, n2, sign(`notify_claim|${old}|${n2}|email|20`)])), /너무 오래/);
  });
  it("상담을 지우면 알림 줄은 남되 상담 연결만 끊긴다(참조 번호로 기록 유지)", async () => {
    const ref = await submit();
    const { id } = await one<{ id: string }>(db, "select id from public.public_inquiries where ref_code = $1", [ref]);
    await asUser(db, adminId, (tx) => tx.query("select * from public.admin_delete_public_inquiry($1)", [id]));
    const left = await db.query<{ inquiry_id: string | null }>("select inquiry_id from app.notify_outbox where ref_code = $1", [ref]);
    expect(left.rows.length).toBe(3);
    expect(left.rows.every((r) => r.inquiry_id === null)).toBe(true);
  });
});

const ROLLBACK = join(import.meta.dirname, "..", "..", "..", "..", "..", "Plan", "Claude-Backend-20261130", "ADM-A3-INQUIRY-NOTIFY", "rollback_20261130012000.sql");
describe.skipIf(!(() => { try { readFileSync(ROLLBACK); return true; } catch { return false; } })())("되돌림", () => {
  it("표·트리거·함수가 사라지고 상담 접수는 그대로 된다", async () => {
    await db.exec(readFileSync(ROLLBACK, "utf8").replace(/^delete from supabase_migrations.*$/m, ""));
    expect((await one<{ t: string | null }>(db, "select to_regclass('app.notify_outbox')::text as t")).t).toBeNull();
    expect((await one<{ n: number }>(db, "select count(*)::int as n from pg_trigger where tgname = 'public_inquiries_notify'")).n).toBe(0);
    expect(await submit()).toMatch(/^ND-/);
  });
});
