// ADM-B2 1단계 (20261130013000): 계정 이용 정지·재개(합성 데이터). 데이터는 지우지 않는다
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

let db: Db;
let admin: { userId: string; workspaceId: string };
let user: { userId: string; workspaceId: string };
let other: { userId: string; workspaceId: string };
let clientId: string;

beforeAll(async () => {
  db = await createDb();
  admin = await seedOwner(db, "sp-admin@example.test");
  user = await seedOwner(db, "sp-user@example.test");
  other = await seedOwner(db, "sp-other@example.test");
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [admin.userId]);
  clientId = (await asUser(db, user.userId, (tx) => one<{ id: string }>(tx, "insert into public.clients (workspace_id, name) values ($1, '정지 전 고객') returning id", [user.workspaceId]))).id;
}, 60_000);

const suspend = (email: string, reason: string | null = null, uid = admin.userId) => asUser(db, uid, (tx) => tx.query("select public.admin_suspend_account($1, $2)", [email, reason]));
const resume = (id: string, uid = admin.userId) => asUser(db, uid, (tx) => tx.query("select public.admin_resume_account($1)", [id]));
const mine = (uid: string) => asUser(db, uid, (tx) => one<{ s: boolean }>(tx, "select public.my_account_suspended() as s")).then((r) => r.s);
const seeClients = (uid: string) => asUser(db, uid, (tx) => tx.query<{ id: string }>("select id from public.clients")).then((r) => r.rows.map((x) => x.id));
const seeWorkspace = (uid: string) => asUser(db, uid, (tx) => tx.query<{ id: string }>("select id from public.workspaces")).then((r) => r.rows.length);
const lastLog = () => one<{ rpc: string; params: Record<string, unknown> }>(db, "select rpc, params from public.admin_access_log order by seq desc limit 1");

describe("권한", () => {
  it("새 함수: 정의자·search_path 고정, 익명 불가, 일반 로그인은 관리자 RPC FORBIDDEN", async () => {
    for (const sig of ["public.my_account_suspended()", "public.admin_suspend_account(text, text)", "public.admin_resume_account(uuid)", "public.admin_list_suspensions()"]) {
      const p = await one<{ definer: boolean; cfg: string[]; anon: boolean; auth: boolean }>(
        db,
        `select p.prosecdef as definer, p.proconfig as cfg, has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
                has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth from pg_proc p where p.oid = to_regprocedure($1)`,
        [sig],
      );
      expect([sig, p]).toEqual([sig, { definer: true, cfg: ['search_path=""'], anon: false, auth: true }]);
    }
    await expectDbError(suspend("sp-other@example.test", null, user.userId), /FORBIDDEN/);
    await expectDbError(asUser(db, user.userId, (tx) => tx.query("select * from app.account_suspensions")), /permission denied/);
  });
});

