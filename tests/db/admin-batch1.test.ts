// ADMIN-BATCH1-BACKEND-01 (20261129001000): 관리자 1차 묶음 — 접수 켜기·끄기, 가입 허용 명단, 운영 상태판, 전화번호 일괄 삭제(합성 데이터)
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({}) }));
import { createHmac } from "node:crypto";
import { PUBLIC_INQUIRY_CONSENT_VERSION } from "@/features/public-inquiries/contract";
import { clientHashOf, signPublicInquiry } from "@/features/public-inquiries/server";
import { asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

let db: Db;
let key: string;
let adminId: string;
let ownerId: string;
beforeAll(async () => {
  db = await createDb();
  key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
  adminId = (await seedOwner(db, "ab1-admin@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성 관리자')", [adminId]);
  ownerId = (await seedOwner(db, "ab1-owner@example.test")).userId;
}, 60_000);

let seq = 0;
async function submit(phone = `010-8200-${String(++seq).padStart(4, "0")}`) {
  const s = ++seq;
  const payload = JSON.stringify({
    company_name: "일괄 합성 상회", contact_name: "합성담당", phone, services: ["로고 제작"], other_service: "",
    message: "기록에 남으면 안 되는 요청 내용", reference_url: "", desired_timeline: "", budget_range: "",
    privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION,
  });
  const client = clientHashOf(key, `198.51.100.${s}`);
  const at = Date.now();
  const nonce = randomUUID();
  const r = await asUser(db, null, (tx) =>
    one<{ ref_code: string }>(tx, "select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, client, at, nonce, signPublicInquiry(key, at, nonce, client, payload)]),
  );
  const { id } = await one<{ id: string }>(db, "select id from public.public_inquiries where ref_code = $1", [r.ref_code]);
  return { id, ref: r.ref_code };
}
const logsOf = async (rpc: string) =>
  (await db.query<{ params: Record<string, unknown>; row_count: number }>(
    "select params, row_count from public.admin_access_log where admin_id = $1 and rpc = $2 order by seq",
    [adminId, rpc],
  )).rows;
const fnProps = (sig: string) =>
  one<{ definer: boolean; cfg: string[]; anon: boolean; auth: boolean }>(
    db,
    `select p.prosecdef as definer, p.proconfig as cfg,
            has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
            has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth
       from pg_proc p where p.oid = to_regprocedure($1)`,
    [sig],
  );

describe("권한", () => {
  const adminFns = [
    "public.admin_get_inquiry_intake()",
    "public.admin_set_inquiry_intake(boolean, text, text, text, integer)",
    "public.admin_add_signup_allowlist(text, text)",
    "public.admin_remove_signup_allowlist(text)",
    "public.admin_ops_status()",
    "public.admin_find_public_inquiries_by_phone(text)",
    "public.admin_delete_public_inquiries_by_phone(text, uuid[], text)",
  ];
  it.each(adminFns)("%s: 정의자·search_path 고정, 익명 실행 불가, 로그인만", async (sig) => {
    expect(await fnProps(sig)).toEqual({ definer: true, cfg: ['search_path=""'], anon: false, auth: true });
  });
  it("공개 접수 상태는 익명도 읽는다", async () => {
    expect(await fnProps("public.public_inquiry_intake_status()")).toEqual({ definer: true, cfg: ['search_path=""'], anon: true, auth: true });
  });
  it("도우미·트리거 함수와 설정 표는 일반 역할이 직접 쓸 수 없다", async () => {
    for (const sig of ["app.public_inquiry_intake_guard()", "app.normalize_signup_email(text)", "app.inquiry_phone_digits(text)"]) {
      const p = await fnProps(sig);
      expect([sig, p.anon, p.auth]).toEqual([sig, false, false]);
    }
    await expectDbError(asUser(db, ownerId, (tx) => tx.query("update app.public_inquiry_settings set intake_enabled = false")), /permission denied/);
    await expectDbError(asUser(db, null, (tx) => tx.query("select * from app.public_inquiry_settings")), /permission denied/);
  });
  it("일반 로그인은 관리자 RPC 모두 FORBIDDEN", async () => {
    const calls = [
      "select * from public.admin_get_inquiry_intake()",
      "select * from public.admin_set_inquiry_intake(false, null, '02-123-4567', null, 1)",
      "select * from public.admin_add_signup_allowlist('x@example.test')",
      "select * from public.admin_remove_signup_allowlist('ab1-owner@example.test')",
      "select public.admin_ops_status()",
      "select * from public.admin_find_public_inquiries_by_phone('01082000001')",
      "select * from public.admin_delete_public_inquiries_by_phone('01082000001', array[gen_random_uuid()])",
    ];
    for (const sql of calls) await expectDbError(asUser(db, ownerId, (tx) => tx.query(sql)), /FORBIDDEN/);
  });
});

describe("ADM-A4 상담 접수 켜기·끄기", () => {
  const get = () => asUser(db, adminId, (tx) => one<{ intake_enabled: boolean; revision: number; fallback_phone: string | null; fallback_email: string | null; paused_message: string | null }>(tx, "select * from public.admin_get_inquiry_intake()"));
  const set = (enabled: boolean, msg: string | null, phone: string | null, email: string | null, rev: number | null) =>
    asUser(db, adminId, (tx) => one<{ revision: number }>(tx, "select * from public.admin_set_inquiry_intake($1, $2, $3, $4, $5)", [enabled, msg, phone, email, rev]));

  it("기본은 켜짐, 익명 상태 조회가 같은 값을 본다", async () => {
    const s = await get();
    expect(s).toMatchObject({ intake_enabled: true, revision: 1, fallback_phone: null, fallback_email: null });
    const pub = await asUser(db, null, (tx) => one(tx, "select * from public.public_inquiry_intake_status()"));
    expect(pub).toEqual({ intake_enabled: true, paused_message: null, fallback_phone: null, fallback_email: null });
  });

  it("끌 때 대체 연락처가 없으면 VALIDATION, 형식 오류도 VALIDATION", async () => {
    await expectDbError(set(false, null, null, null, 1), /VALIDATION: fallback:/);
    await expectDbError(set(false, null, "  ", "", 1), /VALIDATION: fallback:/);
    await expectDbError(set(false, null, "abc", null, 1), /VALIDATION: fallback_phone:/);
    await expectDbError(set(false, null, "123", null, 1), /VALIDATION: fallback_phone:/);
    await expectDbError(set(false, null, null, "a@b", 1), /VALIDATION: fallback_email:/);
    await expectDbError(set(false, "가".repeat(201), "02-123-4567", null, 1), /VALIDATION: paused_message:/);
    expect((await get()).revision).toBe(1);
  });

  it("끄면 접수가 INTAKE_CLOSED 로 막히고 행이 생기지 않는다. 다시 켜면 받는다", async () => {
    const before = (await one<{ n: number }>(db, "select count(*)::int as n from public.public_inquiries")).n;
    const r = await set(false, " 12월 휴무입니다 ", " 02-123-4567 ", " Hello@Example.COM ", 1);
    expect(r.revision).toBe(2);
    const pub = await asUser(db, null, (tx) => one(tx, "select * from public.public_inquiry_intake_status()"));
    expect(pub).toEqual({ intake_enabled: false, paused_message: "12월 휴무입니다", fallback_phone: "02-123-4567", fallback_email: "hello@example.com" });
    await expectDbError(submit(), /INTAKE_CLOSED/);
    expect((await one<{ n: number }>(db, "select count(*)::int as n from public.public_inquiries")).n).toBe(before);
    // 다시 켜기(연락처 없이도 켤 수 있다)
    expect((await set(true, null, null, null, 2)).revision).toBe(3);
    await submit();
    expect((await one<{ n: number }>(db, "select count(*)::int as n from public.public_inquiries")).n).toBe(before + 1);
  });

  it("화면이 본 revision 과 다르면 CONFLICT, 값은 그대로", async () => {
    await expectDbError(set(false, null, "02-123-4567", null, 1), /CONFLICT/);
    await expectDbError(set(false, null, "02-123-4567", null, null), /CONFLICT/);
    expect(await get()).toMatchObject({ intake_enabled: true, revision: 3 });
  });

  it("기록에는 켜짐 여부·있음 표시만, 연락처·문구 원문은 없다", async () => {
    const l = await logsOf("admin_set_inquiry_intake");
    expect(l).toHaveLength(2);
    expect(l[0]!.params).toEqual({ action: "inquiry_intake_set", from_enabled: true, to_enabled: false, has_message: true, has_phone: true, has_email: true });
    expect(JSON.stringify(l)).not.toMatch(/123-4567|example\.com|휴무/);
  });
});

describe("ADM-B1 가입 허용 명단", () => {
  const add = (email: string, note?: string | null) =>
    asUser(db, adminId, (tx) => one<{ email: string; added: boolean; signed_up: boolean }>(tx, "select * from public.admin_add_signup_allowlist($1, $2)", [email, note ?? null]));
  const remove = (email: string) => asUser(db, adminId, (tx) => one<{ email: string; signed_up: boolean }>(tx, "select * from public.admin_remove_signup_allowlist($1)", [email]));
  const inList = async (e: string) => (await one<{ n: number }>(db, "select count(*)::int as n from public.signup_allowlist where email = $1", [e])).n === 1;

  it("추가: 소문자·앞뒤 공백 정리, 두 번째는 added=false, 대기 명단에 보인다", async () => {
    expect(await add("  New.Person@Example.TEST ", "  소개 받음 ")).toEqual({ email: "new.person@example.test", added: true, signed_up: false });
    expect(await add("new.person@example.test", "다른 메모")).toEqual({ email: "new.person@example.test", added: false, signed_up: false });
    expect((await one<{ note: string }>(db, "select note from public.signup_allowlist where email = 'new.person@example.test'")).note).toBe("소개 받음");
    const pending = await asUser(db, adminId, (tx) => tx.query<{ email: string }>("select * from public.admin_list_pending_allowlist()"));
    expect(pending.rows.map((r) => r.email)).toContain("new.person@example.test");
  });

  it("형식이 틀리면 VALIDATION, 메모 200자 초과도 VALIDATION", async () => {
    for (const bad of ["", "   ", "no-at", "a@b", "two@@x.com", "a b@x.com", "a@x.com,b@y.com", `${"a".repeat(250)}@x.com`]) {
      await expectDbError(add(bad), /VALIDATION: email:/);
    }
    await expectDbError(add("ok@example.test", "가".repeat(201)), /VALIDATION: note:/);
    expect(await inList("ok@example.test")).toBe(false);
  });

  it("추가한 이메일은 실제로 가입할 수 있고, 지우면 새 가입이 막힌다", async () => {
    await add("join@example.test");
    await db.query("insert into auth.users (email) values ('join@example.test')");
    await add("blocked@example.test");
    expect(await remove("blocked@example.test")).toEqual({ email: "blocked@example.test", signed_up: false });
    await expectDbError(db.query("insert into auth.users (email) values ('blocked@example.test')"), /SIGNUP_NOT_ALLOWED/);
  });

  it("이미 가입한 계정을 지우면 signed_up=true 로 알려 주고 계정은 남는다. 없는 이메일은 NOT_FOUND", async () => {
    expect(await remove("JOIN@example.test")).toEqual({ email: "join@example.test", signed_up: true });
    expect((await one<{ n: number }>(db, "select count(*)::int as n from auth.users where email = 'join@example.test'")).n).toBe(1);
    await expectDbError(remove("join@example.test"), /NOT_FOUND/);
  });

  it("기록에는 가린 이메일만", async () => {
    const all = [...(await logsOf("admin_add_signup_allowlist")), ...(await logsOf("admin_remove_signup_allowlist"))];
    expect(all.length).toBeGreaterThanOrEqual(5);
    expect(JSON.stringify(all)).not.toMatch(/new\.person@|join@|blocked@/);
    expect(all[0]!.params).toEqual({ action: "signup_allowlist_add", email: "n***@example.test", added: true });
    expect(all[0]!.row_count).toBe(1);
    expect(all[1]!.row_count).toBe(0);
  });
});

// eslint 규칙(any 금지) 때문에 시험에서 읽는 칸만 적는다
type OpsRaw = Record<string, unknown> & { accounts: { admins: number; users: number } };

describe("ADM-C1 운영 상태판", () => {
  it("값 묶음: 스키마가 없는 곳은 null·installed=false, 서명 키는 있음과 지문만", async () => {
    const s = (await asUser(db, adminId, (tx) => one<{ s: OpsRaw }>(tx, "select public.admin_ops_status() as s"))).s;
    expect(s.migrations).toBeNull();
    expect(s.schedule_runner).toEqual({ installed: false });
    expect(s.schedules).toEqual({ waiting: 0, overdue_10min: 0, due: 0 });
    const fp = createHmac("sha256", key).update("ops_status_fingerprint", "utf8").digest("hex").slice(0, 12);
    expect(s.inquiry_signing).toEqual({ db_key_present: true, fingerprint: fp });
    expect(JSON.stringify(s)).not.toContain(key);
    expect(s.inquiry_intake).toMatchObject({ enabled: true, has_fallback: false });
    const total = (await one<{ n: number }>(db, "select count(*)::int as n from public.public_inquiries")).n;
    expect(s.public_inquiries).toMatchObject({ total });
    expect(s.accounts.admins).toBe(1);
    expect(s.accounts.users).toBeGreaterThanOrEqual(3);
    expect((await logsOf("admin_ops_status")).length).toBe(1);
  });

  it("migration 기록 표가 있으면 개수·최신 번호를 읽는다", async () => {
    await db.exec("create schema supabase_migrations; create table supabase_migrations.schema_migrations (version text primary key); insert into supabase_migrations.schema_migrations values ('20261124009000'), ('20261129001000');");
    const s = (await asUser(db, adminId, (tx) => one<{ s: OpsRaw }>(tx, "select public.admin_ops_status() as s"))).s;
    expect(s.migrations).toEqual({ count: 2, latest: "20261129001000" });
    await db.exec("drop schema supabase_migrations cascade");
  });
});

describe("ADM-F1 전화번호 일괄 삭제", () => {
  const find = (phone: string) =>
    asUser(db, adminId, async (tx) => (await tx.query<{ id: string; ref_code: string }>("select * from public.admin_find_public_inquiries_by_phone($1)", [phone])).rows);
  const delAll = (phone: string, ids: string[], reason?: string | null) =>
    asUser(db, adminId, async (tx) => (await tx.query<{ id: string; ref_code: string }>("select * from public.admin_delete_public_inquiries_by_phone($1, $2::uuid[], $3)", [phone, ids, reason ?? null])).rows);

  it("형식 오류는 VALIDATION", async () => {
    await expectDbError(find("123"), /VALIDATION: phone:/);
    await expectDbError(find("abc"), /VALIDATION: phone:/);
    await expectDbError(delAll("01012345678", []), /VALIDATION: ids:/);
  });

  it("번호 표기(하이픈·공백)가 달라도 같은 사람의 상담을 모두 찾고, 본 목록 그대로 한 번에 지운다", async () => {
    const a = await submit("010-7777-1234");
    const b = await submit("010 7777 1234");
    const other = await submit("010-7777-9999");
    const found = await find("01077771234");
    expect(found.map((r) => r.id).sort()).toEqual([a.id, b.id].sort());
    const gone = await delAll("010-7777-1234", found.map((r) => r.id), "  본인 삭제 요청 ");
    expect(gone.map((r) => r.ref_code).sort()).toEqual([a.ref, b.ref].sort());
    expect(await find("01077771234")).toEqual([]);
    expect((await one<{ n: number }>(db, "select count(*)::int as n from public.public_inquiries where id = $1", [other.id])).n).toBe(1);
    const l = await logsOf("admin_delete_public_inquiries_by_phone");
    expect(l.at(-1)).toEqual({ params: { action: "public_inquiry_delete_by_phone", ref_codes: [a.ref, b.ref].sort(), count: 2, reason: "본인 삭제 요청" }, row_count: 2 });
    const all = JSON.stringify([...l, ...(await logsOf("admin_find_public_inquiries_by_phone"))]);
    expect(all).not.toMatch(/7777|합성담당|요청 내용/);
  });

  it("그사이 새 상담이 들어오거나 목록에 없는 id 가 섞이면 CONFLICT, 아무것도 지우지 않는다", async () => {
    const a = await submit("010-6666-1234");
    const seen = (await find("01066661234")).map((r) => r.id);
    const late = await submit("010-6666-1234");
    await expectDbError(delAll("01066661234", seen), /CONFLICT/);
    expect((await find("01066661234")).length).toBe(2);
    // 다른 번호의 상담 id 를 끼워 넣어도 CONFLICT(남의 상담을 지우지 않는다)
    const x = await submit("010-5555-0000");
    await expectDbError(delAll("01066661234", [a.id, late.id, x.id]), /CONFLICT/);
    expect((await find("01055550000")).length).toBe(1);
    expect((await delAll("01066661234", [late.id, a.id, a.id])).length).toBe(2);
  });

  it("사유 200자 초과는 VALIDATION", async () => {
    const a = await submit("010-4444-1234");
    await expectDbError(delAll("01044441234", [a.id], "가".repeat(201)), /VALIDATION: reason:/);
    expect((await find("01044441234")).length).toBe(1);
  });
});
