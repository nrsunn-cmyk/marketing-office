// ADM-A5 일부 되돌림 SQL(Plan/Claude-Backend-20261130/ADM-A5-INQUIRY-SEARCH/rollback_20261130002000.sql)이 깨끗이 돌아가는지
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, one, type Db } from "./harness";

const ROLLBACK = join(import.meta.dirname, "..", "..", "..", "..", "..", "Plan", "Claude-Backend-20261130", "ADM-A5-INQUIRY-SEARCH", "rollback_20261130002000.sql");
let db: Db;
beforeAll(async () => {
  db = await createDb();
}, 60_000);

describe.skipIf(!(() => { try { readFileSync(ROLLBACK); return true; } catch { return false; } })())("되돌림", () => {
  it("검색 함수만 사라지고 목록·메모 함수는 그대로", async () => {
    await db.exec(readFileSync(ROLLBACK, "utf8").replace(/^delete from supabase_migrations.*$/m, ""));
    const t = (sig: string) => one<{ t: string | null }>(db, "select to_regprocedure($1)::text as t", [sig]).then((r) => r.t);
    expect(await t("public.admin_search_public_inquiries(text, date, date, text, integer, timestamptz, uuid)")).toBeNull();
    expect(await t("public.admin_export_public_inquiries(date, date, text, text)")).toBeNull();
    expect(await t("public.admin_list_public_inquiries(text, integer, timestamptz, uuid)")).not.toBeNull();
    expect(await t("public.admin_add_public_inquiry_note(uuid, text)")).not.toBeNull();
  });
});
