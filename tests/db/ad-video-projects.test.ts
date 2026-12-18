/**
 * AGENCY-P3-STORAGE-01: 광고 영상 0~5단계 저장(20261218010000_ad_video_projects) 시험. 모든 값은 합성이다.
 * 설계: Plan/Claude-Backend-20261218/AGENCY-P3-STORAGE/보고.md(확정본). 검수: Plan/Claude-Tester-20261218/QA-AGENCY-P3-STORAGE/검수계획.md B~I
 * PGlite 는 연결이 하나라 진짜 동시 호출(I1~I5)은 PG17 두 연결 시험으로 따로 본다. 여기서는 같은 결과를 순서대로 확인한다.
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createDb, DENIED, expectDbError, one, seedOwner, type Db, type Fixture, type Tx } from "./harness";

let db: Db;
let a: Fixture;
let b: Fixture;

beforeAll(async () => {
  db = await createDb();
  a = await seedOwner(db, "adv-owner-a@example.test");
  b = await seedOwner(db, "adv-owner-b@example.test");
}, 60_000);

const asA = <T>(fn: (tx: Tx) => Promise<T>) => asUser(db, a.userId, fn);
const KEYS: Record<number, string[]> = {
  0: ["analysis_saved", "take_points_confirmed"],
  1: ["concept_chosen", "plan_saved"],
  2: ["cast_confirmed", "files_recorded"],
  3: ["every_scene_has_image", "scene_file_table", "user_confirmed"],
  4: ["every_scene_has_clip", "user_confirmed"],
  5: ["design_confirmed", "pptx_created"],
};
const ok = (stage: number) => Object.fromEntries(KEYS[stage].map((k) => [k, true]));
const S1 = (nos = [1, 2]) => ({ concepts: [{ id: "A" }], chosen_concept_id: "A", scenes: nos.map((n) => ({ scene_no: n, title: `씬${n}` })) });
const SC = (assets: string[], nos = [1, 2]) => ({ scenes: nos.map((n, i) => ({ scene_no: n, items: [{ type: "uploaded", asset_id: assets[i % assets.length] }] })) });

const PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
/** 자료실 파일 한 개(업로드 완료). 준비 데이터라 관리자 권한으로 넣는다 */
async function asset(f: Fixture, projectId = f.projectA, mime = "image/png", extension?: string): Promise<string> {
  const id = randomUUID();
  const ext = extension ?? (mime === PPTX ? "pptx" : mime === "video/mp4" ? "mp4" : "png");
  await db.query(
    "insert into source_assets (id, workspace_id, project_id, kind, file_name, object_key, mime, bytes, upload_status) values ($1, $2, $3, 'file', $4, $5, $6, 10, 'stored')",
    [id, f.workspaceId, projectId, `x.${ext}`, `${f.workspaceId}/${id}/original.${ext}`, mime],
  );
  return id;
}
const create = (f: Fixture = a, projectId = f.projectA) =>
  asUser(db, f.userId, async (tx) => (await one<{ id: string }>(tx, "select public.create_ad_video_project($1, '광고 영상(합성)') as id", [projectId])).id);
const latest = async (av: string, stage: number) =>
  (await one<{ n: number }>(db, "select coalesce(max(version_no), 0)::int as n from ad_video_stage_versions where ad_video_id = $1 and stage = $2", [av, stage])).n;
const save = async (av: string, stage: number, payload: unknown, kind = "draft", uid = a.userId, base?: number) => {
  const bv = base ?? (await latest(av, stage));
  return asUser(db, uid, async (tx) =>
    (await one<{ n: number }>(tx, "select public.save_ad_video_stage($1, $2, $3, $4, $5) as n", [av, stage, kind, JSON.stringify(payload), bv])).n,
  );
};
const vid = async (av: string, stage: number, n?: number) =>
  (await one<{ id: string }>(db, "select id from ad_video_stage_versions where ad_video_id = $1 and stage = $2 and version_no = $3", [av, stage, n ?? (await latest(av, stage))])).id;
