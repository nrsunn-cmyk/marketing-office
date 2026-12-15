/**
 * ADM-C2-IMPL-01: 관리자 AI 사용량 읽기(20261204001000_admin_ai_usage) 시험. 모든 값은 합성이다.
 * 실행 기록은 관리자 연결로 바로 넣는다(브리프 외래키는 이 시험의 관심이 아니라 replica 모드로 잠시 끈다).
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  asUser,
  createDb,
  expectDbError,
  one,
  seedOwner,
  type Db,
  type Fixture,
  type Tx,
} from "./harness";

let db: Db;
let a: Fixture; // 관리자
let b: Fixture; // 일반 사용자
const KST_TODAY = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(
    new Date(),
  );

type Run = {
  ws: string;
  by: string;
  provider?: string;
  model?: string;
  status: string;
  at: string;
  est?: number;
  cost?: number | null;
  inT?: number | null;
  outT?: number | null;
  accepted?: boolean;
};
const kstDay0 =
  "(((now() at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul')";
/** 오늘 건: now() 보다 n 앞이되 한국 0시 앞으로는 넘어가지 않는다(자정 직후 실행에도 어제로 새지 않게) */
const recent = (n: string) => `greatest(now() - interval '${n}', ${kstDay0})`;
/** at 은 SQL 시각 식(예: "now() - interval '1 minute'") */
async function addRun(r: Run) {
  const done = r.status !== "reserved";
  await db.query(
    `insert into brief_copy_runs (workspace_id, brief_id, brief_revision, provider, model, cost_estimate_usd_micro, input_hash, status, variants,
       finished_at, input_tokens, output_tokens, cost_usd_micro, accepted_variant, accepted_at, created_by, created_at)
     values ($1, $2, 1, $3, $4, $5, $6, $7, $8, ${done ? "now()" : "null"}, $9, $10, $11, $12, $13, $14, ${r.at})`,
    [
      r.ws,
      randomUUID(),
      r.provider ?? "anthropic",
      r.model ?? "claude-sonnet-5-5",
      r.est ?? 900,
      "0".repeat(64),
      r.status,
      r.status === "succeeded" ? JSON.stringify([{ text: "합성" }]) : null,
      r.inT ?? null,
      r.outT ?? null,
      done ? (r.cost ?? 0) : null,
      r.accepted ? 1 : null,
      r.accepted ? new Date().toISOString() : null,
      r.by,
    ],
  );
}

beforeAll(async () => {
  db = await createDb();
  a = await seedOwner(db, "ai-admin-a@example.test");
  b = await seedOwner(db, "ai-user-b@example.test");
  await db.query(
    "insert into app.admins (user_id, note) values ($1, '합성 관리자')",
    [a.userId],
  );
  await db.query("set session_replication_role = replica");
  const B = { ws: b.workspaceId, by: b.userId };
  // 오늘(한국 날짜) b 업무실: anthropic 성공 2(1개 채택)·검사 탈락 1·거절 1·실패 1·진행 중 1·멈춤 1, openai 성공 1
  await addRun({
    ...B,
    status: "succeeded",
    at: recent("1 minute"),
    cost: 1000,
    inT: 100,
    outT: 200,
    accepted: true,
  });
  await addRun({
    ...B,
    status: "succeeded",
    at: recent("2 minutes"),
    cost: 2000,
    inT: 300,
    outT: 400,
  });
  await addRun({
    ...B,
    status: "rejected",
    at: recent("3 minutes"),
    cost: 500,
    inT: 10,
    outT: 20,
  });
  await addRun({
    ...B,
    status: "refused",
    at: recent("4 minutes"),
    cost: 0,
  });
  await addRun({
    ...B,
    status: "failed",
    at: recent("5 minutes"),
    cost: 0,
  });
  await addRun({
    ...B,
    status: "reserved",
    at: recent("1 minute"),
    est: 700,
  });
  await addRun({
    ...B,
    status: "reserved",
    at: recent("11 minutes"),
    est: 800,
  });
  await addRun({
    ...B,
    provider: "openai",
    model: "gpt-x",
    status: "succeeded",
    at: recent("1 minute"),
    cost: 3000,
    inT: 1,
    outT: 2,
  });
  // 한국 날짜 어제 끝 1초 전(오늘 범위 밖), 지난달 마지막 1초(이번 달 밖)
  const kstMonth0 =
    "(date_trunc('month', (now() at time zone 'Asia/Seoul')::date::timestamp) at time zone 'Asia/Seoul')";
  await addRun({
    ...B,
    status: "succeeded",
    at: `${kstDay0} - interval '1 second'`,
    cost: 40000,
  });
  await addRun({
    ...B,
    status: "succeeded",
    at: `${kstMonth0} - interval '1 second'`,
    cost: 99000,
  });
  await db.query("set session_replication_role = origin");
}, 60_000);

const asA = <T>(fn: (tx: Tx) => Promise<T>) => asUser(db, a.userId, fn);
const asB = <T>(fn: (tx: Tx) => Promise<T>) => asUser(db, b.userId, fn);
const asAnon = <T>(fn: (tx: Tx) => Promise<T>) => asUser(db, null, fn);
const logCount = async () =>
  (
    await one<{ n: number }>(
      db,
      "select count(*)::int as n from admin_access_log",
    )
  ).n;
const lastLog = () =>
  one<{ rpc: string; params: Record<string, unknown>; row_count: number }>(
    db,
    "select rpc, params, row_count from admin_access_log order by seq desc limit 1",
  );

