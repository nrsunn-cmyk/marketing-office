// FLOW-B-IMPL-01 되돌림 SQL(Plan/Claude-Backend-20261210/FLOW-B-IMPL-01/rollback_20261210003000.sql)이 깨끗이 돌아가는지
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, one, type Db } from "./harness";

const ROLLBACK = join(import.meta.dirname, "..", "..", "..", "..", "..", "Plan", "Claude-Backend-20261210", "FLOW-B-IMPL-01", "rollback_20261210003000.sql");
let db: Db;
beforeAll(async () => {
  db = await createDb();
}, 60_000);

describe.skipIf(!(() => { try { readFileSync(ROLLBACK); return true; } catch { return false; } })())("되돌림", () => {
  const sql = () => readFileSync(ROLLBACK, "utf8").replace(/^delete from supabase_migrations.*$/m, "");
  it("버킷에 파일이 남으면 멈춘다", async () => {
    const id = (await one<{ id: string }>(db, "insert into app.public_cases (slug, category, title, tagline, summary) values ('rb-case', 'logo', 't', 't', 's') returning id")).id;
    await db.query("insert into storage.objects (bucket_id, name) values ('public-cases', $1)", [`${id}/x.webp`]);
    await expect(db.exec(sql())).rejects.toThrow(/STOP/);
    await db.exec("rollback");
    await db.query("delete from storage.objects where bucket_id = 'public-cases'");
  });
  it("표·함수·정책·버킷이 모두 사라지고 기존 진행 조회 함수는 그대로", async () => {
    await db.exec(sql());
    const t = (name: string) => one<{ t: string | null }>(db, "select to_regclass($1)::text as t", [name]).then((r) => r.t);
    for (const name of ["app.public_cases", "app.public_case_consents", "app.public_case_consent_requests", "app.public_case_log"]) expect(await t(name)).toBeNull();
    expect((await one<{ n: number }>(db, "select count(*)::int as n from pg_proc where proname like '%public_case%' or proname = 'public_list_cases'")).n).toBe(0);
    expect((await one<{ n: number }>(db, "select count(*)::int as n from pg_policies where policyname like 'public_cases_%'")).n).toBe(0);
    expect((await one<{ n: number }>(db, "select count(*)::int as n from storage.buckets where id = 'public-cases'")).n).toBe(0);
    expect((await one<{ t: string | null }>(db, "select to_regprocedure('public.public_lookup_progress(text, text, text, bigint, uuid, text)')::text as t")).t).not.toBeNull();
  });
});
