// 상담 접수 설정 표 RLS 켜기(20261130016000): 켜져 있고, 정의자 함수 동작(접수 상태·설정 저장·접수 막기)은 그대로
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

let db: Db;
let adminId: string;
let ownerId: string;
beforeAll(async () => {
  db = await createDb();
  adminId = (await seedOwner(db, "rls-admin@example.test")).userId;
  ownerId = (await seedOwner(db, "rls-owner@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
}, 60_000);

describe("접수 설정 표 RLS", () => {
  it("RLS 켜짐·FORCE 아님·정책 0, 직접 접근은 여전히 권한 없음", async () => {
    const t = await one<{ rls: boolean; force: boolean; policies: number }>(
      db,
      "select c.relrowsecurity as rls, c.relforcerowsecurity as force, (select count(*)::int from pg_policies p where p.schemaname = 'app' and p.tablename = 'public_inquiry_settings') as policies from pg_class c where c.oid = 'app.public_inquiry_settings'::regclass",
    );
    expect(t).toEqual({ rls: true, force: false, policies: 0 });
    await expectDbError(asUser(db, ownerId, (tx) => tx.query("select * from app.public_inquiry_settings")), /permission denied/);
    await expectDbError(asUser(db, null, (tx) => tx.query("select * from app.public_inquiry_settings")), /permission denied/);
  });
  it("정의자 함수는 그대로: 공개 접수 상태 읽기(익명), 관리자 설정 읽기·저장", async () => {
    const pub = await asUser(db, null, (tx) => tx.query<{ intake_enabled: boolean }>("select * from public.public_inquiry_intake_status()"));
    expect(pub.rows[0]).toMatchObject({ intake_enabled: true });
    const cur = await asUser(db, adminId, (tx) => one<{ intake_enabled: boolean; revision: number }>(tx, "select * from public.admin_get_inquiry_intake()"));
    expect(cur.intake_enabled).toBe(true);
    await asUser(db, adminId, (tx) => tx.query("select * from public.admin_set_inquiry_intake(false, null, '02-123-4567', null, $1)", [cur.revision]));
    const after = await asUser(db, null, (tx) => tx.query<{ intake_enabled: boolean }>("select * from public.public_inquiry_intake_status()"));
    expect(after.rows[0]).toMatchObject({ intake_enabled: false });
  });
});

const ROLLBACK = join(import.meta.dirname, "..", "..", "..", "..", "..", "Plan", "Claude-Backend-20261130", "INQUIRY-SETTINGS-RLS", "rollback_20261130015000.sql");
describe.skipIf(!(() => { try { readFileSync(ROLLBACK); return true; } catch { return false; } })())("되돌림", () => {
  it("RLS 가 다시 꺼진다", async () => {
    await db.exec(readFileSync(ROLLBACK, "utf8").replace(/^delete from supabase_migrations.*$/m, ""));
    expect((await one<{ rls: boolean }>(db, "select relrowsecurity as rls from pg_class where oid = 'app.public_inquiry_settings'::regclass")).rls).toBe(false);
  });
});