const review = async (av: string, stage: number, decision = "approved", checklist: unknown = ok(stage), uid = a.userId) => {
  const v = await vid(av, stage);
  return asUser(db, uid, (tx) => tx.query("select public.review_ad_video_stage($1, $2, $3)", [v, decision, JSON.stringify(checklist)]));
};
const skip = async (av: string, stage: number) => {
  const bv = await latest(av, stage);
  return asA((tx) => tx.query("select public.skip_ad_video_stage($1, $2, '자료 없음(합성)', $3)", [av, stage, bv]));
};
const states = async (av: string) => {
  const r = await db.query<{ stage: number; state: string; missing_assets: number; is_stale: boolean }>(
    "select stage, state, missing_assets, is_stale from app.ad_video_states($1)",
    [av],
  );
  return Object.fromEntries(r.rows.map((x) => [x.stage, x.state]));
};
const reviews = async (av: string) => (await one<{ n: number }>(db, "select count(*)::int as n from ad_video_stage_reviews where ad_video_id = $1", [av])).n;
const versions = async (av: string) => (await one<{ n: number }>(db, "select count(*)::int as n from ad_video_stage_versions where ad_video_id = $1", [av])).n;

/** 0 생략 → 1 승인 → 2 생략까지 마친 광고 영상 */
async function ready(nos = [1, 2]): Promise<string> {
  const av = await create();
  await skip(av, 0);
  await save(av, 1, S1(nos));
  await review(av, 1);
  await skip(av, 2);
  return av;
}

describe("만들기·읽기 권한(C4·C5·C7)", () => {
  it("다른 업무실 프로젝트로 만들 수 없고, 남의 광고 영상·판·확인·진행은 0행", async () => {
    await expectDbError(create(a, b.projectA), /NOT_FOUND/);
    const av = await ready();
    for (const t of ["ad_video_projects", "ad_video_stage_versions", "ad_video_stage_reviews", "ad_video_progress"])
      expect((await asUser(db, b.userId, (tx) => tx.query(`select * from ${t}`))).rows.length, t).toBe(0);
    expect((await asA((tx) => tx.query("select * from ad_video_progress where ad_video_id = $1", [av]))).rows.length).toBe(6);
    await expectDbError(save(av, 3, SC([await asset(b)]), "draft", b.userId), /NOT_FOUND/);
  });

  it("표 직접 쓰기는 거절, anon 은 표·view·RPC 모두 거절", async () => {
    const av = await create();
    await expectDbError(asA((tx) => tx.query("insert into ad_video_stage_versions (workspace_id, ad_video_id, stage, version_no, kind, payload, created_by) values ($1, $2, 0, 9, 'draft', '{}', $3)", [a.workspaceId, av, a.userId])), DENIED);
    await expectDbError(asA((tx) => tx.query("update ad_video_projects set title = 'x' where id = $1", [av])), DENIED);
    await expectDbError(asUser(db, null, (tx) => tx.query("select * from ad_video_progress")), /permission denied/);
    await expectDbError(asUser(db, null, (tx) => tx.query("select public.create_ad_video_project($1, 'x')", [a.projectA])), /permission denied/);
  });

  it("정지 계정은 읽기·쓰기 모두 막힌다", async () => {
    const s = await seedOwner(db, "adv-suspended@example.test");
    const av = await create(s);
    await db.query("insert into app.account_suspensions (user_id, suspended_by) values ($1, $1)", [s.userId]);
    expect((await asUser(db, s.userId, (tx) => tx.query("select * from ad_video_progress"))).rows.length).toBe(0);
    await expectDbError(save(av, 0, { summary: "x" }, "draft", s.userId, 0), /NOT_FOUND/);
    await expectDbError(create(s), /NOT_FOUND/);
  });
});

