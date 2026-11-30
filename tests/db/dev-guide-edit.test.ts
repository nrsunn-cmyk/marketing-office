// DEV-DOCS-GUIDE-EDIT-02 (20261130010100): 지침 관리자 직접 수정 + 파일 기준 해시로 sync 덮어쓰기 방지 + CLI pull(합성 데이터)
import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

let db: Db;
let adminId: string; // 관리자 + master
let outsider: string; // 관리자지만 멤버 아님
let backend: string; // backend 멤버(관리자 아님)
let backendAdmin: string; // 관리자 + backend 멤버
let front: string; // front 멤버
const P = "nadaum";
const PATH = "docs/dev-management/common.md";
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
type R = Record<string, unknown>;
const as = <T = R>(uid: string, sql: string, params: unknown[] = []) => asUser(db, uid, async (tx) => (await one<{ r: T }>(tx, `select ${sql} as r`, params)).r);
const meta = { path: PATH, layer: "common", title: "공통 지침", ownerRole: "master", appliesTo: "모든 세션" };
const sync = (content: string, uid = backend) => as(uid, "public.dev_cli_sync_doc($1, $2::jsonb)", [P, JSON.stringify({ ...meta, content })]);
const save = (base: string | null, content: string, uid = adminId) => as(uid, "public.admin_dev_save_doc($1, $2, $3, $4)", [P, PATH, base, content]);
const get = (uid = adminId) => as<R & { content: string; sha256: string; fileSha256: string; syncState: string; versions: Array<{ sha256: string; source: string }> }>(uid, "public.admin_dev_get_doc($1, $2)", [P, PATH]);
const pull = (uid = backendAdmin) => as<{ docs: Array<{ path: string; content: string; sha256: string; fileSha256: string; state: string }> }>(uid, "public.dev_cli_pull_docs($1)", [P]);
const lastLog = () => one<{ rpc: string; params: R; row_count: number }>(db, "select rpc, params, row_count from public.admin_access_log order by seq desc limit 1");

beforeAll(async () => {
  db = await createDb();
  adminId = (await seedOwner(db, "ge-admin@example.test")).userId;
  outsider = (await seedOwner(db, "ge-out@example.test")).userId;
  backend = (await seedOwner(db, "ge-backend@example.test")).userId;
  backendAdmin = (await seedOwner(db, "ge-badmin@example.test")).userId;
  front = (await seedOwner(db, "ge-front@example.test")).userId;
  for (const id of [adminId, outsider, backendAdmin]) await db.query("insert into app.admins (user_id, note) values ($1, '합성 관리자')", [id]);
  await as(adminId, "public.admin_dev_bootstrap_project($1, null)", [P]);
  for (const [email, role] of [["ge-backend@example.test", "backend"], ["ge-badmin@example.test", "backend"], ["ge-front@example.test", "front"]]) {
    await as(adminId, "public.admin_dev_set_member($1, $2, $3)", [P, email, role]);
  }
}, 60_000);

describe("권한", () => {
  it("새 함수: 정의자·search_path 고정, 익명 실행 불가", async () => {
    for (const sig of ["public.admin_dev_save_doc(text, text, text, text)", "public.dev_cli_pull_docs(text)"]) {
      const p = await one<{ definer: boolean; cfg: string[]; anon: boolean; auth: boolean }>(
        db,
        `select p.prosecdef as definer, p.proconfig as cfg, has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
                has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth from pg_proc p where p.oid = to_regprocedure($1)`,
        [sig],
      );
      expect([sig, p]).toEqual([sig, { definer: true, cfg: ['search_path=""'], anon: false, auth: true }]);
    }
    for (const sig of ["app.dev_doc_sync_state(app.dev_docs)", "app.dev_note_doc_changed(uuid, text, text, text, text)"]) {
      const p = await one<{ anon: boolean; auth: boolean }>(
        db,
        "select has_function_privilege('anon', p.oid, 'EXECUTE') as anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth from pg_proc p where p.oid = to_regprocedure($1)",
        [sig],
      );
      expect([sig, p]).toEqual([sig, { anon: false, auth: false }]);
    }
  });
  it("웹 저장: 관리자 아님 FORBIDDEN, 멤버 아닌 관리자 NOT_FOUND", async () => {
    await sync("첫 원문\n");
    const d = await get();
    await expectDbError(save(d.sha256, "x", backend), /FORBIDDEN/);
    await expectDbError(save(d.sha256, "x", outsider), /NOT_FOUND/);
  });
  it("pull: 관리자 아닌 backend·관리자여도 front 는 거절", async () => {
    await expectDbError(pull(backend), /FORBIDDEN/);
    await as(adminId, "public.admin_dev_set_member($1, 'ge-front@example.test', 'front')", [P]);
    await db.query("insert into app.admins (user_id, note) values ($1, '합성') on conflict do nothing", [front]);
    await expectDbError(pull(front), /master·backend/);
  });
});

