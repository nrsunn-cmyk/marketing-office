import { randomUUID } from "node:crypto";
import { beforeAll, expect, it } from "vitest";
import { asUser, createDb, createUser, expectDbError, one, type Db } from "./harness";

let db: Db;
let admin: string;
let front: string;
let backend: string;
const project = "nadaum";
const taskKey = "EXAMPLE-HOME-01";
const commit = "a".repeat(40);
const invoke = <T>(user: string | null, sql: string, args: unknown[]) =>
  asUser(db, user, async (tx) => (await one<{ data: T }>(tx, `select ${sql} as data`, args)).data);

beforeAll(async () => {
  db = await createDb();
  admin = await createUser(db, "approval-admin@example.test");
  front = await createUser(db, "approval-front@example.test");
  backend = await createUser(db, "approval-backend@example.test");
  await db.query("insert into app.admins(user_id) values ($1)", [admin]);
  await invoke(admin, "public.admin_dev_bootstrap_project($1, null)", [project]);
  await invoke(admin, "public.admin_dev_set_member($1, $2, $3)", [project, "approval-front@example.test", "front"]);
  await invoke(admin, "public.admin_dev_set_member($1, $2, $3)", [project, "approval-backend@example.test", "backend"]);
});

it("CLI 요청 → 관리자 승인 → 담당 CLI 수신을 연결하고 건수를 갱신한다", async () => {
  const counts = () => invoke<Record<string, number>>(admin, "public.admin_dev_tab_counts($1)", [project]);
  const request = (actor: string | null, key: string, idem: string) => invoke<{ key: string; version: number }>(actor,
    "public.dev_cli_request_approval($1, $2, $3, $4, $5, $6)", [project, key, "합성 작업", "홈 화면 문구 검수 범위", null, idem]);
  const inbox = (actor: string) => invoke<{ approvalDecisions: Array<{ key: string; version: number; status: string }> }>(actor,
    "public.dev_cli_inbox($1)", [project]);
  const ack = (actor: string, key: string, version: number) => invoke<{ acknowledgedAt: string }>(actor,
    "public.dev_cli_ack_approval($1, $2, $3)", [project, key, version]);
  const deliveries = () => invoke<Array<{ acknowledgedAt: string | null }>>(admin, "public.admin_dev_approval_deliveries($1)", [project]);
  expect((await counts())["/admin/dev-docs/approvals"]).toBe(0);
  await expectDbError(request(null, taskKey, randomUUID()), /permission denied/);
  await expectDbError(invoke(front, "public.admin_dev_tab_counts($1)", [project]), /FORBIDDEN/);
  const idem = randomUUID();
  const submitted = await request(front, taskKey, idem);
  expect(await request(front, taskKey, idem)).toEqual({ ...submitted, replayed: true });
  await expectDbError(request(backend, taskKey, randomUUID()), /NOT_FOUND/);
  const move = (actor: string, action: string, savedCommit: string | null, path = "src/app/page.tsx") =>
    invoke<{ status: string }>(actor, "public.dev_cli_update_task($1, $2, $3, $4, $5::jsonb)",
      [project, taskKey, action, savedCommit, savedCommit ? JSON.stringify([{ path, status: "M" }]) : null]);
  await expectDbError(move(front, "start", null), /CONFLICT/);
  await expectDbError(move(front, "submit", commit, "src/app/other.tsx"), /이 상태로 바꿀 수 없습니다/);
  expect(await counts()).toMatchObject({ "/admin/dev-docs": 1, "/admin/dev-docs/approvals": 1, "/admin/dev-docs/requests": 1 });
  const decide = (actor: string) => invoke(actor, "public.admin_dev_decide_request($1, $2, 'approve', $3, null, null, null, $4)", [project, submitted.key, submitted.version, randomUUID()]);
  await expectDbError(decide(front), /FORBIDDEN/);
  await decide(admin);
  expect(await counts()).toMatchObject({ "/admin/dev-docs/approvals": 0, "/admin/dev-docs/requests": 0, "/admin/dev-docs/planned": 1 });
  expect((await inbox(backend)).approvalDecisions).toEqual([]);
  const [entry] = (await inbox(front)).approvalDecisions;
  expect(entry).toMatchObject({ key: submitted.key, status: "approved" });
  expect(await deliveries()).toEqual([expect.objectContaining({ acknowledgedAt: null })]);
  await expectDbError(ack(backend, entry!.key, entry!.version), /NOT_FOUND/);
  const receipt = await ack(front, entry!.key, entry!.version);
  expect(await ack(front, entry!.key, entry!.version)).toEqual(receipt);
  expect((await inbox(front)).approvalDecisions).toEqual([]);
  expect(await deliveries()).toEqual([expect.objectContaining({ key: entry!.key, acknowledgedAt: receipt.acknowledgedAt })]);
  await expectDbError(move(backend, "start", null), /NOT_FOUND/);
  expect((await move(front, "start", null)).status).toBe("in_progress");
  const review = await move(front, "submit", commit);
  expect(review.status).toBe("in_review");
  expect(await move(front, "submit", commit)).toEqual(review);
  expect((await counts())["/admin/dev-docs/in-progress"]).toBe(1);
});

it("담당 CLI의 파일 경로와 변경 종류를 작업 이력에 한 번만 연결한다", async () => {
  const fileTask = "EXAMPLE-FILES-01";
  await invoke(front, "public.dev_cli_request_approval($1, $2, $3, $4, $5, $6)",
    [project, fileTask, "합성 파일 연결", "동작 확인", null, randomUUID()]);
  const path = "src/합성-예시.ts";
  const record = (actor: string, path: string) => invoke<{ alreadyRecorded: boolean }>(actor,
    "public.dev_cli_record_task_files($1, $2, $3, $4::jsonb)", [project, fileTask, commit, JSON.stringify([{ path, status: "A" }])]);
  await expectDbError(record(backend, path), /NOT_FOUND/);
  await expectDbError(record(front, ".env.production.local"), /VALIDATION/);
  await expectDbError(record(front, "src/../private.txt"), /VALIDATION/);
  expect((await record(front, path)).alreadyRecorded).toBe(false);
  expect((await record(front, path)).alreadyRecorded).toBe(true);
  await expectDbError(record(front, "src/other.ts"), /CONFLICT/);
  const task = await invoke<{ status: string; events: Array<{ evidence: object[] }> }>(admin, "public.admin_dev_get_task($1, $2)", [project, fileTask]);
  expect(task.status).toBe("awaiting_approval");
  expect(task.events.filter(({ evidence }) => evidence.some((item) => "ref" in item && item.ref === path))).toHaveLength(1);
});

it("반려도 담당 CLI에 전달하고 착수를 허용하지 않는다", async () => {
  const key = "EXAMPLE-REJECT-01";
  const request = await invoke<{ key: string; version: number }>(front,
    "public.dev_cli_request_approval($1, $2, $3, $4, $5, $6)", [project, key, "합성 반려 예시", "검수 준비", null, randomUUID()]);
  await invoke(admin, "public.admin_dev_decide_request($1, $2, 'reject', $3, '검수 범위 보완', null, null, $4)",
    [project, request.key, request.version, randomUUID()]);
  const inbox = await invoke<{ approvalDecisions: unknown[] }>(front, "public.dev_cli_inbox($1)", [project]);
  expect(inbox.approvalDecisions).toContainEqual(expect.objectContaining({ key: request.key, status: "rejected" }));
  await expectDbError(invoke(front, "public.dev_cli_update_task($1, $2, 'start', null)", [project, key]), /CONFLICT/);
});