describe("관리자 AI 사용량 거절", () => {
  it("일반 사용자 FORBIDDEN·기록 0, 익명은 실행 권한 없음", async () => {
    const before = await logCount();
    const t = KST_TODAY();
    await expectDbError(
      asB((tx) => tx.query(`select * from admin_ai_usage('${t}', '${t}')`)),
      /FORBIDDEN: 관리자만 볼 수 있습니다/,
    );
    await expectDbError(
      asB((tx) => tx.query("select * from admin_ai_month_status()")),
      /FORBIDDEN: 관리자만 볼 수 있습니다/,
    );
    expect(await logCount()).toBe(before);
    await expectDbError(
      asAnon((tx) => tx.query(`select * from admin_ai_usage('${t}', '${t}')`)),
      /permission denied/,
    );
    await expectDbError(
      asAnon((tx) => tx.query("select * from admin_ai_month_status()")),
      /permission denied/,
    );
  });

  it("기간 검사: 끝일 < 시작일, 366일 초과", async () => {
    await expectDbError(
      asA((tx) =>
        tx.query("select * from admin_ai_usage('2026-12-04', '2026-12-03')"),
      ),
      /기간은 시작일/,
    );
    await expectDbError(
      asA((tx) =>
        tx.query("select * from admin_ai_usage('2025-01-01', '2026-12-04')"),
      ),
      /최대 366일/,
    );
    // ADM-C2-PERIOD-366-FIX-01: 끝일 포함 366일(차이 365)은 통과, 367일(차이 366)은 거절
    await asA((tx) =>
      tx.query("select * from admin_ai_usage('2025-12-04', '2026-12-04')"),
    );
    await expectDbError(
      asA((tx) =>
        tx.query("select * from admin_ai_usage('2025-12-03', '2026-12-04')"),
      ),
      /끝일 포함 최대 366일/,
    );
  });
});

describe("기간 집계 admin_ai_usage", () => {
  it("오늘: 업무실×공급자×모델 묶음, 상태 개수, 진행 중/멈춤 10분 기준, 예약은 추정 비용, 어제 건 제외, 기록 1행", async () => {
    const t = KST_TODAY();
    // 한국 0시~0시 10분에는 오늘 안에 10분 넘은 예약이 있을 수 없어 멈춤 건이 진행 중으로 잡힌다(RPC 와 같은 now())
    let early = false;
    const rows = (
      await asA(async (tx) => {
        early = (
          await tx.query<{ e: boolean }>(
            `select now() < ${kstDay0} + interval '10 minutes' as e`,
          )
        ).rows[0]!.e;
        return tx.query<Record<string, unknown>>(
          "select * from admin_ai_usage($1, $1)",
          [t],
        );
      })
    ).rows.filter((r) => r.workspace_id === b.workspaceId);
    expect(rows.map((r) => `${r.provider}/${r.model}`)).toEqual([
      "anthropic/claude-sonnet-5-5",
      "openai/gpt-x",
    ]);
    const an = rows[0]!;
    expect(an).toMatchObject({
      workspace_name: "내 업무실",
      runs: 7,
      succeeded: 2,
      rejected: 1,
      refused: 1,
      failed: 1,
      in_progress: early ? 2 : 1,
      stuck: early ? 0 : 1,
      accepted: 1,
    });
    expect(Number(an.input_tokens)).toBe(410);
    expect(Number(an.output_tokens)).toBe(620);
    // 마감 1000+2000+500 + 예약 추정 700+800
    expect(Number(an.cost_usd_micro)).toBe(5000);
    expect(rows[1]).toMatchObject({ runs: 1, succeeded: 1, stuck: 0 });
    expect(Object.keys(an).sort()).toEqual([
      "accepted",
      "cost_usd_micro",
      "failed",
      "in_progress",
      "input_tokens",
      "model",
      "output_tokens",
      "provider",
      "refused",
      "rejected",
      "runs",
      "stuck",
      "succeeded",
      "workspace_id",
      "workspace_name",
    ]);
    expect(await lastLog()).toMatchObject({
      rpc: "admin_ai_usage",
      params: { from: t, to: t },
      row_count: 2,
    });
  });

  it("실행이 없는 업무실은 행이 없다(관리자 a 업무실)", async () => {
    const t = KST_TODAY();
    const rows = (
      await asA((tx) =>
        tx.query<Record<string, unknown>>(
          "select * from admin_ai_usage($1, $1)",
          [t],
        ),
      )
    ).rows;
    expect(rows.some((r) => r.workspace_id === a.workspaceId)).toBe(false);
  });
});

describe("이번 달 상태 admin_ai_month_status", () => {
  it("이번 달 비용(지난달 제외)·상한 20 USD, 오늘 횟수(어제 제외)·하루 30, 실행 없는 업무실도 0으로, 기록 1행", async () => {
    const rows = (
      await asA((tx) =>
        tx.query<Record<string, unknown>>(
          "select * from admin_ai_month_status()",
        ),
      )
    ).rows;
    const rb = rows.find((r) => r.workspace_id === b.workspaceId)!;
    // 어제 끝 건(40000)은 이번 달이 1일이 아니면 이번 달에 든다
    const kstDate = Number(KST_TODAY().slice(8, 10));
    const month = 5000 + 3000 + (kstDate === 1 ? 0 : 40000);
    expect(Number(rb.month_cost_usd_micro)).toBe(month);
    expect(Number(rb.monthly_cap_usd_micro)).toBe(20_000_000);
    expect(rb).toMatchObject({ today_runs: 8, daily_runs_limit: 30 });
    const ra = rows.find((r) => r.workspace_id === a.workspaceId)!;
    expect(Number(ra.month_cost_usd_micro)).toBe(0);
    expect(ra.today_runs).toBe(0);
    expect(await lastLog()).toMatchObject({
      rpc: "admin_ai_month_status",
      row_count: rows.length,
    });
  });
});
