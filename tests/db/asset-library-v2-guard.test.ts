/**
 * ASSET-LIB-02-FIX: 자료실 보완 DB(20261209002000_asset_library_v2_guard) 시험. QA-ASSET-LIB-02 D1·D3.
 * D1: 파일 칸(크기·경로·형식·확인값) 직접 수정과 파일 줄 직접 넣기 거절, 업로드 상태·이름 갱신과 예약·확정 경로는 그대로.
 * D3: 휴지통 자료를 새 근거로 연결하지 못한다. 이미 있는 근거 기록은 그대로 남고, 전략 새 판의 근거 복사는 된다.
 * 모든 값은 합성이다.
 */
import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { STRATEGY_TEMPLATE_VERSION } from "@/contracts/p2-strategy";
import { sourceConfirmMessage, sourceReserveMessage } from "@/domain/assets/direct-upload";
import { buildStrategyDraft } from "@/domain/strategy";
import { asUser, createDb, expectDbError, newKey, one, seedOwner, type Db, type Fixture, type Tx } from "./harness";

let db: Db;
let a: Fixture;
let secret: string;
let strategyTpl: string;

beforeAll(async () => {
  db = await createDb();
  a = await seedOwner(db, "asset-guard-a@example.test");
  secret = (await one<{ value: string }>(db, "select value from app.server_secrets where name = 'source_asset_signing'")).value;
  strategyTpl = (await one<{ id: string }>(db, "select id from templates where key = $1", [STRATEGY_TEMPLATE_VERSION])).id;
  await asUser(db, a.userId, (tx) =>
    tx.query("select approve_company_profile_version($1, 'approved', coalesce((select max(seq) from company_profile_approvals where company_profile_version_id = $1), 0))", [a.profileA1]),
  );
}, 60_000);

const asA = <T>(fn: (tx: Tx) => Promise<T>) => asUser(db, a.userId, fn);
const sign = (purpose: string, message: string) => {
  const at = Date.now();
  return { at, sig: createHmac("sha256", secret).update(`${purpose}|${message}|${at}`, "utf8").digest("hex") };
};
const SHA = "f".repeat(64);

async function upload(f: Fixture, fileName: string, mime: string, size: number) {
  const x = { clientId: null, projectId: f.projectA, size, mime, fileName };
  const g = sign("source_reserve", sourceReserveMessage(x));
  return asUser(db, f.userId, async (tx) => {
    const u = await one<{ upload_id: string; object_key: string }>(tx, "select * from reserve_source_upload($1, $2, $3, $4, $5, $6, $7)", [
      x.clientId, x.projectId, fileName, size, mime, g.at, g.sig,
    ]);
    await tx.query("insert into storage.objects (bucket_id, name, owner, metadata) values ('source-assets', $1, $2, $3::jsonb)", [
      u.object_key, f.userId, JSON.stringify({ size, mimetype: mime }),
    ]);
    const c = sign("source_confirm", sourceConfirmMessage(u.upload_id, SHA));
    await tx.query("select confirm_source_upload($1, $2, $3, $4)", [u.upload_id, SHA, c.at, c.sig]);
    return { id: u.upload_id, key: u.object_key };
  });
}
const reserveOnly = (f: Fixture, fileName: string, mime: string, size: number) => {
  const x = { clientId: null, projectId: f.projectA, size, mime, fileName };
  const g = sign("source_reserve", sourceReserveMessage(x));
  return asUser(db, f.userId, (tx) => tx.query("select * from reserve_source_upload($1, $2, $3, $4, $5, $6, $7)", [x.clientId, x.projectId, fileName, size, mime, g.at, g.sig]));
};
const urlAsset = (f: Fixture, url: string) =>
  asUser(db, f.userId, async (tx) =>
    (await one<{ id: string }>(tx, "insert into source_assets (workspace_id, project_id, kind, url, upload_status) values ($1, $2, 'url', $3, 'stored') returning id", [f.workspaceId, f.projectA, url])).id,
  );
