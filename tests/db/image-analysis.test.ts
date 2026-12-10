/**
 * AUTOKIT-IMG-IMPL-01: 자료실 이미지 AI 분석 기록·한도·공용 월 상한(20261211010000_image_analysis) 시험. 모든 값은 합성이다.
 * 외부 호출은 없다(DB 는 예약·마감·한도만 맡는다).
 * PGlite 는 연결이 하나라 진짜 동시 예약은 여기서 돌릴 수 없다. 두 예약 함수가 같은 업무실 행 잠금을 먼저 거는지만 정의문으로 확인한다
 * (실제 동시 실행은 PG17 격리 스택 검수 몫).
 */
import { createHmac, randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { STRATEGY_TEMPLATE_VERSION } from "@/contracts/p2-strategy";
import { IMAGE_ANALYSIS_LIMITS } from "@/domain/image-analysis";
import { buildStrategyDraft } from "@/domain/strategy";
import { asUser, createDb, expectDbError, newKey, one, seedOwner, type Db, type Fixture, type Tx } from "./harness";

let db: Db;
let a: Fixture;
let b: Fixture;
let secret: string;
let strategyTpl: string;
const sign = (purpose: string, message: string, key = secret) => createHmac("sha256", key).update(`${purpose}|${message}`, "utf8").digest("hex");
const hash = (n: number) => n.toString(16).padStart(64, "0");
const MODEL = ["anthropic", "claude-sonnet-5-5"] as const;
// 예약 추정 = 6000 × 2 + 2000 × 10 = 32000 마이크로달러(Sonnet 5.5 요금)
const EST = 32000;

const RESULT = {
  summary: "합성 이미지 설명",
  altText: "합성 대체 텍스트",
  tags: ["합성"],
  colors: ["#112233"],
  mood: "차분함",
  brandCheck: [],
  channelFit: { blog: "본문 사진", instagram: "피드 첫 장", threads: "글 첨부" },
};

beforeAll(async () => {
  db = await createDb();
  a = await seedOwner(db, "img-owner-a@example.test");
  b = await seedOwner(db, "img-owner-b@example.test");
  secret = (await one<{ value: string }>(db, "select value from app.server_secrets where name = 'brief_copy_signing'")).value;
  strategyTpl = (await one<{ id: string }>(db, "select id from templates where key = $1", [STRATEGY_TEMPLATE_VERSION])).id;
  await asUser(db, a.userId, (tx) =>
    tx.query("select approve_company_profile_version($1, 'approved', coalesce((select max(seq) from company_profile_approvals where company_profile_version_id = $1), 0))", [a.profileA1]),
  );
}, 60_000);

const asA = <T>(fn: (tx: Tx) => Promise<T>) => asUser(db, a.userId, fn);
const asB = <T>(fn: (tx: Tx) => Promise<T>) => asUser(db, b.userId, fn);
const asAnon = <T>(fn: (tx: Tx) => Promise<T>) => asUser(db, null, fn);

/** 관리자 연결로 파일 자산 1개(기본: 저장 끝난 PNG 1KB) */
const addImage = async (f: Fixture, o: { mime?: string; bytes?: number; status?: string; deleted?: boolean } = {}) => {
  const id = (await one<{ id: string }>(
    db,
    "insert into source_assets (workspace_id, project_id, kind, file_name, object_key, mime, bytes, upload_status) values ($1, $2, 'file', 'x', $3, $4, $5, $6) returning id",
    [f.workspaceId, f.projectA, `k/${randomUUID()}/original`, o.mime ?? "image/png", o.bytes ?? 1024, o.status ?? "stored"],
  )).id;
  // 휴지통은 정해진 함수로만 넣을 수 있다(asset_library_v2_guard)
  if (o.deleted) await assetCall(f, "trash_source_asset", id);
  return id;
};
const assetCall = (f: Fixture, fn: string, id: string) => asUser(db, f.userId, (tx) => tx.query(`select ${fn}($1)`, [id]));

const reserve = (tx: Tx, assetId: string, h: string, o: { provider?: string; model?: string; sig?: string | null; at?: number; purpose?: string } = {}) => {
  const [provider, model] = [o.provider ?? MODEL[0], o.model ?? MODEL[1]];
  const at = o.at ?? Date.now();
  const sig = o.sig === undefined ? sign(o.purpose ?? "img_reserve", [assetId, h, provider, model, at].join("|")) : o.sig;
  return one<{ run_id: string; reused: boolean }>(tx, "select * from reserve_image_analysis_run($1, $2, $3, $4, $5, $6)", [assetId, h, provider, model, at, sig]);
};
const finish = (tx: Tx, runId: string, status: string, result: unknown, o: { problems?: unknown; err?: string | null; inT?: number; outT?: number; cost?: number; sig?: string | null } = {}) => {
  const rt = result === null ? null : JSON.stringify(result);
  const pt = o.problems === undefined ? null : JSON.stringify(o.problems);
  const [inT, outT, cost] = [o.inT ?? 1500, o.outT ?? 500, o.cost ?? 8000];
  const sig = o.sig === undefined ? sign("img_finish", [runId, status, rt ?? "", pt ?? "", o.err ?? "", inT, outT, cost].join("|")) : o.sig;
  return tx.query("select finish_image_analysis_run($1, $2, $3, $4, $5, $6, $7, $8, $9)", [runId, status, rt, pt, o.err ?? null, inT, outT, cost, sig]);
};
/** 1분 규칙을 피하려고 이 자산의 기록 시각을 2분 앞으로 민다 */
const age = (assetId: string) => db.query("update image_analysis_runs set created_at = created_at - interval '2 minutes' where asset_id = $1", [assetId]);
/** 업무실의 이번 달·오늘 이미지 기록을 지운다(한도 시험 사이 정리) */
const clearRuns = (f: Fixture) =>
  db.query("delete from image_analysis_runs where workspace_id = $1", [f.workspaceId]).then(() => db.query("delete from brief_copy_runs where workspace_id = $1", [f.workspaceId]));

describe("정상 흐름", () => {
  it("예약 → 성공 마감 → 같은 입력 10분 안 재사용 → 본인만 읽음", async () => {
    const id = await addImage(a);
    const r = await asA((tx) => reserve(tx, id, hash(1)));
    expect(r.reused).toBe(false);
    await asA((tx) => finish(tx, r.run_id, "succeeded", RESULT));
    const again = await asA((tx) => reserve(tx, id, hash(1)));
    expect(again).toEqual({ run_id: r.run_id, reused: true });
    const mine = await asA((tx) => tx.query<{ status: string; result: unknown; cost_usd_micro: string }>("select status, result, cost_usd_micro from image_analysis_runs where id = $1", [r.run_id]));
    expect(mine.rows[0]).toMatchObject({ status: "succeeded", result: RESULT });
    expect((await asB((tx) => tx.query("select 1 from image_analysis_runs where id = $1", [r.run_id]))).rows).toHaveLength(0);
    await expectDbError(asAnon((tx) => tx.query("select 1 from image_analysis_runs")), /permission denied/);
    await clearRuns(a);
  });

  it("검사 탈락·거절·실패는 결과 없이 기록하고 재사용하지 않는다", async () => {
    const id = await addImage(a);
    for (const st of ["rejected", "refused", "failed"] as const) {
      const r = await asA((tx) => reserve(tx, id, hash(10)));
      expect(r.reused).toBe(false);
      await asA((tx) => finish(tx, r.run_id, st, null, st === "rejected" ? { problems: ["형식"] } : st === "failed" ? { err: "TIMEOUT" } : {}));
      await age(id);
    }
    expect((await one<{ n: number }>(db, "select count(*)::int as n from image_analysis_runs where asset_id = $1 and result is null and status <> 'reserved'", [id])).n).toBe(3);
    await clearRuns(a);
  });
});

describe("대상 조건(예약 전에 거절)", () => {
  it("GIF·5MB 초과·업로드 미완료·휴지통·메모는 VALIDATION, 남의 자산은 NOT_FOUND, anon 거절", async () => {
    for (const o of [{ mime: "image/gif" }, { mime: "application/pdf" }, { bytes: IMAGE_ANALYSIS_LIMITS.maxBytes + 1 }, { status: "pending" }, { deleted: true }]) {
      const id = await addImage(a, o);
      await expectDbError(asA((tx) => reserve(tx, id, hash(2))), /VALIDATION/);
    }
    const ok5 = await addImage(a, { mime: "image/webp", bytes: IMAGE_ANALYSIS_LIMITS.maxBytes });
    await expect(asA((tx) => reserve(tx, ok5, hash(2)))).resolves.toMatchObject({ reused: false });
    const memo = (await one<{ id: string }>(db, "insert into source_assets (workspace_id, project_id, kind, text_content, upload_status) values ($1, $2, 'text', 'x', 'stored') returning id", [a.workspaceId, a.projectA])).id;
    await expectDbError(asA((tx) => reserve(tx, memo, hash(2))), /VALIDATION/);
    const other = await addImage(b);
    await expectDbError(asA((tx) => reserve(tx, other, hash(2))), /NOT_FOUND/);
    await expectDbError(asAnon((tx) => reserve(tx, other, hash(2))), /NOT_AUTHENTICATED|permission denied/);
    await expectDbError(asA((tx) => reserve(tx, ok5, hash(3), { model: "gpt-unknown" })), /VALIDATION/);
    await expectDbError(asA((tx) => reserve(tx, ok5, "xyz")), /VALIDATION/);
    await clearRuns(a);
  });
});

describe("서버 서명", () => {
  it("서명 없음·다른 키·문구용(reserve) 서명·오래된 서명 예약 거절, 위장 마감 거절", async () => {
    const id = await addImage(a);
    await expectDbError(asA((tx) => reserve(tx, id, hash(4), { sig: null })), /BAD_SIGNATURE/);
    await expectDbError(asA((tx) => reserve(tx, id, hash(4), { sig: sign("img_reserve", "x", "other-key-0123456789") })), /BAD_SIGNATURE/);
    await expectDbError(asA((tx) => reserve(tx, id, hash(4), { purpose: "reserve" })), /BAD_SIGNATURE/);
    await expectDbError(asA((tx) => reserve(tx, id, hash(4), { at: Date.now() - 600_000 })), /BAD_SIGNATURE/);
    const r = await asA((tx) => reserve(tx, id, hash(4)));
    await expectDbError(asA((tx) => finish(tx, r.run_id, "succeeded", RESULT, { sig: null })), /BAD_SIGNATURE/);
    await expectDbError(asA((tx) => finish(tx, r.run_id, "succeeded", RESULT, { cost: 0, sig: sign("img_finish", [r.run_id, "succeeded", JSON.stringify(RESULT), "", "", 1500, 500, 8000].join("|")) })), /BAD_SIGNATURE/);
    await clearRuns(a);
  });

  it("마감 규칙: 두 번 마감·성공인데 결과 없음·실패인데 결과·배열 결과·사용량 범위·남의 기록", async () => {
    const id = await addImage(a);
    const r = await asA((tx) => reserve(tx, id, hash(5)));
    await expectDbError(asA((tx) => finish(tx, r.run_id, "succeeded", null)), /VALIDATION/);
    await expectDbError(asA((tx) => finish(tx, r.run_id, "failed", RESULT)), /VALIDATION/);
    await expectDbError(asA((tx) => finish(tx, r.run_id, "succeeded", [RESULT])), /VALIDATION/);
    await expectDbError(asA((tx) => finish(tx, r.run_id, "succeeded", RESULT, { cost: 5_000_001 })), /VALIDATION/);
    await expectDbError(asB((tx) => finish(tx, r.run_id, "succeeded", RESULT)), /NOT_FOUND/);
    await asA((tx) => finish(tx, r.run_id, "succeeded", RESULT));
    await expectDbError(asA((tx) => finish(tx, r.run_id, "succeeded", RESULT)), /INVALID_TRANSITION/);
    await clearRuns(a);
  });

  it("직접 쓰기는 모두 거절", async () => {
    const id = await addImage(a);
    await expectDbError(
      asA((tx) => tx.query("insert into image_analysis_runs (workspace_id, asset_id, provider, model, cost_estimate_usd_micro, input_hash, created_by) values ($1, $2, 'anthropic', 'claude-sonnet-5-5', 0, $3, $4)", [a.workspaceId, id, hash(6), a.userId])),
      /permission denied/,
    );
    const r = await asA((tx) => reserve(tx, id, hash(6)));
    await expectDbError(asA((tx) => tx.query("update image_analysis_runs set cost_usd_micro = 0 where id = $1", [r.run_id])), /permission denied/);
    await expectDbError(asA((tx) => tx.query("delete from image_analysis_runs where id = $1", [r.run_id])), /permission denied/);
    await clearRuns(a);
  });
});

describe("한도", () => {
  it("DB 한도 숫자가 서버 상수와 같다", async () => {
    const l = await one<{ daily_runs: number; asset_interval: string; reuse_window: string; estimate_input_tokens: number; estimate_output_tokens: number; max_bytes: number }>(
      db, "select daily_runs, asset_interval::text, reuse_window::text, estimate_input_tokens, estimate_output_tokens, max_bytes from app.image_analysis_limits()");
    expect(l).toEqual({
      daily_runs: IMAGE_ANALYSIS_LIMITS.dailyRuns,
      asset_interval: "00:01:00",
      reuse_window: "00:10:00",
      estimate_input_tokens: IMAGE_ANALYSIS_LIMITS.estimateInputTokens,
      estimate_output_tokens: IMAGE_ANALYSIS_LIMITS.estimateOutputTokens,
      max_bytes: IMAGE_ANALYSIS_LIMITS.maxBytes,
    });
  });

  it("같은 자산 1분 1번, 업무실 하루 20번", async () => {
    const id = await addImage(a);
    await asA((tx) => reserve(tx, id, hash(7)));
    await expectDbError(asA((tx) => reserve(tx, id, hash(8))), /RATE_LIMITED/);
    await age(id);
    await expect(asA((tx) => reserve(tx, id, hash(8)))).resolves.toMatchObject({ reused: false });
    await clearRuns(a);
    for (let i = 0; i < IMAGE_ANALYSIS_LIMITS.dailyRuns; i++) {
      const x = await addImage(a);
      await asA((tx) => reserve(tx, x, hash(100 + i)));
    }
    const last = await addImage(a);
    await expectDbError(asA((tx) => reserve(tx, last, hash(99))), /RATE_LIMITED: 오늘 이미지 설명 분석 횟수\(20번\)를 모두 사용했습니다/);
    // 다른 업무실은 영향 없음
    const bImg = await addImage(b);
    await expect(asB((tx) => reserve(tx, bImg, hash(99)))).resolves.toMatchObject({ reused: false });
    await clearRuns(a);
    await clearRuns(b);
  });
});

/** 승인 전략 → 퍼널 → 카드 → 브리프(p2-brief-ai 시험의 준비와 같음) */
async function setupBrief(f: Fixture) {
  return asUser(db, f.userId, async (tx) => {
    const taskId = (await one<{ id: string }>(tx, "insert into tasks (workspace_id, project_id, type, template_id, idempotency_key) values ($1, $2, 'strategy', $3, $4) returning id", [f.workspaceId, f.projectA, strategyTpl, newKey()])).id;
    const input = {
      templateVersion: STRATEGY_TEMPLATE_VERSION,
      projectId: f.projectA,
      profile: { id: f.profileA1, version: 1, projectId: f.projectA, clientId: f.clientA, projectKind: "client" },
      sections: { goals: { facts: [{ text: "합성 목표", sources: [{ kind: "profile", profileId: f.profileA1, version: 1 }] }], inferences: [] } },
      unknowns: [],
    };
    const d = buildStrategyDraft(input);
    if (!d.ok) throw new Error(JSON.stringify(d.issues));
    const g = await one<{ artifact_id: string; version_id: string }>(tx, "select * from generate_strategy($1, $2, $3, $4, $5)", [taskId, newKey(), f.profileA1, JSON.stringify(input), JSON.stringify(d.result)]);
    await tx.query("select decide_version($1, $2, 'approved', null)", [g.artifact_id, g.version_id]);
    const fn = await one<{ funnel_id: string }>(tx, "select * from create_funnel($1)", [g.artifact_id]);
    const stage = await one<{ id: string }>(tx, "select id from funnel_stages where funnel_id = $1 and stage_key = 'awareness'", [fn.funnel_id]);
    const item = await one<{ id: string }>(tx, "select add_funnel_item($1, 'content', '합성 카드', null, null, 'planned', null, null) as id", [stage.id]);
    return (await one<{ brief_id: string }>(tx, "select * from create_content_brief($1, 'blog', '합성 브리프', null, null, null, '{}')", [item.id])).brief_id;
  });
}
const reserveBrief = (tx: Tx, briefId: string, revision: number, h: string) => {
  const at = Date.now();
  return one<{ run_id: string }>(tx, "select * from reserve_brief_copy_run($1, $2, $3, 'anthropic', 'claude-sonnet-5-5', '{}'::uuid[], $4, $5)", [
    briefId, revision, h, at, sign("reserve", [briefId, revision, h, "anthropic", "claude-sonnet-5-5", "", at].join("|")),
  ]);
};

describe("월 비용 상한 공용(20달러, 문구 + 이미지)", () => {
  it("문구 비용으로 상한이 차면 이미지 예약이 막히고, 이미지 비용으로 차면 문구 예약이 막힌다", async () => {
    const briefId = await setupBrief(a);
    const revision = (await one<{ revision: number }>(db, "select revision from content_briefs where id = $1", [briefId])).revision;
    // 문구 기록 1건을 상한 - (이미지 추정 - 1) 비용으로 마감 처리(관리자 연결)
    const br = await asA((tx) => reserveBrief(tx, briefId, revision, hash(200)));
    await db.query("update brief_copy_runs set status = 'failed', finished_at = now(), cost_usd_micro = $2 where id = $1", [br.run_id, 5_000_000]);
    await db.query(
      "insert into brief_copy_runs (workspace_id, brief_id, brief_revision, provider, model, cost_estimate_usd_micro, input_hash, status, finished_at, cost_usd_micro, created_by) select workspace_id, brief_id, brief_revision, provider, model, 0, $2, 'failed', now(), 5000000, created_by from brief_copy_runs where id = $1",
      [br.run_id, hash(201)],
    );
    await db.query(
      "insert into brief_copy_runs (workspace_id, brief_id, brief_revision, provider, model, cost_estimate_usd_micro, input_hash, status, finished_at, cost_usd_micro, created_by) select workspace_id, brief_id, brief_revision, provider, model, 0, $2, 'failed', now(), $3, created_by from brief_copy_runs where id = $1",
      [br.run_id, hash(202), 5_000_000],
    );
    // 한 행 비용은 5달러까지라 행 4개로 채운다: 5 + 5 + 5 + (5 - 이미지 추정 + 1백만분의 1달러)
    await db.query(
      "insert into brief_copy_runs (workspace_id, brief_id, brief_revision, provider, model, cost_estimate_usd_micro, input_hash, status, finished_at, cost_usd_micro, created_by) select workspace_id, brief_id, brief_revision, provider, model, 0, $2, 'failed', now(), $3, created_by from brief_copy_runs where id = $1",
      [br.run_id, hash(204), 5_000_000 - EST + 1],
    );
    const id = await addImage(a);
    await expectDbError(asA((tx) => reserve(tx, id, hash(203))), /BUDGET_EXCEEDED: 이번 달 AI 비용 상한/);
    // 1 마이크로달러만 덜 쓴 상태면 통과(경계)
    await db.query("update brief_copy_runs set cost_usd_micro = cost_usd_micro - 1 where input_hash = $1", [hash(204)]);
    await expect(asA((tx) => reserve(tx, id, hash(203)))).resolves.toMatchObject({ reused: false });
    expect((await one<{ c: string }>(db, "select app.workspace_ai_month_cost($1)::text as c", [a.workspaceId])).c).toBe(String(20_000_000));

    // 반대: 문구 기록을 비우고 이미지 비용으로 상한을 채우면 문구 예약이 막힌다
    await db.query("delete from brief_copy_runs where workspace_id = $1", [a.workspaceId]);
    await db.query("update image_analysis_runs set status = 'failed', finished_at = now(), cost_usd_micro = 5000000 where workspace_id = $1", [a.workspaceId]);
    for (let i = 0; i < 3; i++)
      await db.query(
        "insert into image_analysis_runs (workspace_id, asset_id, provider, model, cost_estimate_usd_micro, input_hash, status, finished_at, cost_usd_micro, created_by) values ($1, $2, 'anthropic', 'claude-sonnet-5-5', 0, $3, 'failed', now(), 5000000, $4)",
        [a.workspaceId, id, hash(210 + i), a.userId],
      );
    await expectDbError(asA((tx) => reserveBrief(tx, briefId, revision, hash(220))), /BUDGET_EXCEEDED/);
    await clearRuns(a);
    await expect(asA((tx) => reserveBrief(tx, briefId, revision, hash(221)))).resolves.toBeTruthy();
    await clearRuns(a);
  });

  it("두 예약 함수 모두 한도 검사 전에 같은 업무실 행을 잠근다(동시 예약 직렬화)", async () => {
    for (const fn of ["reserve_image_analysis_run", "reserve_brief_copy_run"]) {
      const def = (await one<{ d: string }>(db, "select pg_get_functiondef(p.oid) as d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1", [fn])).d;
      const lock = def.indexOf("for update of w");
      expect(lock, fn).toBeGreaterThan(0);
      expect(lock, fn).toBeLessThan(def.indexOf("workspace_ai_month_cost"));
      expect(def, fn).toContain("from public.workspaces w");
    }
  });
});

describe("영구 삭제·관리자", () => {
  it("영구 삭제하면 결과 내용만 비우고 비용 행은 남는다", async () => {
    const id = await addImage(a);
    const r = await asA((tx) => reserve(tx, id, hash(300)));
    await asA((tx) => finish(tx, r.run_id, "succeeded", RESULT, { problems: [] }));
    await assetCall(a, "trash_source_asset", id);
    await assetCall(a, "purge_source_asset", id);
    const row = await one<{ result: unknown; problems: unknown; cleared: boolean; cost: string; status: string }>(
      db, "select result, problems, cleared_at is not null as cleared, cost_usd_micro::text as cost, status from image_analysis_runs where id = $1", [r.run_id]);
    expect(row).toEqual({ result: null, problems: null, cleared: true, cost: "8000", status: "succeeded" });
    await clearRuns(a);
  });

  it("관리자 사용량·월 상태·이용 요약에 이미지 기록이 합산되고, 일반 사용자는 거절", async () => {
    await db.query("insert into app.admins (user_id, note) values ($1, '합성 관리자') on conflict do nothing", [a.userId]);
    const x = await addImage(b);
    const r = await asB((tx) => reserve(tx, x, hash(400)));
    await asB((tx) => finish(tx, r.run_id, "succeeded", RESULT, { inT: 1200, outT: 300, cost: 7000 }));
    const today = (await one<{ d: string }>(db, "select ((now() at time zone 'Asia/Seoul')::date)::text as d")).d;
    const usage = await asA((tx) => tx.query<{ workspace_id: string; runs: number; succeeded: number; input_tokens: number; cost_usd_micro: number; accepted: number }>("select * from admin_ai_usage($1, $1)", [today]));
    expect(usage.rows.find((u) => u.workspace_id === b.workspaceId)).toMatchObject({ runs: 1, succeeded: 1, input_tokens: 1200, cost_usd_micro: 7000, accepted: 0 });
    const month = await asA((tx) => tx.query<{ workspace_id: string; month_cost_usd_micro: number; today_runs: number }>("select * from admin_ai_month_status()"));
    expect(month.rows.find((m) => m.workspace_id === b.workspaceId)).toMatchObject({ month_cost_usd_micro: 7000, today_runs: 0 });
    const sum = await asA((tx) => tx.query<{ workspace_id: string; ai_runs: number; ai_cost_usd_micro: number }>("select * from admin_usage_summary($1, $1)", [today]));
    expect(sum.rows.find((s) => s.workspace_id === b.workspaceId)).toMatchObject({ ai_runs: 1, ai_cost_usd_micro: 7000 });
    await expectDbError(asB((tx) => tx.query("select * from admin_ai_usage($1, $1)", [today])), /NOT_ADMIN|FORBIDDEN|42501|관리자/);
    await clearRuns(b);
  });
});
