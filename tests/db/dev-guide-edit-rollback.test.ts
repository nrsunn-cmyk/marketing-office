// DEV-DOCS-GUIDE-EDIT-02 되돌림 SQL(Plan/Claude-Backend-20261130/DEV-DOCS-GUIDE-EDIT-02/rollback_20261130004000.sql)이 깨끗이 돌아가는지
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, one, type Db } from "./harness";

const ROLLBACK = join(import.meta.dirname, "..", "..", "..", "..", "..", "Plan", "Claude-Backend-20261130", "DEV-DOCS-GUIDE-EDIT-02", "rollback_20261130004000.sql");
let db: Db;
beforeAll(async () => {
  db = await createDb();
}, 60_000);

describe.skipIf(!(() => { try { readFileSync(ROLLBACK); return true; } catch { return false; } })())("되돌림", () => {
  it("새 함수·칸이 사라지고 목록·조회·sync 는 원래 함수로 남는다", async () => {
    await db.exec(readFileSync(ROLLBACK, "utf8").replace(/^delete from supabase_migrations.*$/m, ""));
    const t = (sig: string) => one<{ t: string | null }>(db, "select to_regprocedure($1)::text as t", [sig]).then((r) => r.t);
    expect(await t("public.admin_dev_save_doc(text, text, text, text)")).toBeNull();
    expect(await t("public.dev_cli_pull_docs(text)")).toBeNull();
    for (const sig of ["public.admin_dev_list_docs(text, text, text)", "public.admin_dev_get_doc(text, text)", "public.dev_cli_sync_doc(text, jsonb)"]) expect(await t(sig)).not.toBeNull();
    const cols = await one<{ n: number }>(db, "select count(*)::int as n from information_schema.columns where table_schema = 'app' and table_name in ('dev_docs', 'dev_doc_versions') and column_name in ('file_sha256', 'source', 'web_edited_at')");
    expect(cols.n).toBe(0);
    const body = await one<{ s: string }>(db, "select prosrc as s from pg_proc where oid = to_regprocedure('public.dev_cli_sync_doc(text, jsonb)')");
    expect(body.s).not.toContain("file_sha256");
  });
});
