// CLIENT-PROGRESS-01 관리자 화면 1안 보강(20261201006000): 검색·숨긴 것 보기·숨김 해제·이력 담당자·탭 배지 건수
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({}) }));
import { PUBLIC_INQUIRY_CONSENT_VERSION } from "@/features/public-inquiries/contract";
import { clientHashOf, signPublicInquiry } from "@/features/public-inquiries/server";
import { asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

type J = Record<string, unknown>;
type P = { id: string; title: string; stage: string; revision: number };
let db: Db;
let key: string;
let adminId: string;
let ownerId: string;
let seq = 0;

async function submit(company: string, services = ["홈페이지 제작"]) {
  const s = ++seq;
  const payload = JSON.stringify({
    company_name: company, contact_name: "최합성", phone: `010-6200-${String(3000 + s)}`, services, other_service: "",
    message: "내용", reference_url: "", desired_timeline: "", budget_range: "", privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION,
  });
  const client = clientHashOf(key, `198.18.3.${s}`);
  const at = Date.now();
  const nonce = randomUUID();
  const r = await asUser(db, null, (tx) => one<{ ref_code: string }>(tx, "select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, client, at, nonce, signPublicInquiry(key, at, nonce, client, payload)]));
  const { id } = await one<{ id: string }>(db, "select id from public.public_inquiries where ref_code = $1", [r.ref_code]);
  return { id, ref: r.ref_code };
}
const admin = <T = J>(sql: string, params: unknown[] = [], uid = adminId) => asUser(db, uid, (tx) => one<{ r: T }>(tx, `select ${sql} as r`, params)).then((x) => x.r);
const search = (q: string | null) => admin<{ items: P[] }>("public.admin_list_request_projects(null, null, null, 300, $1)", [q]).then((x) => x.items.map((i) => i.title).sort());
const lastLog = () => one<{ rpc: string; params: J }>(db, "select rpc, params from public.admin_access_log order by seq desc limit 1");

beforeAll(async () => {
  db = await createDb();
  key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
  adminId = (await seedOwner(db, "ui-admin@example.test")).userId;
  ownerId = (await seedOwner(db, "ui-owner@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
}, 60_000);

describe("목록 검색", () => {
  it("접수번호·회사명·프로젝트명 글자 포함(대소문자 무시), % _ 는 그대로 글자", async () => {
    const a = await submit("가나 디자인 Lab", ["로고 제작"]);
    await submit("다라 상회", ["음악 제작"]);
    await submit("100%_상점", ["앱 개발"]);
    expect(await search("디자인")).toEqual(["로고 제작"]);
    expect(await search("lab")).toEqual(["로고 제작"]);
    expect(await search(a.ref.toLowerCase())).toEqual(["로고 제작"]);
    expect(await search("음악")).toEqual(["음악 제작"]);
    expect(await search("%_")).toEqual(["앱 개발"]);
    expect(await search("%")).toEqual(["앱 개발"]);
    expect((await search(null)).length).toBe(3);
    await expectDbError(search("가".repeat(81)), /VALIDATION: query/);
  });
  it("검색어 원문은 열람 기록에 남기지 않는다(있음 여부만)", async () => {
    await search("다라");
    const l = await lastLog();
    expect(l.rpc).toBe("admin_list_request_projects");
    expect(l.params.has_query).toBe(true);
    expect(JSON.stringify(l.params)).not.toContain("다라");
  });
});

describe("목록 항목별 정체 표시", () => {
  it("진행 중이고 3일 넘게 그대로면 stale, 완료·진행 종료는 아님", async () => {
    const q = await submit("정체 상회", ["로고 제작", "음악 제작"]);
    const ps = (await admin<{ items: Array<P & { stale: boolean }> }>("public.admin_list_request_projects(null, null, $1)", [q.id])).items;
    await db.query("update app.request_projects set stage_changed_at = now() - interval '4 days' where inquiry_id = $1", [q.id]);
    await db.query("update app.request_projects set stage = 'completed' where id = $1", [ps[0]!.id]);
    const after = (await admin<{ items: Array<P & { stale: boolean }> }>("public.admin_list_request_projects(null, null, $1)", [q.id])).items;
    expect(after.map((x) => [x.id === ps[0]!.id ? "완료" : "진행", x.stale]).sort()).toEqual([["완료", false], ["진행", true]]);
  });
});

describe("상세: 숨긴 것 보기·숨김 해제·이력 담당자", () => {
  it("기본은 숨긴 것 제외 + 숨긴 개수, include_hidden 이면 숨김 표시와 함께", async () => {
    const q = await submit("숨김 상회");
    const [p] = (await admin<{ items: P[] }>("public.admin_list_request_projects(null, null, $1)", [q.id])).items;
    const it1 = await admin<{ id: string; revision: number }>("public.admin_save_request_project_item($1, null, $2, null)", [p!.id, { kind: "image", title: "숨길 자료", client_visible: true }]);
    await admin("public.admin_hide_request_project_record('item', $1, $2)", [it1.id, it1.revision]);
    const base = await admin<{ items: unknown[]; hidden_items: number }>("public.admin_get_request_project($1)", [p!.id]);
    expect([base.items.length, base.hidden_items]).toEqual([0, 1]);
    const all = await admin<{ items: Array<{ id: string; hidden: boolean; client_visible: boolean; revision: number }> }>("public.admin_get_request_project($1, true)", [p!.id]);
    expect(all.items).toMatchObject([{ id: it1.id, hidden: true, client_visible: false }]);
    // 숨김 해제: 다시 보이지만 고객 공개는 꺼진 채
    await expectDbError(admin("public.admin_unhide_request_project_record('item', $1, $2)", [it1.id, all.items[0]!.revision + 1]), /CONFLICT/);
    await admin("public.admin_unhide_request_project_record('item', $1, $2)", [it1.id, all.items[0]!.revision]);
    const after = await admin<{ items: Array<{ hidden: boolean; client_visible: boolean }>; hidden_items: number }>("public.admin_get_request_project($1)", [p!.id]);
    expect([after.items.length, after.hidden_items, after.items[0]!.client_visible]).toEqual([1, 0, false]);
    await expectDbError(admin("public.admin_unhide_request_project_record('item', $1, 1)", [it1.id]), /NOT_FOUND/);
    await expectDbError(admin("public.admin_unhide_request_project_record('item', $1, 1)", [it1.id], ownerId), /FORBIDDEN/);
  });
  it("단계 이력에 바꾼 관리자 이메일(접수 자동 기록은 없음)", async () => {
    const q = await submit("이력 상회");
    const [p] = (await admin<{ items: P[] }>("public.admin_list_request_projects(null, null, $1)", [q.id])).items;
    await admin("public.admin_set_request_project_stage($1, 'consulting', '통화함', $2)", [p!.id, p!.revision]);
    const d = await admin<{ stage_log: Array<{ to_stage: string; changed_by_email: string | null; note: string | null }> }>("public.admin_get_request_project($1)", [p!.id]);
    expect(d.stage_log.map((l) => [l.to_stage, l.changed_by_email])).toEqual([["received", null], ["consulting", "ui-admin@example.test"]]);
  });
});

describe("탭 배지 건수", () => {
  it("진행 중(완료·종료 제외) 수, 관리자만, 열람 기록 없음", async () => {
    const before = await admin<number>("public.admin_request_project_open_count()");
    const q = await submit("배지 상회", ["로고 제작", "음악 제작"]);
    expect(await admin<number>("public.admin_request_project_open_count()")).toBe(before + 2);
    const [p] = (await admin<{ items: P[] }>("public.admin_list_request_projects(null, null, $1)", [q.id])).items;
    await admin("public.admin_set_request_project_stage($1, 'stopped', null, $2)", [p!.id, p!.revision]);
    const logs = Number((await one<{ n: string }>(db, "select count(*) as n from public.admin_access_log")).n);
    expect(await admin<number>("public.admin_request_project_open_count()")).toBe(before + 1);
    expect(Number((await one<{ n: string }>(db, "select count(*) as n from public.admin_access_log")).n)).toBe(logs);
    await expectDbError(admin("public.admin_request_project_open_count()", [], ownerId), /FORBIDDEN/);
    await expectDbError(asUser(db, null, (tx) => tx.query("select public.admin_request_project_open_count()")), /permission denied/);
  });
});

const ROLLBACK = join(import.meta.dirname, "..", "..", "..", "..", "..", "Plan", "Claude-Backend-20261201", "CLIENT-PROGRESS", "rollback_20261201006000.sql");
const hasRollback = (() => { try { readFileSync(ROLLBACK); return true; } catch { return false; } })();
// 되돌림 SQL 은 이 PC 의 Plan 폴더에만 있다(CI 에는 없어 건너뜀)
describe.skipIf(!hasRollback)("되돌림", () => {
  it("새 함수가 사라지고 목록·상세는 004000 모양(인자 4개·1개)으로 돌아온다", async () => {
    await db.exec(readFileSync(ROLLBACK, "utf8").replace(/^delete from supabase_migrations.*$/m, ""));
    const r = await one<J>(db, `select to_regprocedure('public.admin_list_request_projects(text, text, uuid, integer)')::text as l4,
      to_regprocedure('public.admin_list_request_projects(text, text, uuid, integer, text)')::text as l5,
      to_regprocedure('public.admin_get_request_project(uuid)')::text as g1, to_regprocedure('public.admin_get_request_project(uuid, boolean)')::text as g2,
      to_regprocedure('public.admin_unhide_request_project_record(text, uuid, integer)')::text as u, to_regprocedure('public.admin_request_project_open_count()')::text as c`);
    expect(r).toMatchObject({ l5: null, g2: null, u: null, c: null });
    expect(r.l4).not.toBeNull();
    expect(r.g1).not.toBeNull();
    expect((await admin<{ items: unknown[] }>("public.admin_list_request_projects()")).items.length).toBeGreaterThan(0);
  });
});
