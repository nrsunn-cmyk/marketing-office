// ADM-B2-PURGE-01 (20261201009000): 정지 계정 데이터 영구 삭제(30일·익명화 전 단계·내보내기 확인)·숨긴 파일 영구 삭제
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({}) }));
import { PUBLIC_INQUIRY_CONSENT_VERSION } from "@/features/public-inquiries/contract";
import { clientHashOf, signPublicInquiry } from "@/features/public-inquiries/server";
import { asUser, createArtifactWithVersion, createDb, createTask, expectDbError, one, seedOwner, type Db, type Fixture } from "./harness";

type J = Record<string, unknown>;
let db: Db;
let adminId: string;
let target: Fixture;
let other: Fixture;
const TARGET_EMAIL = "purge-target@example.test";
const admin = <T = J>(sql: string, params: unknown[] = [], uid = adminId) => asUser(db, uid, (tx) => one<{ r: T }>(tx, `select ${sql} as r`, params)).then((x) => x.r);
const preview = (uid = target.userId) => admin<J & { fingerprint: string; tables: Record<string, number>; files: { count: number }; retention_met: boolean }>("public.admin_preview_account_purge($1)", [uid]);
const purge = (fp: string, o: { email?: string; reason?: string; exported?: boolean; user?: string } = {}) =>
  admin<J>("public.admin_purge_account_workspace($1, $2, $3, $4, $5)", [o.user ?? target.userId, o.email ?? TARGET_EMAIL, o.reason ?? "탈퇴 요청 처리", fp, o.exported ?? true]);
const wsRows = async (ws: string) => {
  const tabs = (await one<{ t: string[] }>(db, "select app.purge_tables() as t")).t;
  let n = 0;
  for (const t of tabs) n += Number((await one<{ n: string }>(db, `select count(*) as n from ${t} where workspace_id = $1`, [ws])).n);
  return n;
};

