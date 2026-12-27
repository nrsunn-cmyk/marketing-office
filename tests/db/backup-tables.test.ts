/**
 * BACKUP-P2-TABLES-01: 실제 migration 을 적용한 DB(PGlite)에서 백업 표 목록 대조가 통과하는지.
 * LIST_TABLES_SQL 은 백업·검증이 psql 로 실행하는 것과 같은 조회다.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { APP_TABLES, APP_TABLES_SKIPPED, checkAppTableCoverage, LIST_APP_TABLES_SQL, truncateAppSql } from "../../scripts/backup/app-tables.mts";
import { checkTableCoverage, LIST_TABLES_SQL, TABLES } from "../../scripts/backup/common.mts";
import { createDb, type Db } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
}, 60_000); // 병렬 부하에서 PGlite 준비가 10초를 넘을 수 있다(QA-SEC-RELEASE-04 T1)

const dbTables = async () => (await db.query<{ relname: string }>(LIST_TABLES_SQL)).rows.map((r) => r.relname);

describe("migration 적용 DB 의 public 표", () => {
  it("모두 백업 목록에 있고, 목록의 기본 표는 모두 DB에 있다", async () => {
    const tables = await dbTables();
    const counted = checkTableCoverage(tables);
    expect(counted.sort()).toEqual([...tables].sort());
    expect(counted.length).toBeGreaterThanOrEqual(TABLES.length - 6);
  });

  it("목록에 없는 표를 만들면 대조가 멈춘다", async () => {
    await db.exec("create table public.backup_coverage_probe (id int)");
    try {
      expect(() => checkTableCoverage([])).toThrow();
      await expect(dbTables().then(checkTableCoverage)).rejects.toThrow(/backup_coverage_probe/);
    } finally {
      await db.exec("drop table public.backup_coverage_probe");
    }
  });
});

describe("migration 적용 DB 의 app 표(BACKUP-APP-01)", () => {
  const appTables = async () => (await db.query<{ relname: string }>(LIST_APP_TABLES_SQL)).rows.map((r) => r.relname);

  it("모든 app 표가 넣기·빼기 가운데 하나로 정해져 있다", async () => {
    expect((await appTables()).sort()).toEqual([...APP_TABLES, ...Object.keys(APP_TABLES_SKIPPED)].sort());
  });

  it("비밀값으로 보이는 칸이 있는 표는 백업에 넣지 않는다(해시는 허용)", async () => {
    const r = await db.query<{ t: string }>(
      "select distinct c.relname as t from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped where c.relnamespace = 'app'::regnamespace and c.relkind in ('r', 'p') and a.attname ~ '(secret|password|token|api_key)' and a.attname !~ '_hash$'",
    );
    expect(r.rows.map((x) => x.t).sort()).toEqual(["account_purge_tokens", "channel_secrets"]);
    expect(checkAppTableCoverage(r.rows.map((x) => x.t))).toEqual([]);
  });

  it("복원 전 비우기: 기본 행이 있는 표를 모두 비우고, 비밀값·상태 정의는 그대로 둔다", async () => {
    const count = async (t: string) => (await db.query<{ n: number }>(`select count(*)::int as n from app."${t}"`)).rows[0].n;
    const kept = async () => Promise.all(["server_secrets", "machine_states", "state_transitions", "perm_cleanup_prior"].map(count));
    const before = await kept();
    expect(Math.min(...before)).toBeGreaterThan(0);
    expect(await count("notify_settings")).toBe(1);
    await db.exec("begin; set local session_replication_role = replica;");
    try {
      await db.exec(truncateAppSql(Object.fromEntries(APP_TABLES.map((t) => [t, 0]))));
      for (const t of APP_TABLES) expect(await count(t), t).toBe(0);
      expect(await kept()).toEqual(before);
    } finally {
      await db.exec("rollback");
    }
  });
});