const call = (fn: string, id: string) => asA((tx) => tx.query(`select ${fn}($1)`, [id]));

describe("D1 파일 칸 보호", () => {
  it("크기·경로·형식·확인값 직접 수정은 거절, 업로드 상태·이름은 그대로 바꿀 수 있다", async () => {
    const { id } = await upload(a, "보호.pdf", "application/pdf", 4096);
    for (const set of ["bytes = 1", "object_key = 'x/y/original.pdf'", "mime = 'image/png'", `checksum_sha256 = '${"0".repeat(64)}'`]) {
      await expectDbError(asA((tx) => tx.query(`update source_assets set ${set} where id = $1`, [id])), /FROZEN_COLUMN/);
    }
    await asA((tx) => tx.query("update source_assets set upload_status = 'stored', file_name = '바꾼 이름.pdf' where id = $1", [id]));
    expect(await one(db, "select bytes::int, file_name from source_assets where id = $1", [id])).toEqual({ bytes: 4096, file_name: "바꾼 이름.pdf" });
  });

  it("파일 자료 줄은 직접 넣을 수 없다(링크·메모는 그대로), 예약·확정 경로는 정상", async () => {
    await expectDbError(
      asA((tx) => tx.query("insert into source_assets (workspace_id, project_id, kind, file_name, object_key, mime, bytes, upload_status) values ($1, $2, 'file', 'x.pdf', 'k/x/original.pdf', 'application/pdf', 1, 'stored')", [a.workspaceId, a.projectA])),
      /FORBIDDEN: 파일 자료는 올리기 기능으로만/,
    );
    expect(await urlAsset(a, "https://example.test/guard")).toMatch(/^[0-9a-f-]{36}$/);
    const { id } = await upload(a, "정상.png", "image/png", 10);
    expect(await one(db, "select kind, upload_status, category from source_assets where id = $1", [id])).toEqual({ kind: "file", upload_status: "stored", category: "image" });
  });

  it("QA 재현: 크기를 줄여 500MB 상한을 피할 수 없다", async () => {
    const f = await seedOwner(db, "asset-guard-quota@example.test");
    const ids: string[] = [];
    for (let i = 0; i < 10; i++) ids.push((await upload(f, `큰${i}.mp4`, "video/mp4", 50 * 1024 * 1024)).id);
    await expectDbError(asUser(db, f.userId, (tx) => tx.query("update source_assets set bytes = 1 where id = $1", [ids[0]])), /FROZEN_COLUMN/);
    await expectDbError(reserveOnly(f, "하나더.txt", "text/plain", 1), /QUOTA_EXCEEDED/);
  });

  it("휴지통 파일 지우기는 그대로 된다(경로 첫 폴더 확인 추가 뒤에도)", async () => {
    const { id, key } = await upload(a, "지우기.pdf", "application/pdf", 10);
    await call("trash_source_asset", id);
    const r = await asA((tx) => tx.query("delete from storage.objects where bucket_id = 'source-assets' and name = $1 returning name", [key]));
    expect(r.rows).toHaveLength(1);
    await call("purge_source_asset", id);
  });
});

