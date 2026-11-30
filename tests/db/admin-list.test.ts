// ADM-B3 (20261130005000): 관리자 명단 보기(읽기만, 합성 데이터)
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

let db: Db;
let a1: string;
let a2: string;
let user: string;
beforeAll(async () => {
  db = await createDb();
  a1 = (await seedOwner(db, "al-admin1@example.test")).userId;
  a2 = (await seedOwner(db, "al-admin2@example.test")).userId;
  user = (await seedOwner(db, "al-user@example.test")).userId;
  await db.query("insert into app.admins (user_id, note, created_at) values ($1, '주 관리자', '2026-11-01T00:00:00Z'), ($2, null, '2026-11-02T00:00:00Z')", [a1, a2]);
  await db.query("update auth.users set last_sign_in_at = '2026-11-29T01:00:00Z' where id = $1", [a1]);
}, 60_000);

type Row = { email: string; note: string | null; added_at: string; last_sign_in_at: string | null; is_me: boolean };
const list = (uid: string) => asUser(db, uid, (tx) => tx.query<Row>("select email, note, added_at::text, last_sign_in_at::text, is_me from public.admin_list_admins()")).then((r) => r.rows);

describe("관리자 명단", () => {
  it("정의자·search_path 고정, 익명 실행 불가", async () => {
    const p = await one<{ definer: boolean; cfg: string[]; anon: boolean; auth: boolean }>(
      db,
      `select p.prosecdef as definer, p.proconfig as cfg, has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth from pg_proc p where p.oid = to_regprocedure('public.admin_list_admins()')`,
    );
    expect(p).toEqual({ definer: true, cfg: ['search_path=""'], anon: false, auth: true });
  });
  it("관리자는 지정된 순서로 모두 보고, 자기 줄에 표시, 기록 1줄(이메일 없음)", async () => {
    const rows = await list(a2);
    expect(rows.map((r) => [r.email, r.note, r.is_me])).toEqual([
      ["al-admin1@example.test", "주 관리자", false],
      ["al-admin2@example.test", null, true],
    ]);
    expect(rows[0]!.last_sign_in_at).toMatch(/^2026-11-29/);
    const log = await one<{ rpc: string; params: Record<string, unknown>; row_count: number }>(db, "select rpc, params, row_count from public.admin_access_log order by seq desc limit 1");
    expect(log).toEqual({ rpc: "admin_list_admins", params: {}, row_count: 2 });
  });
  it("일반 로그인은 FORBIDDEN, 익명은 권한 없음", async () => {
    await expectDbError(list(user), /FORBIDDEN/);
    await expectDbError(asUser(db, null, (tx) => tx.query("select * from public.admin_list_admins()")), /permission denied/);
  });
  it("화면에서 관리자를 늘리는 쓰기 함수는 없다", async () => {
    const n = await one<{ n: number }>(db, "select count(*)::int as n from pg_proc where pronamespace = 'public'::regnamespace and proname ~ '^admin_(add|remove|set|grant|revoke)_admin'");
    expect(n.n).toBe(0);
  });
});

const ROLLBACK = join(import.meta.dirname, "..", "..", "..", "..", "..", "Plan", "Claude-Backend-20261130", "ADM-B3-ADMIN-LIST", "rollback_20261130005000.sql");
describe.skipIf(!(() => { try { readFileSync(ROLLBACK); return true; } catch { return false; } })())("되돌림", () => {
  it("함수만 사라지고 관리자 표는 그대로", async () => {
    await db.exec(readFileSync(ROLLBACK, "utf8").replace(/^delete from supabase_migrations.*$/m, ""));
    expect((await one<{ t: string | null }>(db, "select to_regprocedure('public.admin_list_admins()')::text as t")).t).toBeNull();
    expect((await one<{ n: number }>(db, "select count(*)::int as n from app.admins")).n).toBe(2);
  });
});
