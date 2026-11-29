// ADM-A1 (20261130001000): 공개 상담 메모·다음 연락일(합성 데이터)
import { randomUUID } from "node:crypto";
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
let admin2Id: string;
let ownerId: string;
let today: string;
beforeAll(async () => {
  db = await createDb();
  key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
  adminId = (await seedOwner(db, "an-admin@example.test")).userId;
  admin2Id = (await seedOwner(db, "an-admin2@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성 관리자'), ($2, '합성 관리자 2')", [adminId, admin2Id]);
  ownerId = (await seedOwner(db, "an-owner@example.test")).userId;
  today = (await one<{ d: string }>(db, "select app.kst_today()::text as d")).d;
}, 60_000);

let seq = 0;
async function submit() {
  const s = ++seq;
  const payload = JSON.stringify({
    company_name: "메모 합성 상회", contact_name: "합성담당", phone: `010-8300-${String(s).padStart(4, "0")}`, services: ["로고 제작"], other_service: "",
    message: "합성 요청 내용", reference_url: "", desired_timeline: "", budget_range: "",
    privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION,
  });
  const client = clientHashOf(key, `203.0.113.${s}`);
  const at = Date.now();
  const nonce = randomUUID();
  const r = await asUser(db, null, (tx) =>
    one<{ ref_code: string }>(tx, "select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, client, at, nonce, signPublicInquiry(key, at, nonce, client, payload)]),
  );
  return (await one<{ id: string }>(db, "select id from public.public_inquiries where ref_code = $1", [r.ref_code])).id;
}
const asA = <T>(fn: Parameters<typeof asUser<T>>[2]) => asUser(db, adminId, fn);
const asA2 = <T>(fn: Parameters<typeof asUser<T>>[2]) => asUser(db, admin2Id, fn);
const addDays = (d: string, n: number) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
type Followup = { nextContactOn: string | null; notes: Array<{ id: string; body: string; createdAt: string; authorEmail: string }> };
const followup = (id: string) => asA((tx) => one<{ r: Followup }>(tx, "select public.admin_public_inquiry_followup($1) as r", [id])).then((x) => x.r);
const addNote = (id: string, body: string, as = asA) => as((tx) => one<{ id: string }>(tx, "select * from public.admin_add_public_inquiry_note($1, $2)", [id, body]));
const setNext = (id: string, d: string | null, expected: string | null, as = asA) =>
  as((tx) => one<{ next_contact_on: string | null }>(tx, "select next_contact_on::text from public.admin_set_public_inquiry_next_contact($1, $2, $3)", [id, d, expected]));
const due = () => asA((tx) => tx.query<{ id: string; next_contact_on: string; note_count: number; status: string }>("select id, next_contact_on::text, note_count, status from public.admin_list_public_inquiries_due()")).then((r) => r.rows);
const lastLog = () => one<{ rpc: string; params: Record<string, unknown>; row_count: number }>(db, "select rpc, params, row_count from public.admin_access_log order by seq desc limit 1");
const fnProps = (sig: string) =>
  one<{ definer: boolean; cfg: string[]; anon: boolean; auth: boolean }>(
    db,
    `select p.prosecdef as definer, p.proconfig as cfg,
            has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
            has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth
       from pg_proc p where p.oid = to_regprocedure($1)`,
    [sig],
  );

const ADMIN_FNS = [
  "public.admin_public_inquiry_followup(uuid)",
  "public.admin_add_public_inquiry_note(uuid, text)",
  "public.admin_set_public_inquiry_next_contact(uuid, date, date)",
  "public.admin_list_public_inquiries_due(integer)",
  "public.admin_delete_public_inquiry_note(uuid)",
];

describe("권한", () => {
  it.each(ADMIN_FNS)("%s: 정의자·search_path 고정, 익명 실행 불가, 로그인만", async (sig) => {
    expect(await fnProps(sig)).toEqual({ definer: true, cfg: ['search_path=""'], anon: false, auth: true });
  });
  it("표·도우미는 일반 역할이 직접 쓸 수 없다", async () => {
    for (const sig of ["app.kst_today()", "app.public_inquiry_note_immutable()"]) {
      const p = await fnProps(sig);
      expect([sig, p.anon, p.auth]).toEqual([sig, false, false]);
    }
    for (const t of ["app.public_inquiry_notes", "app.public_inquiry_followups"]) {
      await expectDbError(asUser(db, ownerId, (tx) => tx.query(`select * from ${t}`)), /permission denied/);
      await expectDbError(asA((tx) => tx.query(`select * from ${t}`)), /permission denied/);
    }
  });
  it("일반 로그인은 모두 FORBIDDEN, 익명은 실행 권한 없음", async () => {
    const id = await submit();
    const calls: [string, unknown[]][] = [
      ["select public.admin_public_inquiry_followup($1)", [id]],
      ["select * from public.admin_add_public_inquiry_note($1, '메모')", [id]],
      ["select * from public.admin_set_public_inquiry_next_contact($1, $2, null)", [id, today]],
      ["select * from public.admin_list_public_inquiries_due()", []],
      ["select * from public.admin_delete_public_inquiry_note($1)", [randomUUID()]],
    ];
    for (const [sql, args] of calls) {
      await expectDbError(asUser(db, ownerId, (tx) => tx.query(sql, args)), /FORBIDDEN/);
      await expectDbError(asUser(db, null, (tx) => tx.query(sql, args)), /permission denied/);
    }
    expect((await followup(id)).notes).toEqual([]);
  });
});

describe("메모", () => {
  it("더하면 최신 순으로 보이고 작성자 이메일이 붙는다. 기록에는 글자 수만", async () => {
    const id = await submit();
    await addNote(id, "  첫 통화: 다음 주 견적  ");
    expect(await lastLog()).toEqual({ rpc: "admin_add_public_inquiry_note", params: { id, length: 13 }, row_count: 1 });
    await addNote(id, "둘째 메모", asA2);
    const f = await followup(id);
    expect(f.notes.map((n) => [n.body, n.authorEmail])).toEqual([
      ["둘째 메모", "an-admin2@example.test"],
      ["첫 통화: 다음 주 견적", "an-admin@example.test"],
    ]);
    expect(f.nextContactOn).toBeNull();
    const log = await lastLog();
    expect(log).toEqual({ rpc: "admin_public_inquiry_followup", params: { id }, row_count: 2 });
    expect(JSON.stringify(log)).not.toContain("견적");
  });
  it("빈 메모·1000자 초과·없는 상담은 거절", async () => {
    const id = await submit();
    await expectDbError(addNote(id, "   "), /메모 내용을 입력/);
    await expectDbError(addNote(id, "가".repeat(1001)), /1000자 이하/);
    await addNote(id, "가".repeat(1000));
    await expectDbError(addNote(randomUUID(), "메모"), /NOT_FOUND/);
    await expectDbError(followup(randomUUID()), /NOT_FOUND/);
  });
  it("줄바꿈 CRLF·CR 은 LF 로 저장하고 한 글자로 센다(QA-ADM-A1-NOTES-01 D1)", async () => {
    const id = await submit();
    await addNote(id, `${"가".repeat(998)}\r\n나`);
    await addNote(id, "첫 줄\r둘째 줄");
    const bodies = (await followup(id)).notes.map((n) => n.body);
    expect(bodies).toEqual(["첫 줄\n둘째 줄", `${"가".repeat(998)}\n나`]);
    expect(bodies.some((b) => b.includes("\r"))).toBe(false);
  });
  it("관리자 RPC 로 지우면 사라지고 기록에는 id·글자 수만, 다시 지우면 NOT_FOUND, 일반 로그인은 FORBIDDEN", async () => {
    const id = await submit();
    const keep = await addNote(id, "남길 메모");
    const gone = await addNote(id, "지울 비밀 메모");
    await expectDbError(asUser(db, ownerId, (tx) => tx.query("select * from public.admin_delete_public_inquiry_note($1)", [gone.id])), /FORBIDDEN/);
    const r = await asA2((tx) => one<{ id: string; inquiry_id: string }>(tx, "select * from public.admin_delete_public_inquiry_note($1)", [gone.id]));
    expect(r).toEqual({ id: gone.id, inquiry_id: id });
    const log = await lastLog();
    expect(log).toEqual({ rpc: "admin_delete_public_inquiry_note", params: { id, note_id: gone.id, length: 8 }, row_count: 1 });
    expect(JSON.stringify(log)).not.toContain("비밀");
    expect((await followup(id)).notes.map((n) => n.id)).toEqual([keep.id]);
    await expectDbError(asA((tx) => tx.query("select * from public.admin_delete_public_inquiry_note($1)", [gone.id])), /NOT_FOUND/);
    // RPC 가 켠 삭제 허용은 그 안에서만: 같은 트랜잭션에서 이어서 직접 지우려 해도 막힌다
    const tmp = await addNote(id, "임시");
    await expectDbError(
      asA(async (tx) => {
        await tx.query("select * from public.admin_delete_public_inquiry_note($1)", [tmp.id]);
        await tx.query("reset role");
        await tx.query("delete from app.public_inquiry_notes where id = $1", [keep.id]);
      }),
      /IMMUTABLE_ROW/,
    );
    expect((await followup(id)).notes.map((n) => n.id)).toContain(keep.id);
  });
  it("고치기·직접 지우기·비우기는 막힌다(관리 역할로도)", async () => {
    const id = await submit();
    await addNote(id, "지우면 안 되는 메모");
    await expectDbError(db.query("update app.public_inquiry_notes set body = 'x' where inquiry_id = $1", [id]), /IMMUTABLE_ROW/);
    await expectDbError(db.query("delete from app.public_inquiry_notes where inquiry_id = $1", [id]), /IMMUTABLE_ROW/);
    await expectDbError(db.query("truncate app.public_inquiry_notes"), /IMMUTABLE_ROW/);
    expect((await followup(id)).notes).toHaveLength(1);
  });
  it("상담을 지우면(건별·전화번호 일괄) 메모와 연락일도 함께 지워진다", async () => {
    const a = await submit();
    await addNote(a, "파기 대상");
    await setNext(a, today, null);
    await asA((tx) => tx.query("select * from public.admin_delete_public_inquiry($1)", [a]));
    const b = await submit();
    await addNote(b, "파기 대상 2");
    await setNext(b, today, null);
    const phone = (await one<{ p: string }>(db, "select phone as p from public.public_inquiries where id = $1", [b])).p;
    await asA((tx) => tx.query("select * from public.admin_delete_public_inquiries_by_phone($1, $2)", [phone, [b]]));
    for (const t of ["app.public_inquiry_notes", "app.public_inquiry_followups"]) {
      expect((await one<{ n: number }>(db, `select count(*)::int as n from ${t} where inquiry_id = any($1)`, [[a, b]])).n).toBe(0);
    }
  });
});

describe("다음 연락일", () => {
  it("정하기·바꾸기·지우기, 화면이 본 값과 다르면 CONFLICT", async () => {
    const id = await submit();
    expect((await setNext(id, addDays(today, 3), null)).next_contact_on).toBe(addDays(today, 3));
    expect(await lastLog()).toEqual({ rpc: "admin_set_public_inquiry_next_contact", params: { id, from: null, to: addDays(today, 3) }, row_count: 1 });
    expect((await followup(id)).nextContactOn).toBe(addDays(today, 3));
    // 다른 관리자가 옛 값(null)을 보고 쓰면 거절
    await expectDbError(setNext(id, today, null, asA2), /CONFLICT/);
    await setNext(id, today, addDays(today, 3), asA2);
    expect((await followup(id)).nextContactOn).toBe(today);
    await setNext(id, null, today);
    expect((await followup(id)).nextContactOn).toBeNull();
    // 이미 없는데 옛 값을 보고 지우려 하면 거절
    await expectDbError(setNext(id, null, today), /CONFLICT/);
  });
  it("어제·2년 넘는 날짜·없는 상담은 거절", async () => {
    const id = await submit();
    await expectDbError(setNext(id, addDays(today, -1), null), /오늘부터 2년/);
    await expectDbError(setNext(id, addDays(today, 731), null), /오늘부터 2년/);
    await setNext(id, addDays(today, 730), null);
    await expectDbError(setNext(randomUUID(), today, null), /NOT_FOUND/);
  });
});

describe("오늘 연락할 상담", () => {
  it("연락일이 오늘 이전·오늘이고 종료가 아닌 건만, 이른 날짜 순, 메모 수 포함", async () => {
    const before = new Set((await due()).map((r) => r.id));
    const past = await submit();
    const now = await submit();
    const later = await submit();
    const closed = await submit();
    await setNext(now, today, null);
    await setNext(later, addDays(today, 1), null);
    await setNext(closed, today, null);
    await asA((tx) => tx.query("select * from public.admin_set_public_inquiry_status($1, 'closed', 'new')", [closed]));
    // 지난 날짜는 RPC 로 못 넣으니(어제 거절) 직접 당겨 둔다 = 연락일이 지난 건
    await setNext(past, today, null);
    await db.query("update app.public_inquiry_followups set next_contact_on = next_contact_on - 2 where inquiry_id = $1", [past]);
    await addNote(past, "지난 연락");
    const rows = (await due()).filter((r) => !before.has(r.id));
    expect(rows.map((r) => [r.id, r.note_count])).toEqual([
      [past, 1],
      [now, 0],
    ]);
    expect(rows[0].next_contact_on).toBe(addDays(today, -2));
    expect(await lastLog()).toMatchObject({ rpc: "admin_list_public_inquiries_due", params: { limit: 100, today } });
  });
});
