import { afterAll, beforeAll, describe, expect, it } from "vitest";
/**
 * TASK-RESULT-SHAPE-DB-01(20261209003000): 결과 RPC 3개의 종류 묶기와 최소 형식 검사.
 * 근거: QA-TASK-RESULT-SHAPE-01 D-RS1(형식이 다른 내용 → 작업 상세 화면 전체 오류).
 */
import {
  asSetup,
  asUser,
  createArtifactWithVersion,
  createDb,
  createTask,
  expectDbError,
  logoContent,
  newKey,
  one,
  QUOTE_CONTENT,
  seedOwner,
  type Db,
  type Fixture,
  type Tx,
} from "./harness";

let db: Db;
let f: Fixture;
beforeAll(async () => {
  db = await createDb();
  f = await seedOwner(db, "shape@example.test");
}, 60_000);
afterAll(async () => db.close());

const asOwner = <T>(fn: (tx: Tx) => Promise<T>) => asUser(db, f.userId, fn);
const gen = (task: string, content: unknown, key = newKey()) =>
  asOwner((tx) =>
    one<{ artifact_id: string; version_id: string; reused: boolean }>(
      tx,
      "select * from record_generation($1, $2, 'h', '{}', '{}', '[]', $3, 'template')",
      [task, key, JSON.stringify(content)],
    ),
  );
const draft = (task: string, content: unknown, rev: number | null = null) =>
  asOwner((tx) => one<{ artifact_id: string; version: number }>(tx, "select * from save_draft_version($1, $2, 'h', '{}', $3)", [task, rev, JSON.stringify(content)]));
const manual = (artifact: string, rev: number, content: unknown) =>
  asOwner((tx) => one<{ version: number }>(tx, "select * from save_manual_version($1, $2, $3)", [artifact, rev, JSON.stringify(content)]));
const revOf = async (id: string) => (await one<{ revision: number }>(db, "select revision from artifacts where id = $1", [id])).revision;
const versions = async (task: string) =>
  (await one<{ n: number }>(db, "select count(*)::int as n from artifact_versions v join artifacts a on a.id = v.artifact_id where a.task_id = $1", [task])).n;
const logoTask = () => asOwner((tx) => createTask(tx, f, f.projectA));
const quoteTask = () => asOwner((tx) => createTask(tx, f, f.projectB, "quote"));
const SHAPE = /VALIDATION: 결과 형식이 올바르지 않습니다/;
const WRONG_TYPE = /VALIDATION: 이 작업에 쓸 수 없는 기능입니다/;

describe("로고(logo_brief)", () => {
  it("맞는 형식은 저장되고, 같은 키 재요청은 그대로 재사용", async () => {
    const t = await logoTask();
    const key = newKey();
    const a = await gen(t, logoContent(), key);
    const b = await gen(t, logoContent(), key);
    expect(b).toMatchObject({ version_id: a.version_id, reused: true });
    const m = await manual(a.artifact_id, await revOf(a.artifact_id), { ...logoContent("고침"), missingInformation: [{ field: "x", label: "업종" }] });
    expect(m.version).toBe(2);
  });

  it.each([
    ["brief 만(D-RS1 재현)", { brief: "api" }],
    ["빈 객체", {}],
    ["배열", []],
    ["missingInformation 이 배열 아님", { ...logoContent(), missingInformation: "x" }],
    ["missingInformation 원소에 label 없음", { ...logoContent(), missingInformation: [{ field: "x" }] }],
    ["constraints 빠짐", (({ constraints: _c, ...rest }) => rest)(logoContent())],
    ["input 이 객체 아님", { ...logoContent(), input: [] }],
    ["brief 가 문자열 아님", { ...logoContent(), brief: 1 }],
  ])("record_generation 거절: %s, 버전이 생기지 않음", async (_n, content) => {
    const t = await logoTask();
    await expectDbError(gen(t, content), SHAPE);
    expect(await versions(t)).toBe(0);
  });

  it("save_manual_version 도 같은 형식 검사, revision 이 낡아도 형식 오류가 먼저", async () => {
    const t = await logoTask();
    const a = await gen(t, logoContent());
    await expectDbError(manual(a.artifact_id, await revOf(a.artifact_id), { brief: "고침" }), SHAPE);
    await expectDbError(manual(a.artifact_id, 999, logoContent()), /CONFLICT/);
    expect(await versions(t)).toBe(1);
  });
});