describe("파일 검사(B3·C1~C3)", () => {
  it("다른 업무실·다른 프로젝트·휴지통·업로드 미완료 파일은 거절되고 판이 늘지 않는다", async () => {
    const av = await ready();
    const before = await versions(av);
    const other = await asset(a, a.projectB);
    const trashed = await asset(a);
    await asA((tx) => tx.query("select public.trash_source_asset($1)", [trashed]));
    const pending = await asset(a);
    await db.query("update source_assets set upload_status = 'pending' where id = $1", [pending]);
    for (const id of [await asset(b), other, trashed, pending, randomUUID()]) await expectDbError(save(av, 3, SC([id])), /ASSET_NOT_ALLOWED/);
    await expectDbError(save(av, 2, { cast: [{ role: "주인공", asset_id: "not-a-uuid" }] }), /VALIDATION/);
    await expectDbError(save(av, 5, { manifest: {}, pptx_asset_id: await asset(b) }, "imported"), /ASSET_NOT_ALLOWED/); // 앞 단계 확인을 건너뛰는 imported 로 파일 검사만 본다
    await expectDbError(save(av, 3, SC([await asset(a)], [1, 9])), /1단계 기획서에 없는 씬 번호/);
    await expectDbError(save(av, 3, { scenes: [{ scene_no: 1, items: [{ type: "prompt" }] }] }), /VALIDATION/);
    expect(await versions(av)).toBe(before);
    expect(await states(av)).toMatchObject({ 0: "skipped", 1: "approved", 2: "skipped", 3: "empty" });
  });

  it("업로드가 거절되면(B1) 새 판이 없으므로 기존 판·승인·상태가 그대로다", async () => {
    const av = await ready();
    await save(av, 3, SC([await asset(a)]));
    await review(av, 3);
    const n = await versions(av);
    // 업로드 예약 실패(QUOTA_EXCEEDED 등)면 새 asset 이 없다 → 없는 id 로 저장 시도와 같다
    await expectDbError(save(av, 3, SC([randomUUID()])), /ASSET_NOT_ALLOWED/);
    expect(await versions(av)).toBe(n);
    expect((await states(av))[3]).toBe("approved");
  });
});

describe("진행 순서·imported(F1~F5)", () => {
  it("앞 단계가 끝나지 않으면 draft 저장과 승인이 막힌다", async () => {
    const av = await create();
    await expectDbError(save(av, 1, S1()), /PREVIOUS_STAGE_OPEN: 0단계/);
    await save(av, 0, { summary: "참고(합성)" });
    await expectDbError(save(av, 1, S1()), /PREVIOUS_STAGE_OPEN/);
    await review(av, 0);
    expect(await save(av, 1, S1())).toBe(1);
  });

  it("F1·F2·F4·F5: imported 는 순서 없이 저장되지만 승인 전에는 뒤 단계 조건을 채우지 못한다", async () => {
    const av = await create();
    const img = await asset(a);
    expect(await save(av, 3, SC([img]), "imported")).toBe(1); // F1: 0~2단계가 비어 있음
    await expectDbError(review(av, 3), /PREVIOUS_STAGE_OPEN/); // 앞 단계 승인 없이 승인 불가(우회 차단)
    await save(av, 1, S1(), "imported");
    await expectDbError(save(av, 3, SC([img]), "imported"), /1단계 기획서가 승인되어야/); // F4
    await expectDbError(save(av, 2, { cast: [] }), /PREVIOUS_STAGE_OPEN: 0단계/); // F2
    await skip(av, 0);
    await review(av, 1);
    expect(await save(av, 2, { cast: [{ role: "주인공", asset_id: img }] })).toBe(1); // F5
  });

  it("F3: 저장에 승인 키를 끼워 보내도 승인 기록은 생기지 않는다", async () => {
    const av = await create();
    await save(av, 0, { summary: "x", decision: "approved", approved: true, checklist: ok(0) });
    expect(await reviews(av)).toBe(0);
    expect((await states(av))[0]).toBe("in_progress");
  });

  it("proposal 은 확인 대기로 보이고 1단계 씬이 바뀌면 3단계는 새 목록으로 검사된다(G6)", async () => {
    const av = await ready([1, 2, 3]);
    await save(av, 3, SC([await asset(a)], [1, 2, 3]));
    await save(av, 1, S1([1, 2]), "proposal");
    expect((await states(av))[1]).toBe("awaiting_review");
    await review(av, 1);
    await expectDbError(save(av, 3, SC([await asset(a)], [1, 2, 3])), /PREVIOUS_STAGE_OPEN|1단계 기획서에 없는 씬 번호/);
  });
});