describe("웹 저장", () => {
  it("처음 sync 문서는 「맞음」, 기준 해시로 저장 → 「웹 수정이 파일에 아직 안 감」, 이력·기록(본문 없음)", async () => {
    const d0 = await get();
    expect(d0).toMatchObject({ syncState: "in_sync", sha256: sha("첫 원문\n"), fileSha256: sha("첫 원문\n") });
    const r = await save(d0.sha256, "웹에서 고침\n");
    expect(r).toMatchObject({ changed: true, sha256: sha("웹에서 고침\n"), syncState: "web_ahead" });
    const log = await lastLog();
    expect(log).toMatchObject({ rpc: "admin_dev_save_doc", row_count: 1, params: { path: PATH, sha: sha("웹에서 고침\n").slice(0, 12), length: 7, changed: true } });
    expect(JSON.stringify(log)).not.toContain("웹에서 고침");
    const d1 = await get();
    expect(d1).toMatchObject({ content: "웹에서 고침\n", fileSha256: sha("첫 원문\n"), syncState: "web_ahead", webEditedBy: "ge-admin@example.test" });
    expect(d1.versions.map((v) => v.source)).toEqual(expect.arrayContaining(["web", "file"]));
  });
  it("옛 기준 해시로 저장하면 CONFLICT, 지금과 같은 내용이면 바꾸지 않고 성공(다시 보내기 안전)", async () => {
    await expectDbError(save(sha("첫 원문\n"), "다른 내용\n"), /CONFLICT/);
    expect(await save(sha("첫 원문\n"), "웹에서 고침\n")).toMatchObject({ changed: false });
    expect((await get()).content).toBe("웹에서 고침\n");
  });
  it("빈 원문·200,000자 초과·없는 문서는 거절", async () => {
    const d = await get();
    await expectDbError(save(d.sha256, "   "), /비울 수 없습니다/);
    await expectDbError(save(d.sha256, "가".repeat(200001)), /200,000자/);
    await expectDbError(as(adminId, "public.admin_dev_save_doc($1, 'docs/dev-management/none.md', null, 'x')", [P]), /NOT_FOUND/);
  });
  it("미처리 수정안에 「기준 판 이후 원문이 바뀜」 근거가 남는다", async () => {
    const d = await get();
    const req = await as<{ key: string }>(adminId, "public.admin_dev_create_request($1, $2::jsonb, gen_random_uuid())", [
      P,
      JSON.stringify({ kind: "doc_revision", title: "공통 지침 고치기", targetRole: "backend", docPath: PATH, baseSha: d.sha256, changes: [{ start: 1, end: 1, text: "한 줄 추가" }] }),
    ]);
    await save(d.sha256, "웹에서 또 고침\n");
    const r = await as<{ events: Array<{ note: string | null }> }>(adminId, "public.admin_dev_get_request($1, $2)", [P, req.key]);
    expect(r.events.some((e) => /기준 판 이후 원문이 바뀜/.test(e.note ?? ""))).toBe(true);
  });
});

describe("sync 규칙(파일 → DB)", () => {
  it("이전 원문(파일 그대로)을 다시 sync 해도 웹 수정을 덮어쓰지 않는다", async () => {
    const before = await get();
    expect(before.syncState).toBe("web_ahead");
    const r = await sync("첫 원문\n");
    expect(r).toMatchObject({ changed: false, state: "web_ahead" });
    expect((await get()).content).toBe(before.content);
  });
  it("파일을 웹과 같은 내용으로 고쳐 sync 하면 대기 해소", async () => {
    const d = await get();
    expect(await sync(d.content)).toMatchObject({ changed: false, state: "in_sync" });
    expect(await get()).toMatchObject({ syncState: "in_sync", fileSha256: d.sha256 });
  });
  it("파일만 바뀌면 지금처럼 반영", async () => {
    expect(await sync("파일에서 고침\n")).toMatchObject({ changed: true, state: "in_sync" });
    expect(await get()).toMatchObject({ content: "파일에서 고침\n", syncState: "in_sync" });
  });
  it("양쪽이 바뀌면 CONFLICT: 덮어쓰지 않고 파일 판을 이력에 남김 → 웹을 파일 판으로 저장하면 다음 sync 에서 해소", async () => {
    const d = await get();
    await save(d.sha256, "웹 판\n");
    expect(await sync("파일 판\n")).toMatchObject({ changed: false, state: "conflict", conflict: true });
    const c = await get();
    expect(c).toMatchObject({ content: "웹 판\n", syncState: "conflict", fileConflictSha: sha("파일 판\n") });
    expect(c.versions.some((v) => v.sha256 === sha("파일 판\n") && v.source === "file")).toBe(true);
    await save(c.sha256, "파일 판\n");
    expect(await sync("파일 판\n")).toMatchObject({ state: "in_sync" });
    expect(await get()).toMatchObject({ syncState: "in_sync", fileConflictSha: null });
  });
  it("목록에도 상태·파일 해시가 실린다", async () => {
    const list = await as<Array<{ path: string; syncState: string; fileSha256: string }>>(adminId, "public.admin_dev_list_docs($1)", [P]);
    expect(list.find((x) => x.path === PATH)).toMatchObject({ syncState: "in_sync", fileSha256: sha("파일 판\n") });
  });
});

describe("pull(DB → 파일)", () => {
  it("맞음 상태면 빈 목록, 웹 수정 뒤에는 그 문서 원문과 두 해시, 기록 남김", async () => {
    expect((await pull()).docs).toEqual([]);
    const d = await get();
    await save(d.sha256, "웹 판 2\n");
    const r = await pull();
    expect(r.docs).toEqual([{ path: PATH, layer: "common", content: "웹 판 2\n", sha256: sha("웹 판 2\n"), fileSha256: sha("파일 판\n"), state: "web_ahead" }]);
    expect(await lastLog()).toMatchObject({ rpc: "dev_cli_pull_docs", row_count: 1 });
  });
  it("CLI 가 파일에 쓴 뒤 sync 하면 대기 해소", async () => {
    expect(await sync("웹 판 2\n", backendAdmin)).toMatchObject({ state: "in_sync" });
    expect((await pull()).docs).toEqual([]);
  });
});

describe("기존 문서 옮김(이 migration 이전 sync 판)", () => {
  it("file_sha256 이 비어 있던 문서는 파일 sync 가 그대로 반영한다", async () => {
    await db.query("update app.dev_docs set file_sha256 = null where path = $1", [PATH]);
    expect(await sync("옛 판에서 이어서\n")).toMatchObject({ changed: true, state: "in_sync" });
  });
});