/** 승인된 전략 → 퍼널 → 카드 → 기획 → 주장 1개 */
async function claimSetup() {
  return asA(async (tx) => {
    const taskId = (await one<{ id: string }>(tx, "insert into tasks (workspace_id, project_id, type, template_id, idempotency_key) values ($1, $2, 'strategy', $3, $4) returning id", [a.workspaceId, a.projectA, strategyTpl, newKey()])).id;
    const input = {
      templateVersion: STRATEGY_TEMPLATE_VERSION,
      projectId: a.projectA,
      profile: { id: a.profileA1, version: 1, projectId: a.projectA, clientId: a.clientA, projectKind: "client" },
      sections: { goals: { facts: [{ text: "합성 목표", sources: [{ kind: "profile", profileId: a.profileA1, version: 1 }] }], inferences: [] }, audiences: { facts: [], inferences: [{ text: "합성 타깃" }] } },
      unknowns: [],
    };
    const d = buildStrategyDraft(input);
    if (!d.ok) throw new Error(JSON.stringify(d.issues));
    const g = await one<{ artifact_id: string; version_id: string }>(tx, "select * from generate_strategy($1, $2, $3, $4, $5)", [taskId, newKey(), a.profileA1, JSON.stringify(input), JSON.stringify(d.result)]);
    await tx.query("select decide_version($1, $2, 'approved', null)", [g.artifact_id, g.version_id]);
    const fn = await one<{ funnel_id: string }>(tx, "select * from create_funnel($1)", [g.artifact_id]);
    const stage = await one<{ id: string }>(tx, "select id from funnel_stages where funnel_id = $1 and stage_key = 'awareness'", [fn.funnel_id]);
    const item = await one<{ id: string }>(tx, "select add_funnel_item($1, 'content', '합성 카드', null, null, 'planned', null, null) as id", [stage.id]);
    const br = await one<{ brief_id: string }>(tx, "select * from create_content_brief($1, 'blog', '합성 브리프', '타깃', null, 'CTA', '{}')", [item.id]);
    const claim = await one<{ id: string }>(tx, "select add_brief_claim($1, '합성 주장', 'capability') as id", [br.brief_id]);
    return { claimId: claim.id, versionId: g.version_id };
  });
}
const link = (claimId: string, assetId: string) =>
  asA((tx) => one<{ id: string }>(tx, "select link_claim_source($1, 'asset', $2, null, null) as id", [claimId, assetId])).then((r) => r.id);

describe("D3 휴지통 자료 근거 연결", () => {
  it("콘텐츠 기획: 휴지통 자료는 새로 연결 못 한다, 이미 연결된 근거는 남고 해제도 된다, 되살리면 다시 연결된다", async () => {
    const { claimId } = await claimSetup();
    const kept = await urlAsset(a, "https://example.test/kept");
    const fresh = await urlAsset(a, "https://example.test/fresh");
    const linked = await link(claimId, kept);
    await call("trash_source_asset", kept);
    await call("trash_source_asset", fresh);
    await expectDbError(link(claimId, fresh), /SOURCE_MISMATCH: 휴지통에 있는 자료는 근거로/);
    expect(await one(db, "select source_asset_id, unlinked_at from content_claim_sources where id = $1", [linked])).toEqual({ source_asset_id: kept, unlinked_at: null });
    await asA((tx) => tx.query("select unlink_claim_source($1)", [linked]));
    await expectDbError(link(claimId, kept), /SOURCE_MISMATCH/);
    await call("restore_source_asset", fresh);
    expect(await link(claimId, fresh)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("영구 삭제 자료도 새로 연결 못 한다", async () => {
    const { claimId } = await claimSetup();
    const gone = await urlAsset(a, "https://example.test/gone");
    await call("trash_source_asset", gone);
    await call("purge_source_asset", gone);
    await expectDbError(link(claimId, gone), /SOURCE_MISMATCH/);
  });

  it("전략 근거: 처음 연결하는 휴지통 자료는 거절, 이미 이 프로젝트 근거였던 자료는 새 판 복사 허용", async () => {
    const { versionId } = await claimSetup();
    const ref = (assetId: string) =>
      db.query("insert into artifact_version_refs (workspace_id, project_id, from_version_id, ref_kind, source_asset_id) values ($1, $2, $3, 'source_asset', $4)", [a.workspaceId, a.projectA, versionId, assetId]);
    const used = await urlAsset(a, "https://example.test/used");
    const unused = await urlAsset(a, "https://example.test/unused");
    await ref(used);
    await call("trash_source_asset", used);
    await call("trash_source_asset", unused);
    await expectDbError(ref(unused), /SOURCE_MISMATCH/);
    await ref(used); // 이전 판 근거 복사와 같은 경우
    expect((await one<{ n: number }>(db, "select count(*)::int as n from artifact_version_refs where source_asset_id = $1", [used])).n).toBe(2);
  });
});