beforeAll(async () => {
  db = await createDb();
  adminId = (await seedOwner(db, "purge-admin@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
  target = await seedOwner(db, TARGET_EMAIL);
  other = await seedOwner(db, "purge-other@example.test");
  for (const f of [target, other]) {
    // 결과물 ↔ 결과물 판(서로 가리킴, 판은 불변) + 회사 프로필 판(불변)은 seedOwner 가 이미 만든다
    await asUser(db, f.userId, async (tx) => {
      const taskId = await createTask(tx, f, f.projectA);
      await createArtifactWithVersion(tx, f, f.projectA, taskId);
    });
    await db.query("insert into storage.objects (bucket_id, name, metadata) values ('source-assets', $1, $2)", [`${f.workspaceId}/${randomUUID()}/original.pdf`, { size: 2048, mimetype: "application/pdf" }]);
    await db.query("insert into public.audit_events (workspace_id, entity_type, entity_id, actor_id, action, details) values ($1, 'project', $2, $3, 'synthetic', '{}')", [f.workspaceId, f.projectA, f.userId]);
  }
  await admin("public.admin_suspend_account($1, '합성 정지')", [TARGET_EMAIL]);
}, 120_000);

describe("권한", () => {
  it("새 관리자 RPC: 정의자·search_path 고정, 익명 불가, 일반 로그인 FORBIDDEN", async () => {
    for (const sig of [
      "public.admin_preview_account_purge(uuid)",
      "public.admin_export_account_records(uuid)",
      "public.admin_purge_account_workspace(uuid, text, text, text, boolean)",
      "public.admin_list_purge_storage_trash(integer)",
      "public.admin_confirm_purge_storage_trash(jsonb)",
      "public.admin_preview_hidden_item_purge(uuid)",
      "public.admin_purge_hidden_item(uuid, text, text)",
    ]) {
      const p = await one<J>(db, `select p.prosecdef as d, p.proconfig as c, has_function_privilege('anon', p.oid, 'EXECUTE') as a from pg_proc p where p.oid = to_regprocedure($1)`, [sig]);
      expect([sig, p]).toEqual([sig, { d: true, c: ['search_path=""'], a: false }]);
    }
    await expectDbError(admin("public.admin_preview_account_purge($1)", [target.userId], other.userId), /FORBIDDEN/);
  });
  it("운영 확인 함수: 로그인·익명은 못 부르고, 관리자 키(service_role)만", async () => {
    const r = await one<J>(db, "select has_function_privilege('authenticated', 'public.ops_account_purge_status(uuid)', 'EXECUTE') as u, has_function_privilege('anon', 'public.ops_account_purge_status(uuid)', 'EXECUTE') as a, has_function_privilege('service_role', 'public.ops_account_purge_status(uuid)', 'EXECUTE') as s");
    expect(r).toEqual({ u: false, a: false, s: true });
    expect((await one<{ r: J }>(db, "select public.ops_account_purge_status($1) as r", [other.userId])).r).toEqual({ purged_at: null, email: "purge-other@example.test", is_admin: false });
  });
  it("새 표 3개 RLS 켜짐·권한 0, 지울 표 목록에 업무실 줄·감사 기록 없음", async () => {
    for (const t of ["account_purge_tokens", "account_purges", "purge_storage_trash"]) {
      const r = await one<J>(db, `select c.relrowsecurity as rls, has_table_privilege('authenticated', c.oid, 'SELECT') as u from pg_class c where c.oid = ('app.' || $1)::regclass`, [t]);
      expect([t, r]).toEqual([t, { rls: true, u: false }]);
    }
    const tabs = (await one<{ t: string[] }>(db, "select app.purge_tables() as t")).t;
    expect(tabs).toEqual(expect.arrayContaining(["public.projects", "public.artifact_versions", "public.quote_versions", "public.company_profile_versions"]));
    expect(tabs).not.toContain("public.workspaces");
    expect(tabs).not.toContain("public.audit_events");
  });
});

describe("미리 보기·내보내기", () => {
  it("표별 행 수, 저장소 파일, 보존 감사 기록, 30일 전이면 retention_met=false·삭제 가능일", async () => {
    const p = await preview();
    expect(p.tables["public.artifact_versions"]).toBe(1);
    expect(p.tables["public.projects"]).toBe(2);
    expect(p.files.count).toBe(1);
    expect(Number(p.audit_kept)).toBeGreaterThanOrEqual(1);
    expect([p.suspended, p.retention_met, p.is_admin, p.days_suspended]).toEqual([true, false, false, 0]);
    expect(p.eligible_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it("내보내기 묶음: 견적·판·항목·납품·고객·프로젝트(이 업무실 것만)", async () => {
    const r = await admin<J & { clients: Array<{ name: string }>; projects: unknown[] }>("public.admin_export_account_records($1)", [target.userId]);
    expect(Object.keys(r).sort()).toEqual(["clients", "delivery_records", "projects", "quote_documents", "quote_items", "quote_versions", "quotes", "workspace_id", "workspace_name"]);
    expect(r.clients.map((c) => c.name).sort()).toEqual(["가상고객A 베이커리", "가상고객B 세무회계"]);
    expect(r.projects.length).toBe(2);
  });
});

describe("실행 전 거절", () => {
  it("30일 전·정지 안 함·관리자·자기 자신·이메일 틀림·사유 없음·내보내기 미확인·지문 다름", async () => {
    const p = await preview();
    await expectDbError(purge(p.fingerprint), /30일이 지나야/);
    await db.query("update app.account_suspensions set suspended_at = now() - interval '31 days' where user_id = $1", [target.userId]);
    const ready = await preview();
    expect(ready.retention_met).toBe(true);
    await expectDbError(purge(ready.fingerprint, { user: other.userId, email: "purge-other@example.test" }), /이용 정지한 계정만/);
    await expectDbError(purge(ready.fingerprint, { user: adminId, email: "purge-admin@example.test" }), /자기 계정/);
    await expectDbError(purge(ready.fingerprint, { email: "wrong@example.test" }), /확인 문구/);
    await expectDbError(purge(ready.fingerprint, { reason: " " }), /삭제 사유/);
    await expectDbError(purge(ready.fingerprint, { exported: false }), /내보내기와 별도 보관/);
    await expectDbError(purge("0".repeat(32)), /미리 보기 뒤 데이터가 바뀌었습니다/);
  });
});

describe("실행", () => {
  it("업무실 데이터 전부(불변·서로 가리키는 표 포함) 삭제, 다른 업무실 그대로, 감사 기록 보존, 파일은 지울 목록, 기록 1줄", async () => {
    const otherBefore = await wsRows(other.workspaceId);
    const auditBefore = Number((await one<{ n: string }>(db, "select count(*) as n from public.audit_events where workspace_id = $1", [target.workspaceId])).n);
    const p = await preview();
    const r = await purge(p.fingerprint);
    expect(r).toMatchObject({ user_id: target.userId, workspace_id: target.workspaceId, files_queued: 1, anonymize_next: true });
    expect(await wsRows(target.workspaceId)).toBe(0);
    expect(await wsRows(other.workspaceId)).toBe(otherBefore);
    expect(Number((await one<{ n: string }>(db, "select count(*) as n from public.audit_events where workspace_id = $1", [target.workspaceId])).n)).toBeGreaterThanOrEqual(auditBefore);
    expect((await one<{ name: string }>(db, "select name from public.workspaces where id = $1", [target.workspaceId])).name).toBe("삭제된 업무실");
    const trash = await admin<Array<{ bucket: string; key: string }>>("public.admin_list_purge_storage_trash(100)");
    expect(trash.map((x) => x.bucket)).toEqual(["source-assets"]);
    expect(trash[0]!.key.startsWith(`${target.workspaceId}/`)).toBe(true);
    expect((await one<{ n: string }>(db, "select count(*) as n from app.account_purges where user_id = $1", [target.userId])).n).toBe(1);
    expect((await one<{ n: string }>(db, "select count(*) as n from app.account_purge_tokens")).n).toBe(0);
    await expectDbError(purge((await preview()).fingerprint), /이미 영구 삭제한 계정/);
  });
  it("실행 뒤에도 불변 규칙은 그대로: 다른 업무실 판을 지우려 하면 거절, 아무 토큰을 설정해도 거절", async () => {
    await expectDbError(db.query("delete from public.artifact_versions where workspace_id = $1", [other.workspaceId]), /IMMUTABLE_ROW/);
    await expectDbError(
      db.transaction(async (tx) => {
        await tx.query("select set_config('app.purge_token', 'guess', true)");
        await tx.query("delete from public.company_profile_versions where workspace_id = $1", [other.workspaceId]);
      }),
      /IMMUTABLE_ROW/,
    );
  });
  it("저장소 정리 확인: 저장소에 남아 있으면 확인되지 않고, 지운 뒤 확인된다", async () => {
    const trash = await admin<Array<{ bucket: string; key: string }>>("public.admin_list_purge_storage_trash(100)");
    expect(await admin<number>("public.admin_confirm_purge_storage_trash($1)", [JSON.stringify(trash)])).toBe(0);
    await asUser(db, adminId, (tx) => tx.query("delete from storage.objects where bucket_id = $1 and name = $2", [trash[0]!.bucket, trash[0]!.key]));
    expect(await admin<number>("public.admin_confirm_purge_storage_trash($1)", [JSON.stringify(trash)])).toBe(1);
  });
  it("관리자도 지울 목록에 없는 고객 파일은 보거나 지울 수 없다", async () => {
    const key = (await one<{ name: string }>(db, "select name from storage.objects where bucket_id = 'source-assets' and starts_with(name, $1)", [`${other.workspaceId}/`])).name;
    const seen = await asUser(db, adminId, (tx) => tx.query("select name from storage.objects where bucket_id = 'source-assets' and name = $1", [key]));
    expect(seen.rows.length).toBe(0);
    await asUser(db, adminId, (tx) => tx.query("delete from storage.objects where bucket_id = 'source-assets' and name = $1", [key]));
    expect((await db.query("select 1 from storage.objects where name = $1", [key])).rows.length).toBe(1);
  });
  it("일반 로그인은 다른 업무실 저장소 파일을 지울 수 없다(관리자 삭제 정책만)", async () => {
    const key = (await one<{ name: string }>(db, "select name from storage.objects where bucket_id = 'source-assets' and starts_with(name, $1)", [`${other.workspaceId}/`])).name;
    await asUser(db, target.userId, (tx) => tx.query("delete from storage.objects where bucket_id = 'source-assets' and name = $1", [key]));
    expect((await db.query("select 1 from storage.objects where name = $1", [key])).rows.length).toBe(1);
  });
});

describe("숨긴 파일 영구 삭제", () => {
  async function hiddenItem() {
    const key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
    const payload = JSON.stringify({
      company_name: "숨김 파일 상회", contact_name: "윤합성", phone: "010-6300-4000", services: ["로고 제작"], other_service: "",
      message: "내용", reference_url: "", desired_timeline: "", budget_range: "", privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION,
    });
    const client = clientHashOf(key, "198.18.4.1");
    const at = Date.now();
    const nonce = randomUUID();
    const r = await asUser(db, null, (tx) => one<{ ref_code: string }>(tx, "select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, client, at, nonce, signPublicInquiry(key, at, nonce, client, payload)]));
    const { pid } = await one<{ pid: string }>(db, "select p.id as pid from app.request_projects p join public.public_inquiries q on q.id = p.inquiry_id where q.ref_code = $1", [r.ref_code]);
    const it1 = await admin<{ id: string; revision: number }>("public.admin_save_request_project_item($1, null, $2, null)", [pid, { kind: "deliverable", title: "옛 시안" }]);
    await db.query("update app.request_project_items set file_key = $2, file_name = '옛 시안.png', file_mime = 'image/png', file_bytes = 10 where id = $1", [it1.id, `${pid}/${it1.id}/x.png`]);
    return it1.id;
  }
  it("숨기지 않은 자료·확인 문구 틀림·사유 없음은 거절, 숨긴 자료는 삭제되고 파일은 지울 목록으로", async () => {
    const id = await hiddenItem();
    expect(await admin<J>("public.admin_preview_hidden_item_purge($1)", [id])).toMatchObject({ hidden: false, has_file: true, file_name: "옛 시안.png" });
    await expectDbError(admin("public.admin_purge_hidden_item($1, '영구 삭제', '정리')", [id]), /먼저 숨김 처리한 자료만/);
    const rev = (await one<{ revision: number }>(db, "select revision from app.request_project_items where id = $1", [id])).revision;
    await admin("public.admin_hide_request_project_record('item', $1, $2)", [id, rev]);
    await expectDbError(admin("public.admin_purge_hidden_item($1, '삭제', '정리')", [id]), /「영구 삭제」라고/);
    await expectDbError(admin("public.admin_purge_hidden_item($1, '영구 삭제', ' ')", [id]), /삭제 사유/);
    expect(await admin<J>("public.admin_purge_hidden_item($1, '영구 삭제', '보관 기간 끝')", [id])).toMatchObject({ deleted: true, file_queued: true });
    expect((await db.query("select 1 from app.request_project_items where id = $1", [id])).rows.length).toBe(0);
    expect(await admin<string[]>("public.admin_list_progress_file_trash(500)")).toEqual(expect.arrayContaining([expect.stringContaining(id)]));
  });
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
const ROLLBACK = join(import.meta.dirname, "..", "..", "..", "..", "..", "Plan", "Claude-Backend-20261201", "ADM-B2-PURGE", "rollback_20261201009000.sql");
const hasRollback = (() => { try { readFileSync(ROLLBACK); return true; } catch { return false; } })();
// 되돌림 SQL 은 이 PC 의 Plan 폴더에만 있다(CI 에는 없어 건너뜀)
describe.skipIf(!hasRollback)("되돌림", () => {
  it("기능이 사라지고 불변 트리거는 예외 없이 원래대로(토큰이 있어도 거절)", async () => {
    await db.exec(readFileSync(ROLLBACK, "utf8").replace(/^delete from supabase_migrations.*$/m, ""));
    const r = await one<J>(db, "select to_regprocedure('public.admin_purge_account_workspace(uuid, text, text, text, boolean)')::text as f, to_regclass('app.account_purge_tokens')::text as t, to_regclass('app.account_purges')::text as kept");
    expect(r).toEqual({ f: null, t: null, kept: "app.account_purges" });
    await expectDbError(db.query("delete from public.artifact_versions where workspace_id = $1", [other.workspaceId]), /IMMUTABLE_ROW/);
  });
});
