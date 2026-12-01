// DEV-TASKS-SYNC-01 (20261201003000): 점유판 → 개발 문서 관리 작업 표 동기화
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

type J = Record<string, unknown>;
let db: Db;
let adminId: string;
const member: Record<string, string> = {};
const P = "nadaum";
const as = <T = J>(uid: string, sql: string, params: unknown[] = []) => asUser(db, uid, async (tx) => (await one<{ r: T }>(tx, `select ${sql} as r`, params)).r);
const syncAs = (role: string, tasks: unknown[]) => as<J>(member[role]!, "public.dev_cli_sync_tasks($1, $2::jsonb)", [P, JSON.stringify(tasks)]);
const task = (key: string) => one<{ status: string; title: string; role_code: string | null; source: string; version: number; completed_at: string | null }>(
  db, "select status, title, role_code, source, version, completed_at from app.dev_tasks where task_key = $1", [key]);
const events = (key: string) =>
  db.query<{ kind: string; from_status: string | null; to_status: string | null; actor: string }>(
    "select e.kind, e.from_status, e.to_status, e.actor from app.dev_task_events e join app.dev_tasks t on t.id = e.task_id where t.task_key = $1 order by e.id", [key]).then((r) => r.rows);

beforeAll(async () => {
  db = await createDb();
  adminId = (await seedOwner(db, "ts-admin@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성 관리자')", [adminId]);
  await as(adminId, "public.admin_dev_bootstrap_project($1, null)", [P]);
  member.master = adminId;
  for (const role of ["backend", "front"]) {
    member[role] = (await seedOwner(db, `ts-${role}@example.test`)).userId;
    await as(adminId, "public.admin_dev_set_member($1, $2, $3)", [P, `ts-${role}@example.test`, role]);
  }
}, 60_000);

describe("권한", () => {
  it("master·backend 만, front·비멤버·익명은 못 한다", async () => {
    expect(await syncAs("backend", [])).toMatchObject({ created: 0 });
    expect(await syncAs("master", [])).toMatchObject({ created: 0 });
    await expectDbError(syncAs("front", []), /FORBIDDEN/);
    const outsider = (await seedOwner(db, "ts-out@example.test")).userId;
    await expectDbError(as(outsider, "public.dev_cli_sync_tasks($1, '[]'::jsonb)", [P]), /NOT_FOUND/); // 비멤버에게는 프로젝트를 숨긴다(기존 규칙)
    await expectDbError(asUser(db, null, (tx) => tx.query("select public.dev_cli_sync_tasks('nadaum', '[]'::jsonb)")), /permission denied/);
  });
  it("배열이 아니거나 500줄 넘으면 VALIDATION", async () => {
    await expectDbError(as(member.backend!, "public.dev_cli_sync_tasks($1, '{}'::jsonb)", [P]), /VALIDATION/);
    const many = Array.from({ length: 501 }, (_, i) => ({ key: `BULK-${i}`, title: "t", status: "done" }));
    await expectDbError(syncAs("backend", many), /VALIDATION/);
  });
});

describe("동기화", () => {
  it("새 작업을 만들고 출처 workboard, 역할·세션, 이력(sync:workboard)", async () => {
    const r = await syncAs("backend", [
      { key: "SYNC-A-01", title: "가 작업", role: "backend", session: "Claude(Backend) CC-BACK-01", status: "in_progress" },
      { key: "SYNC-B-01", title: "나 작업", role: "front", session: "Claude(Front)", status: "done" },
      { key: "SYNC-C-01", title: "역할 모름", role: "unknown-role", session: "x", status: "in_progress" },
    ]);
    expect(r).toEqual({ created: 3, updated: 0, unchanged: 0, invalid: 0, skippedManual: [], rejected: [] });
    expect(await task("SYNC-A-01")).toMatchObject({ status: "in_progress", role_code: "backend", source: "workboard", completed_at: null });
    expect((await task("SYNC-B-01")).completed_at).not.toBeNull();
    expect((await task("SYNC-C-01")).role_code).toBeNull();
    expect(await events("SYNC-A-01")).toEqual([{ kind: "created", from_status: null, to_status: "in_progress", actor: "sync:workboard" }]);
  });
  it("다시 보내면 바뀐 것만 갱신: 완료로 옮기면 completed, 같으면 그대로", async () => {
    const r = await syncAs("backend", [
      { key: "SYNC-A-01", title: "가 작업", role: "backend", session: "Claude(Backend) CC-BACK-01", status: "done" },
      { key: "SYNC-B-01", title: "나 작업", role: "front", session: "Claude(Front)", status: "done" },
    ]);
    expect(r).toMatchObject({ created: 0, updated: 1, unchanged: 1 });
    const a = await task("SYNC-A-01");
    expect([a.status, a.version, a.completed_at !== null]).toEqual(["done", 2, true]);
    expect((await events("SYNC-A-01")).at(-1)).toEqual({ kind: "completed", from_status: "in_progress", to_status: "done", actor: "sync:workboard" });
    // 다시 진행 중이 되면 reopened, 완료 시각은 지운다
    await syncAs("backend", [{ key: "SYNC-A-01", title: "가 작업", role: "backend", session: "Claude(Backend) CC-BACK-01", status: "in_progress" }]);
    expect((await events("SYNC-A-01")).at(-1)?.kind).toBe("reopened");
    expect((await task("SYNC-A-01")).completed_at).toBeNull();
  });
  it("관리자 화면에서 만든 작업(manual)은 같은 번호라도 바꾸지 않는다", async () => {
    await as(adminId, "public.admin_dev_upsert_task($1, $2::jsonb, null, $3)", [P, JSON.stringify({ key: "MANUAL-01", title: "손으로 만든 작업" }), randomUUID()]);
    const before = await task("MANUAL-01");
    const r = await syncAs("backend", [{ key: "MANUAL-01", title: "점유판 제목", role: "backend", status: "done" }]);
    expect(r).toMatchObject({ created: 0, updated: 0, skippedManual: ["MANUAL-01"] });
    expect(await task("MANUAL-01")).toEqual(before);
  });
  it("형식이 틀린 줄은 invalid 로 세고, 비밀값 모양 줄은 그 줄만 건너뛴다(나머지는 들어간다)", async () => {
    const r = await syncAs("backend", [
      { key: "bad key", title: "x", status: "done" },
      { key: "SYNC-D-01", title: "", status: "done" },
      { key: "SYNC-E-01", title: "x", status: "planned" },
      { key: "SYNC-F-01", title: "password: hunter2 넣음", status: "done" },
      { key: "sync-g-01", title: "소문자 번호는 대문자로", status: "done" },
    ]);
    expect(r).toMatchObject({ created: 1, invalid: 3, rejected: ["SYNC-F-01"] });
    expect((await task("SYNC-G-01")).title).toBe("소문자 번호는 대문자로");
    expect((await db.query("select 1 from app.dev_tasks where task_key = 'SYNC-F-01'")).rows).toEqual([]);
  });
  it("관리자 한눈에 보기 건수에 바로 잡힌다", async () => {
    const o = await as<{ counts: Record<string, number> }>(adminId, "public.admin_dev_overview($1)", [P]);
    expect(o.counts.in_progress).toBeGreaterThanOrEqual(1);
    expect(o.counts.done).toBeGreaterThanOrEqual(1);
  });
});
