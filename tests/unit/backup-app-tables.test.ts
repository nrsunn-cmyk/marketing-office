import { describe, expect, it } from "vitest";
import {
  APP_TABLES, APP_TABLES_SKIPPED, appCountsSql, checkAppTableCoverage, compareAppCounts, DUMP_EXCLUDE, excludedTablesInDump, parseAppCounts, truncateAppSql,
} from "../../scripts/backup/app-tables.mts";

/** BACKUP-APP-01: app 스키마 백업 정책 */
describe("app 표 백업 정책", () => {
  it("넣는 표와 빼는 표가 겹치지 않고, 뺀 표에는 이유가 있다", () => {
    expect(new Set(APP_TABLES).size).toBe(APP_TABLES.length);
    expect(APP_TABLES.filter((t) => t in APP_TABLES_SKIPPED)).toEqual([]);
    for (const [t, why] of Object.entries(APP_TABLES_SKIPPED)) expect(why.length, t).toBeGreaterThan(10);
  });
  it("비밀값 표는 덤프에서 뺀다", () => {
    for (const t of ["app.server_secrets", "app.channel_secrets", "app.account_purge_tokens"]) expect(DUMP_EXCLUDE.split(",")).toContain(t);
  });
  it("정책에 없는 표가 DB 에 있으면 멈추고, 아직 없는 표는 넘어간다", () => {
    expect(() => checkAppTableCoverage(["admins", "new_secret_table"])).toThrow(/new_secret_table/);
    expect(() => checkAppTableCoverage(["constructor"])).toThrow(/constructor/);
    expect(checkAppTableCoverage(["server_secrets", "client_accounts", "admins"])).toEqual(["admins", "client_accounts"]);
  });
});

describe("덤프에 비밀 표가 섞였는지", () => {
  it("INSERT·COPY 모양을 모두 찾고, 글 속 이름은 넘어간다", () => {
    expect(excludedTablesInDump('SET x;\nINSERT INTO "app"."server_secrets" ("name", "value") VALUES')).toEqual(["server_secrets"]);
    expect(excludedTablesInDump('COPY "app"."channel_secrets" ("workspace_id") FROM stdin;')).toEqual(["channel_secrets"]);
    expect(excludedTablesInDump("COPY app.server_secrets (name) FROM stdin;")).toEqual(["server_secrets"]);
    expect(excludedTablesInDump(`INSERT INTO "app"."dev_docs" ("content") VALUES\n\t('INSERT INTO "app"."server_secrets" (');`)).toEqual([]);
  });
});

describe("행 수 비교", () => {
  it("psql 출력을 읽는다", () => {
    expect(appCountsSql(["admins", "public_cases"])).toBe(`select 'admins', count(*) from app."admins" union all select 'public_cases', count(*) from app."public_cases";`);
    expect(parseAppCounts("admins|2\r\npublic_cases|0\n")).toEqual({ admins: 2, public_cases: 0 });
  });
  it("같으면 통과, 다르거나 사라지거나 새로 생기면 실패", () => {
    expect(compareAppCounts({ admins: 2 }, { admins: 2, dev_docs: 0 })).toEqual({ problems: [], warning: null });
    expect(compareAppCounts({ admins: 2, client_accounts: 1 }, { admins: 1, dev_docs: 3 }).problems).toHaveLength(3);
  });
  it("app 이 없는 예전 백업은 실패 대신 경고한다", () => {
    const r = compareAppCounts(undefined, { admins: 0, notify_settings: 1 });
    expect(r.problems).toEqual([]);
    expect(r.warning).toMatch(/예전 백업/);
  });
});

describe("복원 전 비우기", () => {
  it("백업에 든 표만 비우고 cascade 를 쓰지 않는다. 예전 백업이면 기본 행을 건드리지 않는다", () => {
    expect(truncateAppSql({ notify_settings: 1, admins: 1 })).toBe('truncate table app."admins", app."notify_settings";');
    expect(truncateAppSql(undefined)).toBe("");
    expect(() => truncateAppSql({ 'x"; drop': 1 })).toThrow(/정책에 없는/);
  });
});