describe("건너뛰기(E1~E5)", () => {
  it("0·2단계만, skip 판과 skipped 확인이 함께 생기고 다른 판에는 skipped 를 쓸 수 없다", async () => {
    const av = await create();
    await skip(av, 0);
    const r = await db.query<{ kind: string; decision: string }>(
      "select v.kind, r.decision from ad_video_stage_versions v join ad_video_stage_reviews r on r.stage_version_id = v.id where v.ad_video_id = $1",
      [av],
    );
    expect(r.rows).toEqual([{ kind: "skip", decision: "skipped" }]);
    for (const s of [1, 3, 4, 5]) await expectDbError(asA((tx) => tx.query("select public.skip_ad_video_stage($1, $2, 'x', 0)", [av, s])), /VALIDATION/);
    await expectDbError(review(av, 0, "approved"), /건너뛴 단계의 판/); // E4
    await save(av, 1, S1());
    await expectDbError(review(av, 1, "skipped"), /VALIDATION/); // E3
    // E3: 표 제약으로도 막힌다(skip 이 아닌 판에 skipped)
    await expectDbError(
      db.query(
        "insert into ad_video_stage_reviews (workspace_id, ad_video_id, stage, stage_version_id, version_kind, decision, actor_id) select workspace_id, ad_video_id, stage, id, kind, 'skipped', created_by from ad_video_stage_versions where ad_video_id = $1 and stage = 1",
        [av],
      ),
      /check constraint/,
    );
    await expectDbError(db.query("insert into ad_video_stage_versions (workspace_id, ad_video_id, stage, version_no, kind, payload, created_by) values ($1, $2, 3, 1, 'skip', '{}', $3)", [a.workspaceId, av, a.userId]), /check constraint/);
  });

  it("E5: 생략한 단계에 새 판을 저장하면 다시 진행 중이 되고 뒤 단계가 막힌다", async () => {
    const av = await ready();
    await save(av, 0, { summary: "나중에 찾은 레퍼런스(합성)" });
    expect((await states(av))[0]).toBe("in_progress");
    await expectDbError(save(av, 3, SC([await asset(a)])), /PREVIOUS_STAGE_OPEN: 0단계/);
  });
});

describe("확인·재승인(G1~G9)", () => {
  it("G7·G8·G9: 확인 항목이 다르거나 ❌가 있으면 거절, 같은 판 두 번째 확인은 거절, 옛 판은 확인 불가", async () => {
    const av = await create();
    await save(av, 0, { summary: "x" });
    await expectDbError(review(av, 0, "approved", { analysis_saved: true }), /CHECKLIST_MISMATCH/);
    await expectDbError(review(av, 0, "approved", { ...ok(0), extra: true }), /CHECKLIST_MISMATCH/);
    await expectDbError(review(av, 0, "approved", { ...ok(0), take_points_confirmed: "true" }), /CHECKLIST_MISMATCH/);
    await expectDbError(review(av, 0, "approved", { ...ok(0), take_points_confirmed: false }), /모두 끝나야/);
    await review(av, 0, "changes_requested", { ...ok(0), take_points_confirmed: false });
    await expectDbError(review(av, 0), /ALREADY_REVIEWED/);
    const old = await vid(av, 0);
    await save(av, 0, { summary: "고친 판" });
    await expectDbError(asA((tx) => tx.query("select public.review_ad_video_stage($1, 'approved', $2)", [old, JSON.stringify(ok(0))])), /STALE_VERSION: 최신 판만/);
    await review(av, 0);
    await expectDbError(review(av, 0), /ALREADY_REVIEWED/);
    expect(await reviews(av)).toBe(2);
  });

  it("G1~G5: 앞 단계 재수정은 뒤 단계를 막고, 재승인하면 뒤 단계가 stale, 서버가 basis 를 채운다", async () => {
    const av = await ready();
    await save(av, 3, SC([await asset(a)]));
    await review(av, 3);
    expect(await states(av)).toMatchObject({ 1: "approved", 2: "skipped", 3: "approved" });
    await save(av, 1, S1()); // G1
    expect((await states(av))[1]).toBe("in_progress");
    await expectDbError(save(av, 4, SC([await asset(a)])), /PREVIOUS_STAGE_OPEN: 1단계/);
    await review(av, 1); // G2
    expect(await states(av)).toMatchObject({ 1: "approved", 2: "stale", 3: "stale" });
    await expectDbError(save(av, 4, SC([await asset(a)])), /PREVIOUS_STAGE_OPEN: 2단계/); // G3
    await skip(av, 2); // G4: 2단계를 다시 생략하면 2단계는 정상, 3단계는 여전히 stale
    expect(await states(av)).toMatchObject({ 2: "skipped", 3: "stale" });
    const basis = (await one<{ b: unknown }>(db, "select basis as b from ad_video_stage_reviews where stage_version_id = $1", [await vid(av, 2)])).b;
    expect(basis).toEqual({ "0": 1, "1": 2 }); // G5: 서버가 계산(클라이언트 입력 인자가 없다)
    await save(av, 3, SC([await asset(a)]));
    await review(av, 3);
    expect((await states(av))[3]).toBe("approved");
  });

  it("3·4단계 승인은 1단계의 씬마다 결과가 있어야 하고, 5단계는 PPTX 파일이 있어야 한다", async () => {
    const av = await ready([1, 2]);
    await save(av, 3, SC([await asset(a)], [1]));
    await expectDbError(review(av, 3), /씬마다 결과가/);
    await save(av, 3, SC([await asset(a)], [1, 2]));
    await review(av, 3);
    await save(av, 4, SC([await asset(a, a.projectA, "video/mp4")]));
    await review(av, 4);
    await save(av, 5, { manifest: { meta: {} } });
    await expectDbError(review(av, 5), /PPTX/);
    await save(av, 5, { manifest: { meta: {} }, pptx_asset_id: await asset(a, a.projectA, PPTX) });
    await review(av, 5);
    expect(Object.values(await states(av))).toEqual(["skipped", "approved", "skipped", "approved", "approved", "approved"]);
  });
});

