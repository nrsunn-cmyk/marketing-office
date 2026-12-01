// DEC24-CHANNEL-OPTIONS-01 (20261201008000): 허용 범위·외부 계정 ID·성과 자동 수집, 유료 채널 실행 허용 시 한도 필수, 화면용 묶음(키 값 없음)
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

type J = Record<string, unknown>;
let db: Db;
let owner: string;
let other: string;
const as = <T = J>(uid: string, sql: string, params: unknown[] = []) => asUser(db, uid, (tx) => one<{ r: T }>(tx, `select ${sql} as r`, params)).then((x) => x.r);
const connect = (uid: string, ch: string, bud = 0, per = 0) =>
  as(uid, "public.upsert_channel_connection($1, '나다움 공식 계정', 'https://hooks.example.test/dispatch', '', $2, $3, 'synthetic-key-123')", [ch, bud, per]);
const setOpt = (uid: string, ch: string, scope: string, id: string | null = null, sched = "off") =>
  as<J>(uid, "public.set_channel_connection_options($1, $2, $3, $4)", [ch, scope, id, sched]);
const settings = (uid: string) => as<J[]>(uid, "public.list_channel_connection_settings()");

beforeAll(async () => {
  db = await createDb();
  owner = (await seedOwner(db, "ch-owner@example.test")).userId;
  other = (await seedOwner(db, "ch-other@example.test")).userId;
}, 60_000);

describe("권한", () => {
  it("두 함수: 정의자·search_path 고정, 익명 불가", async () => {
    for (const sig of ["public.set_channel_connection_options(text, text, text, text)", "public.list_channel_connection_settings()"]) {
      const p = await one<J>(db, `select p.prosecdef as d, p.proconfig as c, has_function_privilege('anon', p.oid, 'EXECUTE') as a from pg_proc p where p.oid = to_regprocedure($1)`, [sig]);
      expect([sig, p]).toEqual([sig, { d: true, c: ['search_path=""'], a: false }]);
    }
    await expectDbError(asUser(db, null, (tx) => tx.query("select public.list_channel_connection_settings()")), /permission denied/);
  });
});

describe("화면용 묶음", () => {
  it("연결 전에도 3채널을 늘 돌려주고 키 값은 없다", async () => {
    const s = await settings(owner);
    expect(s.map((x) => [x.channel, x.status, x.key_saved, x.access_scope, x.metrics_schedule])).toEqual([
      ["crm", "disconnected", false, "read_only", "off"],
      ["search_ad", "disconnected", false, "read_only", "off"],
      ["social_api", "disconnected", false, "read_only", "off"],
    ]);
    await connect(owner, "crm");
    const after = await settings(owner);
    expect(after[0]).toMatchObject({ channel: "crm", key_saved: true, account_label: "나다움 공식 계정" });
    expect(JSON.stringify(after)).not.toContain("synthetic-key-123");
  });
  it("다른 업무실의 연결은 보이지 않는다", async () => {
    const s = await settings(other);
    expect(s.every((x) => x.key_saved === false && x.status === "disconnected")).toBe(true);
  });
});