describe("견적(quote)", () => {
  it("맞는 형식은 저장, revision 규칙 그대로", async () => {
    const t = await quoteTask();
    const d = await draft(t, QUOTE_CONTENT);
    expect(d.version).toBe(1);
    await expectDbError(draft(t, QUOTE_CONTENT), /CONFLICT/);
    expect((await draft(t, QUOTE_CONTENT, await revOf(d.artifact_id))).version).toBe(2);
  });

  it.each([
    ["빈 객체", {}],
    ["totals 빠짐", { form: { items: [] }, customer: { name: "c" } }],
    ["합계가 문자열", { ...QUOTE_CONTENT, totals: { ...QUOTE_CONTENT.totals, totalWon: "1000" } }],
    ["items 가 배열 아님", { ...QUOTE_CONTENT, form: { items: {} } }],
    ["고객 이름 없음", { ...QUOTE_CONTENT, customer: {} }],
  ])("save_draft_version 거절: %s", async (_n, content) => {
    const t = await quoteTask();
    await expectDbError(draft(t, content), SHAPE);
    expect(await versions(t)).toBe(0);
  });
});

describe("종류 건너 쓰기 거절", () => {
  it("record_generation 을 견적 작업에", async () => {
    const t = await quoteTask();
    await expectDbError(gen(t, logoContent()), WRONG_TYPE);
    expect(await versions(t)).toBe(0);
  });
  it("save_draft_version 을 로고 작업에", async () => {
    const t = await logoTask();
    await expectDbError(draft(t, QUOTE_CONTENT), WRONG_TYPE);
    expect(await versions(t)).toBe(0);
  });
  it("save_manual_version 을 견적 결과물에", async () => {
    const t = await quoteTask();
    const d = await draft(t, QUOTE_CONTENT);
    await expectDbError(manual(d.artifact_id, await revOf(d.artifact_id), QUOTE_CONTENT), WRONG_TYPE);
    expect(await versions(t)).toBe(1);
  });
});

describe("기존 행과 권한", () => {
  it("옛 형식으로 이미 있는 결과는 그대로 남고 읽히며, 맞는 형식으로 고쳐 저장할 수 있다", async () => {
    const t = await logoTask();
    const g = await asOwner((tx) => createArtifactWithVersion(tx, f, f.projectA, t));
    const old = await asOwner((tx) => one<{ content: unknown }>(tx, "select content from artifact_versions where id = $1", [g.versionId]));
    expect(old.content).toEqual({ brief: "v1" });
    expect((await manual(g.artifactId, await revOf(g.artifactId), logoContent("새 형식"))).version).toBe(2);
  });

  it("호환: 관리 연결로 옛 형식 새 버전을 넣고 현재 초안으로 가리키기(로컬 E2E 옛 데이터 시드)는 막지 않는다", async () => {
    const t = await logoTask();
    const a = await gen(t, logoContent());
    await asOwner((tx) =>
      asSetup(tx, async () => {
        const v = await one<{ id: string }>(
          tx,
          `insert into artifact_versions (workspace_id, artifact_id, version, content, generator)
           values ($1, $2, 2, '{"brief":"옛 형식"}', 'template') returning id`,
          [f.workspaceId, a.artifact_id],
        );
        await tx.query("update artifacts set current_draft_version_id = $1 where id = $2", [v.id, a.artifact_id]);
      }),
    );
    const cur = await one<{ content: unknown }>(
      db,
      "select v.content from artifacts x join artifact_versions v on v.id = x.current_draft_version_id where x.id = $1",
      [a.artifact_id],
    );
    expect(cur.content).toEqual({ brief: "옛 형식" });
  });

  it("기존 규칙 그대로: 이미 있는 버전 내용 덮어쓰기는 관리 연결도 IMMUTABLE_ROW(이번 변경과 무관)", async () => {
    const t = await logoTask();
    const a = await gen(t, logoContent());
    await expectDbError(
      asOwner((tx) => asSetup(tx, () => tx.query(`update artifact_versions set content = '{"brief":"x"}' where id = $1`, [a.version_id]))),
      /IMMUTABLE_ROW/,
    );
  });

  it("검사 함수는 로그인 사용자·비로그인이 직접 부를 수 없다", async () => {
    const r = await one<{ anon: boolean; authed: boolean; definer: boolean }>(
      db,
      `select has_function_privilege('anon', 'app.assert_artifact_content(text,jsonb)', 'execute') as anon,
              has_function_privilege('authenticated', 'app.assert_artifact_content(text,jsonb)', 'execute') as authed,
              prosecdef as definer
         from pg_proc where oid = 'app.assert_artifact_content(text,jsonb)'::regprocedure`,
    );
    expect(r).toEqual({ anon: false, authed: false, definer: false });
  });
});