describe("승인 자료 휴지통(D1~D6, I6~I8)", () => {
  it("휴지통이면 needs_attention·다음 단계 막힘, 복원하면 풀리고, 영구 삭제면 새 판 승인까지 막힌다", async () => {
    const av = await create();
    await skip(av, 0);
    await save(av, 1, S1());
    await review(av, 1);
    const img = await asset(a);
    await save(av, 2, { cast: [{ role: "주인공", asset_id: img }] });
    await review(av, 2);
    await asA((tx) => tx.query("select public.trash_source_asset($1)", [img])); // D1
    const st = await db.query<{ state: string; missing_assets: number }>("select state, missing_assets from app.ad_video_states($1) where stage = 2", [av]);
    expect(st.rows[0]).toEqual({ state: "needs_attention", missing_assets: 1 });
    expect(await reviews(av)).toBe(3); // 승인 기록은 남는다
    await expectDbError(save(av, 3, SC([await asset(a)])), /PREVIOUS_STAGE_OPEN: 2단계/); // D2
    await asA((tx) => tx.query("select public.restore_source_asset($1)", [img])); // D3
    expect((await states(av))[2]).toBe("approved");
    await asA((tx) => tx.query("select public.trash_source_asset($1)", [img]));
    await asA((tx) => tx.query("select public.purge_source_asset($1)", [img])); // D4
    expect((await states(av))[2]).toBe("needs_attention");
    await expectDbError(save(av, 2, { cast: [{ role: "주인공", asset_id: img }] }), /ASSET_NOT_ALLOWED/); // I8: 휴지통 파일로 새 판 불가
    await save(av, 2, { cast: [{ role: "주인공", asset_id: await asset(a) }] });
    await review(av, 2); // D5
    expect((await states(av))[2]).toBe("approved");
    expect((await one<{ n: number }>(db, "select count(*)::int as n from ad_video_stage_versions where ad_video_id = $1 and stage = 2", [av])).n).toBe(2);
  });

  it("I6·I7: stale 과 needs_attention 이 겹치면 needs_attention 으로 보이고, 파일만 복원하면 stale 이 남는다", async () => {
    const av = await ready();
    const img = await asset(a);
    await save(av, 3, SC([img]));
    await review(av, 3);
    await save(av, 1, S1());
    await review(av, 1);
    await skip(av, 2);
    await asA((tx) => tx.query("select public.trash_source_asset($1)", [img]));
    const r = await one<{ state: string; is_stale: boolean; missing_assets: number }>(db, "select state, is_stale, missing_assets from app.ad_video_states($1) where stage = 3", [av]);
    expect(r).toEqual({ state: "needs_attention", is_stale: true, missing_assets: 1 });
    await asA((tx) => tx.query("select public.restore_source_asset($1)", [img]));
    expect((await states(av))[3]).toBe("stale");
    await expectDbError(save(av, 4, SC([img])), /PREVIOUS_STAGE_OPEN: 3단계/);
  });

  it("D6: 5단계 PPTX 를 휴지통에 넣으면 5단계가 needs_attention", async () => {
    const av = await ready([1]);
    await save(av, 3, SC([await asset(a)], [1]));
    await review(av, 3);
    await save(av, 4, SC([await asset(a)], [1]));
    await review(av, 4);
    const pptx = await asset(a, a.projectA, PPTX);
    await save(av, 5, { manifest: {}, pptx_asset_id: pptx });
    await review(av, 5);
    await asA((tx) => tx.query("select public.trash_source_asset($1)", [pptx]));
    expect((await states(av))[5]).toBe("needs_attention");
  });
});

