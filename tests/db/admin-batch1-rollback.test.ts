// ADMIN-BATCH1-BACKEND-01 되돌림 SQL(Plan/Claude-Backend-20261129/ADMIN-BATCH1-BACKEND-01/rollback_20261129001000.sql)이 깨끗이 돌아가는지
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, one, type Db } from "./harness";

const ROLLBACK = join(import.meta.dirname, "..", "..", "..", "..", "..", "Plan", "Claude-Backend-20261129", "ADMIN-BATCH1-BACKEND-01", "rollback_20261129001000.sql");
let db: Db;
beforeAll(async () => {
  db = await createDb();
}, 60_000);

describe.skipIf(!(() => { try { readFileSync(ROLLBACK); return true; } catch { return false; } })())("되돌림", () => {
  it("함수·트리거·설정 표가 모두 사라지고, 기존 상담 표·허용 명단은 그대로", async () => {
    await db.query("update app.public_inquiry_settings set intake_enabled = false, fallback_phone = '02-123-4567'");
    // 로컬 PGlite 에는 supabase_migrations 가 없어 그 줄만 뺀다
    const sql = readFileSync(ROLLBACK, "utf8").replace(/^delete from supabase_migrations.*$/m, "");
    await db.exec(sql);
    const left = await one<{ n: number }>(
      db,
      `select count(*)::int as n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
        where (s.nspname, p.proname) in (('public','admin_delete_public_inquiries_by_phone'), ('public','admin_find_public_inquiries_by_phone'),
          ('app','inquiry_phone_digits'), ('public','admin_ops_status'), ('public','admin_remove_signup_allowlist'), ('public','admin_add_signup_allowlist'),
          ('app','normalize_signup_email'), ('public','admin_set_inquiry_intake'), ('public','admin_get_inquiry_intake'),
          ('public','public_inquiry_intake_status'), ('app','public_inquiry_intake_guard'))`,
    );
    expect(left.n).toBe(0);
    expect((await one<{ t: string | null }>(db, "select to_regclass('app.public_inquiry_settings')::text as t")).t).toBeNull();
    expect((await one<{ n: number }>(db, "select count(*)::int as n from pg_trigger where tgname = 'public_inquiries_intake_guard'")).n).toBe(0);
    // 기존 것은 남는다
    expect((await one<{ t: string | null }>(db, "select to_regprocedure('app.mask_email(text)')::text as t")).t).not.toBeNull();
    expect((await one<{ t: string | null }>(db, "select to_regclass('public.public_inquiries')::text as t")).t).toBe("public_inquiries");
  });
});