describe("정지", () => {
  it("정지하면 자기 업무실·고객이 보이지 않고 새로 쓸 수도 없다. 기록에는 id·사유 길이만", async () => {
    expect(await seeClients(user.userId)).toContain(clientId);
    await suspend("SP-User@example.test", "결제 문제(합성)");
    expect(await lastLog()).toEqual({ rpc: "admin_suspend_account", params: { user_id: user.userId, reason_length: 9 } });
    expect(await mine(user.userId)).toBe(true);
    expect(await seeWorkspace(user.userId)).toBe(0);
    expect(await seeClients(user.userId)).toEqual([]);
    await expectDbError(
      asUser(db, user.userId, (tx) => tx.query("insert into public.clients (workspace_id, name) values ($1, '정지 중 고객')", [user.workspaceId])),
      /row-level security|violates/,
    );
    // 다른 계정은 그대로
    expect(await mine(other.userId)).toBe(false);
    expect(await seeWorkspace(other.userId)).toBe(1);
  });
  it("정의자 함수 안(RLS 를 건너뛰는 곳)에서도 업무실 소유 확인이 정지 계정을 거절한다", async () => {
    await db.query(`create or replace function public.zz_test_owns(ws uuid) returns boolean language sql security definer set search_path = '' as $$ select app.owns_workspace(ws) $$`);
    await db.query("grant execute on function public.zz_test_owns(uuid) to authenticated");
    expect((await asUser(db, user.userId, (tx) => one<{ r: boolean }>(tx, "select public.zz_test_owns($1) as r", [user.workspaceId]))).r).toBe(false);
    expect((await asUser(db, other.userId, (tx) => one<{ r: boolean }>(tx, "select public.zz_test_owns($1) as r", [other.workspaceId]))).r).toBe(true);
    await db.query("drop function public.zz_test_owns(uuid)");
  });
  it("API 사전 요청 함수: 정지 계정이면 ACCOUNT_SUSPENDED, 다른 계정·비로그인은 통과(정의자 RPC 까지 한 곳에서 막음)", async () => {
    await expectDbError(asUser(db, user.userId, (tx) => tx.query("select public.api_pre_request()")), /ACCOUNT_SUSPENDED/);
    await asUser(db, other.userId, (tx) => tx.query("select public.api_pre_request()"));
    await asUser(db, null, (tx) => tx.query("select public.api_pre_request()"));
    const p = await one<{ definer: boolean; anon: boolean; auth: boolean }>(
      db,
      "select p.prosecdef as definer, has_function_privilege('anon', p.oid, 'EXECUTE') as anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth from pg_proc p where p.oid = to_regprocedure('public.api_pre_request()')",
    );
    expect(p).toEqual({ definer: true, anon: true, auth: true });
  });
  it("데이터는 지우지 않는다(보관)", async () => {
    expect((await one<{ n: number }>(db, "select count(*)::int as n from public.clients where id = $1", [clientId])).n).toBe(1);
  });
  it("목록: 이메일·사유·정지한 관리자", async () => {
    const rows = await asUser(db, admin.userId, (tx) => tx.query<{ user_id: string; email: string; reason: string; suspended_by_email: string }>("select * from public.admin_list_suspensions()")).then((r) => r.rows);
    expect(rows).toEqual([expect.objectContaining({ user_id: user.userId, email: "sp-user@example.test", reason: "결제 문제(합성)", suspended_by_email: "sp-admin@example.test" })]);
  });
  it("관리자·자기 자신·없는 이메일·200자 넘는 사유는 거절", async () => {
    await expectDbError(suspend("sp-admin@example.test"), /관리자 계정은 정지할 수 없습니다/);
    await expectDbError(suspend("nobody@example.test"), /가입한 계정의 이메일이 아닙니다/);
    await expectDbError(suspend("sp-other@example.test", "가".repeat(201)), /200자 이하/);
  });
  it("재개하면 그대로 다시 쓴다, 정지 안 된 계정 재개는 NOT_FOUND", async () => {
    await resume(user.userId);
    expect(await mine(user.userId)).toBe(false);
    expect(await seeClients(user.userId)).toContain(clientId);
    expect(await lastLog()).toEqual({ rpc: "admin_resume_account", params: { user_id: user.userId } });
    await expectDbError(resume(user.userId), /정지된 계정이 아닙니다/);
  });
});

const ROLLBACK = join(import.meta.dirname, "..", "..", "..", "..", "..", "Plan", "Claude-Backend-20261130", "ADM-B2-ACCOUNT-SUSPEND", "rollback_20261130013000.sql");
describe.skipIf(!(() => { try { readFileSync(ROLLBACK); return true; } catch { return false; } })())("되돌림", () => {
  it("함수·표가 사라지고 업무실 소유 확인·정책은 원래대로", async () => {
    await suspend("sp-other@example.test");
    await db.exec(readFileSync(ROLLBACK, "utf8").replace(/^delete from supabase_migrations.*$/m, ""));
    expect((await one<{ t: string | null }>(db, "select to_regclass('app.account_suspensions')::text as t")).t).toBeNull();
    expect((await one<{ t: string | null }>(db, "select to_regprocedure('public.api_pre_request()')::text as t")).t).toBeNull();
    expect(await seeWorkspace(other.userId)).toBe(1);
    const src = await one<{ s: string }>(db, "select prosrc as s from pg_proc where oid = to_regprocedure('app.owns_workspace(uuid)')");
    expect(src.s).not.toContain("suspended");
  });
});