describe("5단계 제안서 파일(검수 후속 1269340)", () => {
  /** 1·3·4단계까지 승인한 광고 영상 */
  async function upTo5(): Promise<string> {
    const av = await ready([1]);
    for (const st of [3, 4]) {
      await save(av, st, SC([await asset(a)], [1]));
      await review(av, st);
    }
    return av;
  }

  it("pptx_asset_id 는 5단계 맨 위 키만 허용하고 중첩·다른 단계는 거절한다", async () => {
    const av = await upTo5();
    const mine = await asset(a, a.projectA, PPTX);
    const before = await versions(av);
    await expectDbError(save(av, 5, { manifest: {}, pptx_asset_id: mine, extra: { pptx_asset_id: mine } }), /맨 위에만/);
    await expectDbError(save(av, 5, { manifest: { slides: [{ pptx_asset_id: mine }] } }), /맨 위에만/);
    await expectDbError(save(av, 5, { manifest: {}, pptx_asset_id: mine, extra: { pptx_asset_id: await asset(b, b.projectA, PPTX) } }), /맨 위에만/);
    await expectDbError(save(av, 3, { ...SC([await asset(a)], [1]), pptx_asset_id: mine }), /맨 위에만/);
    expect(await versions(av)).toBe(before);
    await save(av, 5, { manifest: {}, pptx_asset_id: mine });
    await review(av, 5);
    expect((await states(av))[5]).toBe("approved");
  });

  it("PNG·다른 프로젝트·휴지통 파일은 제안서로 저장할 수 없고, PPTX 가 없는 초안은 저장만 된다", async () => {
    const av = await upTo5();
    const before = await versions(av);
    await expectDbError(save(av, 5, { manifest: {}, pptx_asset_id: await asset(a) }), /PPTX 파일만 쓸 수/);
    await expectDbError(save(av, 5, { manifest: {}, pptx_asset_id: await asset(a, a.projectB, PPTX) }), /ASSET_NOT_ALLOWED/);
    const trashed = await asset(a, a.projectA, PPTX);
    await asA((tx) => tx.query("select public.trash_source_asset($1)", [trashed]));
    await expectDbError(save(av, 5, { manifest: {}, pptx_asset_id: trashed }), /ASSET_NOT_ALLOWED/);
    expect(await versions(av)).toBe(before);
    await save(av, 5, { manifest: { meta: {} } });
    await expectDbError(review(av, 5), /PPTX\) 파일이 있어야/);
  });

  it.each([[PPTX, "png"], ["image/png", "pptx"]])("MIME과 확장자가 다르면 저장·승인 거절 (%s, %s)", async (mime, ext) => {
    const av = await upTo5();
    const id = await asset(a, a.projectA, mime, ext);
    const payload = { manifest: {}, pptx_asset_id: id };
    await expectDbError(save(av, 5, payload), /PPTX 파일만 쓸 수/);
    await insertLegacy(av, payload, id);
    await expectDbError(review(av, 5), /PPTX 파일만 승인할 수/);
    expect(await reviews(av)).toBe(5);
  });

  it("구판의 최상위 PPTX가 정상이어도 배열에 중첩 키가 있으면 승인 거절", async () => {
    const av = await upTo5();
    const id = await asset(a, a.projectA, PPTX);
    await insertLegacy(av, { pptx_asset_id: id, manifest: { slides: [{ pptx_asset_id: id }] } }, id);
    await expectDbError(review(av, 5), /맨 위에만/);
    expect(await reviews(av)).toBe(5);
  });

  it("저장 검사를 거치지 않은 판이라도 PNG 를 가리키면 승인이 거절된다", async () => {
    const av = await upTo5();
    const png = await asset(a);
    await insertLegacy(av, { manifest: {}, pptx_asset_id: png }, png);
    await expectDbError(review(av, 5), /PPTX 파일만 승인할 수/);
    expect(await reviews(av)).toBe(5);
  });

  async function insertLegacy(av: string, payload: unknown, id: string) {
    // 옛 판·직접 넣은 행을 흉내 낸다(관리자 권한 준비 데이터)
    await db.query(
      "insert into ad_video_stage_versions (workspace_id, ad_video_id, stage, version_no, kind, payload, asset_ids, created_by) values ($1, $2, 5, 1, 'draft', $3, $4, $5)",
      [a.workspaceId, av, JSON.stringify(payload), [id], a.userId],
    );
  }
});

