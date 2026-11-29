// ADM-A1 되돌림 SQL(Plan/Claude-Backend-20261130/ADM-A1-INQUIRY-NOTES/rollback_20261130001000.sql)이 깨끗이 돌아가는지
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, one, type Db } from "./harness";

const ROLLBACK = join(import.meta.dirname, "..", "..", "..", "..", "..", "Plan", "Claude-Backend-20261130", "ADM-A1-INQUIRY-NOTES", "rollback_20261130001000.sql");
let db: Db;
beforeAll(async () => {
  db = await createDb();
}, 60_000);

describe.skipIf(!(() => { try { readFileSync(ROLLBACK); return true; } catch { return false; } })())("되돌림", () => {
  it("표·함수가 모두 사라지고, 기존 상담 표·1차 묶음 함수는 그대로", async () => {
    const sql = readFileSync(ROLLBACK, "utf8").replace(/^delete from supabase_migrations.*$/m, "");
    await db.exec(sql);
    const left = await one<{ n: number }>(
      db,
      `select count(*)::int as n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
        where (s.nspname, p.proname) in (('public','admin_list_public_inquiries_due'), ('public','admin_set_public_inquiry_next_contact'),
          ('public','admin_add_public_inquiry_note'), ('public','admin_delete_public_inquiry_note'), ('public','admin_public_inquiry_followup'), ('app','public_inquiry_note_immutable'), ('app','kst_today'))`,
    );
    expect(left.n).toBe(0);
    for (const t of ["app.public_inquiry_notes", "app.public_inquiry_followups"]) {
      expect((await one<{ t: string | null }>(db, "select to_regclass($1)::text as t", [t])).t).toBeNull();
    }
    expect((await one<{ t: string | null }>(db, "select to_regclass('public.public_inquiries')::text as t")).t).toBe("public_inquiries");
    expect((await one<{ t: string | null }>(db, "select to_regprocedure('public.admin_delete_public_inquiries_by_phone(text, uuid[], text)')::text as t")).t).not.toBeNull();
  });
});
