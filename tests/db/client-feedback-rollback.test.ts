// FLOW-C-IMPL-01 되돌림 SQL(Plan/Claude-Backend-20261210/FLOW-C-IMPL-01/rollback_20261211001000.sql)이 깨끗이 돌아가는지
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, one, type Db } from "./harness";

const ROLLBACK = join(import.meta.dirname, "..", "..", "..", "..", "..", "Plan", "Claude-Backend-20261210", "FLOW-C-IMPL-01", "rollback_20261211001000.sql");
let db: Db;
beforeAll(async () => {
  db = await createDb();
}, 60_000);

// 되돌림 SQL 은 이 PC 의 Plan 폴더에만 있다(CI 에는 없어 건너뜀)
describe.skipIf(!(() => { try { readFileSync(ROLLBACK); return true; } catch { return false; } })())("되돌림", () => {
  it("표·함수가 사라지고 알림 대기열·notify_claim 이 예전 모양으로, 공개 사례(FLOW-B)는 그대로", async () => {
    // FLOW-D(20261211002000)가 의견 공통 함수를 쓰므로 먼저 되돌린다
    await db.exec(readFileSync(ROLLBACK.replace(/FLOW-C-IMPL-01([\\/])rollback_20261211001000/, "FLOW-D-IMPL-01$1rollback_20261211002000"), "utf8").replace(/^delete from supabase_migrations.*$/m, ""));
    await db.exec(readFileSync(ROLLBACK, "utf8").replace(/^delete from supabase_migrations.*$/m, ""));
    const t = (name: string) => one<{ t: string | null }>(db, "select to_regclass($1)::text as t", [name]).then((r) => r.t);
    for (const name of ["app.request_item_reviews", "app.request_feedback_comments", "app.request_feedback_log"]) expect(await t(name)).toBeNull();
    const fns = await one<{ n: number }>(db,
      "select count(*)::int as n from pg_proc where proname like '%feedback%' or proname in ('item_review_state', 'public_progress_review', 'public_progress_review_cancel', 'public_progress_comment', 'public_progress_comment_delete')");
    expect(fns.n).toBe(0);
    const cols = await db.query<{ c: string }>("select column_name as c from information_schema.columns where table_schema = 'app' and table_name = 'notify_outbox' and column_name in ('kind', 'item_count')");
    expect(cols.rows).toEqual([]);
    const ret = await one<{ r: string }>(db, "select pg_get_function_result('public.notify_claim(text[], integer, bigint, uuid, text)'::regprocedure) as r");
    expect(ret.r).not.toMatch(/kind|item_count/);
    expect(await t("app.public_cases")).not.toBeNull();
    expect((await one<{ t: string | null }>(db, "select to_regprocedure('app.public_case_client_verify(text, text, bigint, uuid, text)')::text as t")).t).not.toBeNull();
  });
});