describe("추가 전용·잠금·보관·감사(H, I1·I4)", () => {
  it("판·확인은 고칠 수 없고, 같은 base 로 두 번 저장하면 둘째가 STALE_VERSION", async () => {
    const av = await create();
    await save(av, 0, { summary: "x" }, "draft", a.userId, 0);
    await expectDbError(save(av, 0, { summary: "y" }, "draft", a.userId, 0), /STALE_VERSION/); // I1 순서판
    await expectDbError(db.query("update ad_video_stage_versions set payload = '{}' where ad_video_id = $1", [av]), /IMMUTABLE_ROW/);
    await review(av, 0);
    await expectDbError(db.query("delete from ad_video_stage_reviews where ad_video_id = $1", [av]), /IMMUTABLE_ROW/);
  });

  it("I4: 옛 판 승인은 최신 판이 생긴 뒤에는 거절, 단계는 진행 중", async () => {
    const av = await create();
    await save(av, 0, { summary: "v1" });
    const v1 = await vid(av, 0);
    await save(av, 0, { summary: "v2" });
    await expectDbError(asA((tx) => tx.query("select public.review_ad_video_stage($1, 'approved', $2)", [v1, JSON.stringify(ok(0))])), /STALE_VERSION/);
    expect((await states(av))[0]).toBe("in_progress");
  });

  it("보관 뒤에는 저장·확인·생략·보관이 모두 거절되고, 감사 기록에 본문이 없다", async () => {
    const av = await create();
    await save(av, 0, { summary: "비밀 문구(합성)" });
    await asA((tx) => tx.query("select public.archive_ad_video_project($1)", [av]));
    await expectDbError(save(av, 0, { summary: "x" }), /FROZEN/);
    await expectDbError(review(av, 0), /FROZEN/);
    await expectDbError(skip(av, 0), /FROZEN/);
    await expectDbError(asA((tx) => tx.query("select public.archive_ad_video_project($1)", [av])), /FROZEN/);
    const logs = await db.query<{ details: unknown }>("select details from audit_events where entity_type = 'ad_video' and entity_id = $1", [av]);
    expect(logs.rows.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(logs.rows)).not.toContain("비밀 문구");
  });

  it("계정 영구 삭제 대상 표 목록에 새 표 3개가 들어간다(회귀)", async () => {
    const t = (await one<{ t: string[] }>(db, "select app.purge_tables() as t")).t;
    for (const name of ["ad_video_projects", "ad_video_stage_versions", "ad_video_stage_reviews"]) expect(t.join(",")).toContain(name);
  });
});
