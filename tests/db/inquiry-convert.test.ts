// ADM-A2 (20261130011000): 공개 상담 → 업무실 고객·프로젝트로 옮기기(합성 데이터)
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({}) }));
import { PUBLIC_INQUIRY_CONSENT_VERSION } from "@/features/public-inquiries/contract";
import { clientHashOf, signPublicInquiry } from "@/features/public-inquiries/server";
import { asUser, createDb, createUser, expectDbError, one, seedOwner, type Db } from "./harness";

let db: Db;
let key: string;
let admin: { userId: string; workspaceId: string };
let otherOwner: { userId: string; workspaceId: string };
let noWsAdmin: string;
let seq = 0;

async function submit(extra: Record<string, string> = {}) {
  const s = ++seq;
  const payload = JSON.stringify({
    company_name: "옮김 합성 상회", contact_name: "김합성", phone: `010-8400-${String(s).padStart(4, "0")}`, services: ["홈페이지 제작", "로고 제작"], other_service: "",
    message: "첫 줄\n둘째 줄", reference_url: "https://example.test/a", desired_timeline: "12월", budget_range: "300만 원",
    privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION, ...extra,
  });
  const client = clientHashOf(key, `198.18.0.${s}`);
  const at = Date.now();
  const nonce = randomUUID();
  const r = await asUser(db, null, (tx) =>
    one<{ ref_code: string }>(tx, "select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, client, at, nonce, signPublicInquiry(key, at, nonce, client, payload)]),
  );
  const { id } = await one<{ id: string }>(db, "select id from public.public_inquiries where ref_code = $1", [r.ref_code]);
  return { id, ref: r.ref_code };
}
type Conv = { clientId: string; projectId: string; created: boolean };
const convert = (id: string, name: string | null = null, title: string | null = null, uid = admin.userId) =>
  asUser(db, uid, (tx) => one<{ r: Conv }>(tx, "select public.admin_convert_public_inquiry($1, $2, $3) as r", [id, name, title])).then((x) => x.r);
const conversion = (id: string) => asUser(db, admin.userId, (tx) => one<{ r: Record<string, unknown> | null }>(tx, "select public.admin_public_inquiry_conversion($1) as r", [id])).then((x) => x.r);
const lastLog = () => one<{ rpc: string; params: Record<string, unknown>; row_count: number }>(db, "select rpc, params, row_count from public.admin_access_log order by seq desc limit 1");

beforeAll(async () => {
  db = await createDb();
  key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
  admin = await seedOwner(db, "cv-admin@example.test");
  otherOwner = await seedOwner(db, "cv-owner@example.test");
  noWsAdmin = await createUser(db, "cv-nows@example.test"); // 업무실 없는 관리자
  await db.query("insert into app.admins (user_id, note) values ($1, '합성'), ($2, '업무실 없음')", [admin.userId, noWsAdmin]);
}, 60_000);

describe("권한", () => {
  it("새 함수 2개: 정의자·search_path 고정, 익명 불가, 일반 로그인 FORBIDDEN", async () => {
    for (const sig of ["public.admin_convert_public_inquiry(uuid, text, text)", "public.admin_public_inquiry_conversion(uuid)"]) {
      const p = await one<{ definer: boolean; cfg: string[]; anon: boolean; auth: boolean }>(
        db,
        `select p.prosecdef as definer, p.proconfig as cfg, has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
                has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth from pg_proc p where p.oid = to_regprocedure($1)`,
        [sig],
      );
      expect([sig, p]).toEqual([sig, { definer: true, cfg: ['search_path=""'], anon: false, auth: true }]);
    }
    const q = await submit();
    await expectDbError(convert(q.id, null, null, otherOwner.userId), /FORBIDDEN/);
    await expectDbError(asUser(db, otherOwner.userId, (tx) => tx.query("select * from app.public_inquiry_conversions")), /permission denied/);
  });
});

describe("옮기기", () => {
  it("관리자 업무실에 고객(상담 내용 복사)·고객 프로젝트를 만들고 연결, 기록에는 id·참조 번호만", async () => {
    const q = await submit();
    const r = await convert(q.id);
    expect(r.created).toBe(true);
    const c = await one<{ workspace_id: string; name: string; description: string }>(db, "select workspace_id, name, description from public.clients where id = $1", [r.clientId]);
    expect(c.workspace_id).toBe(admin.workspaceId);
    expect(c.name).toBe("옮김 합성 상회");
    for (const t of [`공개 상담 ${q.ref}에서 옮김`, "담당자: 김합성", "연락처: 010-8400-", "서비스: 홈페이지 제작, 로고 제작", "희망 일정: 12월", "예산: 300만 원", "https://example.test/a", "요청 내용:\n첫 줄\n둘째 줄"]) {
      expect(c.description).toContain(t);
    }
    const p = await one<{ workspace_id: string; client_id: string; kind: string; title: string; status: string }>(db, "select workspace_id, client_id, kind, title, status from public.projects where id = $1", [r.projectId]);
    expect(p).toEqual({ workspace_id: admin.workspaceId, client_id: r.clientId, kind: "client", title: "옮김 합성 상회 · 홈페이지 제작, 로고 제작", status: "received" });
    const log = await lastLog();
    expect(log).toMatchObject({ rpc: "admin_convert_public_inquiry", row_count: 1, params: { id: q.id, ref_code: q.ref, client_id: r.clientId, project_id: r.projectId, created: true } });
    expect(JSON.stringify(log)).not.toMatch(/김합성|010-8400/);
    expect(await conversion(q.id)).toMatchObject({ clientId: r.clientId, projectId: r.projectId, convertedBy: "cv-admin@example.test" });
  });
  it("P5: 신규 상담은 옮기면 '연락함'으로(변경 시각·사람·감사 기록, 의뢰 진행 단계도 상담 중으로)", async () => {
    const q = await submit();
    const st = () => one<{ status: string; by: string | null; at: string | null }>(db, "select status, status_changed_by as by, status_changed_at as at from public.public_inquiries where id = $1", [q.id]);
    expect((await st()).status).toBe("new");
    await convert(q.id);
    expect(await st()).toMatchObject({ status: "contacted", by: admin.userId });
    expect((await st()).at).not.toBeNull();
    const logs = await db.query<{ rpc: string; params: Record<string, unknown> }>("select rpc, params from public.admin_access_log where params ->> 'id' = $1 order by seq", [q.id]);
    expect(logs.rows.map((l) => l.rpc)).toEqual(["admin_set_public_inquiry_status", "admin_convert_public_inquiry"]);
    expect(logs.rows[0]!.params).toEqual({ id: q.id, from: "new", to: "contacted", via: "convert" });
    const stages = await db.query<{ stage: string }>("select stage from app.request_projects where inquiry_id = $1", [q.id]);
    expect(stages.rows.length).toBeGreaterThan(0);
    expect(stages.rows.every((r) => r.stage === "consulting")).toBe(true);
  });
  it("P5: 이미 연락함 이상이면 그대로(뒤로 가지 않음), 다시 옮겨도 상태·기록 그대로", async () => {
    for (const s of ["contacted", "quoted", "closed"]) {
      const q = await submit();
      await asUser(db, admin.userId, (tx) => tx.query("select * from public.admin_set_public_inquiry_status($1, $2, 'new')", [q.id, s]));
      const before = await one<{ status: string; at: string }>(db, "select status, status_changed_at::text as at from public.public_inquiries where id = $1", [q.id]);
      await convert(q.id);
      await convert(q.id);
      expect(await one(db, "select status, status_changed_at::text as at from public.public_inquiries where id = $1", [q.id])).toEqual(before);
      expect(before.status).toBe(s);
      const n = await one<{ n: number }>(db, "select count(*)::int as n from public.admin_access_log where rpc = 'admin_set_public_inquiry_status' and params ->> 'id' = $1", [q.id]);
      expect(n.n).toBe(1); // 수동 변경 1번뿐
    }
  });
  it("두 번 옮기면 처음 고객·프로젝트를 돌려주고 새로 만들지 않는다", async () => {
    const q = await submit();
    const a = await convert(q.id);
    const before = (await one<{ n: number }>(db, "select count(*)::int as n from public.clients where workspace_id = $1", [admin.workspaceId])).n;
    const b = await convert(q.id, "다른 이름");
    expect(b).toEqual({ clientId: a.clientId, projectId: a.projectId, created: false });
    expect((await one<{ n: number }>(db, "select count(*)::int as n from public.clients where workspace_id = $1", [admin.workspaceId])).n).toBe(before);
  });
  it("고객 이름·프로젝트 제목을 직접 정할 수 있다(앞뒤 공백 제거), 200자 초과 거절", async () => {
    const q = await submit();
    const r = await convert(q.id, "  새 고객  ", "  첫 프로젝트 ");
    expect((await one<{ name: string }>(db, "select name from public.clients where id = $1", [r.clientId])).name).toBe("새 고객");
    expect((await one<{ title: string }>(db, "select title from public.projects where id = $1", [r.projectId])).title).toBe("첫 프로젝트");
    const q2 = await submit();
    await expectDbError(convert(q2.id, "가".repeat(201)), /200자 이하/);
    expect(await conversion(q2.id)).toBeNull();
  });
  it("관리자에게 업무실이 없으면 안내, 없는 상담은 NOT_FOUND", async () => {
    const q = await submit();
    await expectDbError(convert(q.id, null, null, noWsAdmin), /업무실이 없습니다/);
    expect(await conversion(q.id)).toBeNull();
    await expectDbError(convert(randomUUID()), /NOT_FOUND/);
  });
  it("상담을 지워도 고객·프로젝트는 남고 연결만 사라진다", async () => {
    const q = await submit();
    const r = await convert(q.id);
    await asUser(db, admin.userId, (tx) => tx.query("select * from public.admin_delete_public_inquiry($1)", [q.id]));
    expect((await one<{ n: number }>(db, "select count(*)::int as n from public.clients where id = $1", [r.clientId])).n).toBe(1);
    expect((await one<{ n: number }>(db, "select count(*)::int as n from public.projects where id = $1", [r.projectId])).n).toBe(1);
    expect((await one<{ n: number }>(db, "select count(*)::int as n from app.public_inquiry_conversions where inquiry_id = $1", [q.id])).n).toBe(0);
  });
  it("전화번호 삭제 화면용: 고른 상담 가운데 옮긴 것만 고객 이름과 함께, 일반 로그인 FORBIDDEN, 500건 넘으면 거절", async () => {
    const moved = await submit({ company_name: "옮긴 상회" });
    const kept = await submit();
    const r = await convert(moved.id);
    const rows = await asUser(db, admin.userId, (tx) =>
      tx.query<{ inquiry_id: string; client_id: string; client_name: string }>("select * from public.admin_conversions_for_inquiries($1)", [[moved.id, kept.id, randomUUID()]]),
    ).then((x) => x.rows);
    expect(rows).toEqual([{ inquiry_id: moved.id, client_id: r.clientId, client_name: "옮긴 상회" }]);
    await expectDbError(asUser(db, otherOwner.userId, (tx) => tx.query("select * from public.admin_conversions_for_inquiries($1)", [[moved.id]])), /FORBIDDEN/);
    await expectDbError(asUser(db, admin.userId, (tx) => tx.query("select * from public.admin_conversions_for_inquiries($1)", [Array.from({ length: 501 }, () => randomUUID())])), /500건/);
  });
  it("업무실 주인은 옮겨진 고객·프로젝트를 평소처럼 본다(RLS)", async () => {
    const q = await submit({ company_name: "보이는 상회" });
    const r = await convert(q.id);
    const seen = await asUser(db, admin.userId, (tx) => tx.query<{ id: string }>("select id from public.clients where id = $1", [r.clientId]));
    expect(seen.rows).toHaveLength(1);
    const hidden = await asUser(db, otherOwner.userId, (tx) => tx.query<{ id: string }>("select id from public.clients where id = $1", [r.clientId]));
    expect(hidden.rows).toHaveLength(0);
  });
});

const ROLLBACK = join(import.meta.dirname, "..", "..", "..", "..", "..", "Plan", "Claude-Backend-20261130", "ADM-A2-INQUIRY-CONVERT", "rollback_20261130011000.sql");
describe.skipIf(!(() => { try { readFileSync(ROLLBACK); return true; } catch { return false; } })())("되돌림", () => {
  it("함수·연결 표만 사라지고 고객·프로젝트는 남는다", async () => {
    const before = (await one<{ n: number }>(db, "select count(*)::int as n from public.clients")).n;
    await db.exec(readFileSync(ROLLBACK, "utf8").replace(/^delete from supabase_migrations.*$/m, ""));
    expect((await one<{ t: string | null }>(db, "select to_regprocedure('public.admin_convert_public_inquiry(uuid, text, text)')::text as t")).t).toBeNull();
    expect((await one<{ t: string | null }>(db, "select to_regclass('app.public_inquiry_conversions')::text as t")).t).toBeNull();
    expect((await one<{ n: number }>(db, "select count(*)::int as n from public.clients")).n).toBe(before);
  });
});