describe("옵션 저장", () => {
  it("연결이 없으면 NOT_FOUND, 기본은 읽기 전용", async () => {
    await expectDbError(setOpt(other, "search_ad", "read_only"), /NOT_FOUND/);
    await connect(owner, "search_ad");
    expect((await settings(owner))[1]).toMatchObject({ access_scope: "read_only" });
  });
  it("유료 채널은 한도 없이 실행 허용 불가, 한도 저장 뒤 허용", async () => {
    await expectDbError(setOpt(owner, "search_ad", "execute"), /월 예산 상한과 1건 최대 집행액/);
    await connect(owner, "search_ad", 500000, 600000); // 1건 > 월
    await expectDbError(setOpt(owner, "search_ad", "execute"), /월 예산 상한과 1건 최대 집행액/);
    await connect(owner, "search_ad", 500000, 50000);
    expect(await setOpt(owner, "search_ad", "execute", "123-456-7890", "daily")).toEqual({
      channel: "search_ad", access_scope: "execute", external_account_hint: "123••••••890", metrics_schedule: "daily",
    });
  });
  it("실행 허용 중에 한도를 0으로 낮추면 표 검사가 거절(어느 경로로 저장해도)", async () => {
    await expectDbError(connect(owner, "search_ad", 0, 0), /check constraint|channel_connections_paid_execute_limits/);
    await expectDbError(db.query("update public.channel_connections set per_run_limit_won = 0 where channel = 'search_ad'"), /channel_connections_paid_execute_limits/);
  });
  it("고객 관리(crm)는 비과금이라 한도 없이 실행 허용 가능", async () => {
    expect(await setOpt(owner, "crm", "execute")).toMatchObject({ access_scope: "execute" });
  });
  it("외부 계정 ID: 빈 값이면 그대로 두고, 이상한 글자는 거절", async () => {
    await setOpt(owner, "search_ad", "execute", null, "daily");
    expect((await settings(owner))[1]).toMatchObject({ external_account_hint: "123••••••890" });
    await expectDbError(setOpt(owner, "search_ad", "execute", "<script>", "daily"), /external_account_id/);
    await expectDbError(setOpt(owner, "search_ad", "everything"), /access_scope/);
    await expectDbError(setOpt(owner, "search_ad", "read_only", null, "hourly"), /metrics_schedule/);
  });
  it("바뀔 때만 감사 기록(값 원문 없이)", async () => {
    const n = async () => Number((await one<{ n: string }>(db, "select count(*) as n from public.audit_events where action = 'channel_options_changed'")).n);
    const before = await n();
    await setOpt(owner, "search_ad", "execute", null, "daily"); // 그대로
    expect(await n()).toBe(before);
    await setOpt(owner, "search_ad", "read_only", null, "off");
    expect(await n()).toBe(before + 1);
    const last = await one<{ details: J }>(db, "select details from public.audit_events where action = 'channel_options_changed' order by seq desc limit 1");
    expect(JSON.stringify(last.details)).not.toContain("123-456-7890");
  });
  it("연결을 끊으면 허용 범위가 읽기 전용으로 돌아가고 키도 없어진다", async () => {
    await setOpt(owner, "crm", "execute");
    await as(owner, "public.disconnect_channel_connection('crm')");
    expect((await settings(owner))[0]).toMatchObject({ status: "disconnected", key_saved: false, access_scope: "read_only" });
    // 다시 연결해도 예전 자동 수집·가린 ID 가 살아나지 않는다(Tester 관찰)
    await setOpt(owner, "search_ad", "execute", "998877665544", "daily");
    await as(owner, "public.disconnect_channel_connection('search_ad')");
    expect((await settings(owner))[1]).toMatchObject({ status: "disconnected", access_scope: "read_only", metrics_schedule: "off", external_account_hint: "" });
    await connect(owner, "search_ad", 500000, 50000);
    expect((await settings(owner))[1]).toMatchObject({ access_scope: "read_only", metrics_schedule: "off", external_account_hint: "" });
    await expectDbError(setOpt(owner, "crm", "execute"), /연결이 끊긴 채널/);
  });
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
const ROLLBACK = join(import.meta.dirname, "..", "..", "..", "..", "..", "Plan", "Claude-Backend-20261201", "DEC24-CHANNEL-OPTIONS", "rollback_20261201008000.sql");
const hasRollback = (() => { try { readFileSync(ROLLBACK); return true; } catch { return false; } })();
// 되돌림 SQL 은 이 PC 의 Plan 폴더에만 있다(CI 에는 없어 건너뜀)
describe.skipIf(!hasRollback)("되돌림", () => {
  it("칸·함수가 사라지고 연결 행·키는 남는다, 기존 저장 함수는 그대로 동작", async () => {
    await db.exec(readFileSync(ROLLBACK, "utf8").replace(/^delete from supabase_migrations.*$/m, ""));
    const r = await one<J>(db, `select (select count(*)::int from information_schema.columns where table_name = 'channel_connections' and column_name in ('access_scope','external_account_hint','metrics_schedule')) as cols,
      to_regprocedure('public.list_channel_connection_settings()')::text as f`);
    expect(r).toEqual({ cols: 0, f: null });
    expect(Number((await one<{ n: string }>(db, "select count(*) as n from public.channel_connections")).n)).toBeGreaterThan(0);
    await connect(owner, "social_api", 0, 0);
  });
});
