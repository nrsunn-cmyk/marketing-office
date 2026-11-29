// DEV-DOCS-01 (20261129002000): 개발 문서 관리 — 작업·요청·이력·지침 원본, 전환·낙관적 버전·멱등, 수정안,
// 프로젝트 멤버십(기존 로그인 세션 + 역할 매핑) 기반 관리자·역할 CLI(합성 데이터)
import { createHash, randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

let db: Db;
let adminId: string;
let outsiderAdmin: string;
let userId: string;
const member: Record<string, string> = {};
const P = "nadaum";
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

type J = Record<string, unknown> & { version: number; status: string; key: string };
const as = <T = J>(uid: string | null, sql: string, params: unknown[] = []) => asUser(db, uid, async (tx) => (await one<{ r: T }>(tx, `select ${sql} as r`, params)).r);
const admin = <T = J>(sql: string, params: unknown[] = []) => as<T>(adminId, sql, params);
const upsert = (task: Record<string, unknown>, v: number | null = null, idem = randomUUID()) =>
  admin("public.admin_dev_upsert_task($1, $2::jsonb, $3, $4)", [P, JSON.stringify(task), v, idem]);
const move = (key: string, to: string, v: number, o: { note?: string; evidence?: unknown[]; reviewer?: string; idem?: string } = {}) =>
  admin("public.admin_dev_transition_task($1, $2, $3, $4, $5, $6::jsonb, $7, $8)", [P, key, to, v, o.note ?? null, JSON.stringify(o.evidence ?? []), o.reviewer ?? null, o.idem ?? randomUUID()]);
const request = (req: Record<string, unknown>, idem = randomUUID()) => admin("public.admin_dev_create_request($1, $2::jsonb, $3)", [P, JSON.stringify(req), idem]);
const decide = (key: string, action: string, v: number, o: { note?: string; evidence?: string; extra?: unknown } = {}) =>
  admin("public.admin_dev_decide_request($1, $2, $3, $4, $5, $6, $7::jsonb, $8)", [P, key, action, v, o.note ?? null, o.evidence ?? null, JSON.stringify(o.extra ?? {}), randomUUID()]);
const cli = <T = J>(role: string, sql: string, params: unknown[] = []) => as<T>(member[role]!, sql, params);
const sync = (role: string, doc: Record<string, unknown>) => cli(role, "public.dev_cli_sync_doc($1, $2::jsonb)", [P, JSON.stringify(doc)]);
const cliDecide = (role: string, key: string, action: string, v: number, o: { note?: string; evidence?: string; extra?: unknown; idem?: string } = {}) =>
  cli(role, "public.dev_cli_decide_request($1, $2, $3, $4, $5, $6, $7::jsonb, $8)", [P, key, action, v, o.note ?? null, o.evidence ?? null, JSON.stringify(o.extra ?? {}), o.idem ?? randomUUID()]);

beforeAll(async () => {
  db = await createDb();
  adminId = (await seedOwner(db, "dd-admin@example.test")).userId;
  outsiderAdmin = (await seedOwner(db, "dd-admin2@example.test")).userId;
  for (const id of [adminId, outsiderAdmin]) await db.query("insert into app.admins (user_id, note) values ($1, '합성 관리자')", [id]);
  userId = (await seedOwner(db, "dd-user@example.test")).userId;
  for (const role of ["front", "backend", "tester"]) member[role] = (await seedOwner(db, `dd-${role}@example.test`)).userId;
}, 60_000);

describe("프로젝트 멤버십·권한·빈 상태", () => {
  it("멤버가 아니면 전역 관리자라도 NOT_FOUND → 최초 설치 관리자가 등록하면 master", async () => {
    await expectDbError(admin("public.admin_dev_overview($1)", [P]), /NOT_FOUND/);
    expect(await admin("public.admin_dev_bootstrap_project($1, null)", [P])).toEqual({ project: P, created: false, role: "master" });
    member.master = adminId;
    // 이미 멤버가 있으면 다른 관리자는 스스로 등록할 수 없고, 계속 못 본다
    await expectDbError(as(outsiderAdmin, "public.admin_dev_bootstrap_project($1, null)", [P]), /이미 멤버가 있는 프로젝트/);
    await expectDbError(as(outsiderAdmin, "public.admin_dev_overview($1)", [P]), /NOT_FOUND/);
    await expectDbError(as(outsiderAdmin, "public.admin_dev_list_tasks($1, 'done')", [P]), /NOT_FOUND/);
  });

  it("빈 상태: 기초 역할 5개·프로그램 2개, 작업·요청 0, 내 역할 master", async () => {
    const o = await admin<{ counts: object; roleList: Array<{ code: string }>; programList: unknown[]; openRequests: unknown[]; myRole: string; members: Array<{ role: string; me: boolean }> }>("public.admin_dev_overview($1)", [P]);
    expect(o.counts).toEqual({});
    expect(o.roleList.map((r) => r.code)).toEqual(["master", "front", "backend", "tester", "design"]);
    expect(o.programList).toHaveLength(2);
    expect(o.openRequests).toEqual([]);
    expect(o.myRole).toBe("master");
    expect(o.members).toEqual([expect.objectContaining({ role: "master", me: true })]);
    expect(await admin("public.admin_dev_list_tasks($1, 'in_progress')", [P])).toEqual([]);
    expect(await admin("public.admin_dev_list_docs($1)", [P])).toEqual([]);
  });

  it("멤버 넣기: 가입한 계정만, 역할 지정, 마지막 master 는 못 뺌", async () => {
    for (const role of ["front", "backend", "tester"]) {
      expect(await admin("public.admin_dev_set_member($1, $2, $3)", [P, `dd-${role}@example.test`, role])).toEqual({ role, removed: false });
    }
    await expectDbError(admin("public.admin_dev_set_member($1, 'nobody@example.test', 'front')", [P]), /가입한 계정의 이메일이 아닙니다/);
    await expectDbError(admin("public.admin_dev_set_member($1, 'dd-admin@example.test', null)", [P]), /마지막 master/);
    await expectDbError(admin("public.admin_dev_set_member($1, 'dd-admin@example.test', 'front')", [P]), /마지막 master/);
  });

  it("새 프로젝트를 만든 관리자는 그 프로젝트만 보고, 원래 프로젝트 자료는 계속 못 본다", async () => {
    expect(await as(outsiderAdmin, "public.admin_dev_bootstrap_project('other-co', '다른 회사')")).toEqual({ project: "other-co", created: true, role: "master" });
    expect(await as<{ project: { slug: string } }>(outsiderAdmin, "public.admin_dev_overview('other-co')")).toMatchObject({ project: { slug: "other-co" } });
    await expectDbError(as(outsiderAdmin, "public.admin_dev_get_task($1, 'T-ONE')", [P]), /NOT_FOUND/);
    await expectDbError(admin("public.admin_dev_overview('other-co')"), /NOT_FOUND/); // 반대도 마찬가지
  });

  it("일반 로그인은 관리자 RPC FORBIDDEN, 익명은 실행 권한 없음, 표 직접 접근 거부", async () => {
    await expectDbError(as(userId, "public.admin_dev_overview($1)", [P]), /FORBIDDEN/);
    await expectDbError(as(null, "public.admin_dev_overview($1)", [P]), /permission denied/);
    await expectDbError(as(null, "public.dev_cli_inbox($1)", [P]), /permission denied/);
    for (const t of ["dev_tasks", "dev_requests", "dev_docs", "dev_project_members", "dev_idempotency"]) {
      await expectDbError(asUser(db, adminId, (tx) => tx.query(`select * from app.${t}`)), /permission denied/);
    }
  });
});

describe("작업: 만들기·전환·낙관적 버전·멱등", () => {
  it("만들기 → 같은 멱등 키·같은 값은 처음 결과, 같은 키·다른 값은 거절, 같은 ID 새로 만들기는 CONFLICT", async () => {
    const idem = randomUUID();
    const first = { key: "T-ONE", title: "첫 작업", program: "marketing-office", role: "backend", priority: 2, acceptance: "시험 통과" };
    expect(await upsert(first, null, idem)).toMatchObject({ key: "T-ONE", status: "planned", version: 1, role: "backend" });
    expect(await upsert(first, null, idem)).toMatchObject({ key: "T-ONE", version: 1, replayed: true });
    await expectDbError(upsert({ ...first, title: "바꾼 제목" }, null, idem), /이미 다른 요청에 쓴 요청 식별 키/);
    await expectDbError(upsert({ key: "T-ONE", title: "또" }), /CONFLICT/);
    await expectDbError(upsert({ key: "bad key", title: "x" }), /VALIDATION/);
    await expectDbError(upsert({ key: "T-X", title: "x", status: "done" }), /고칠 수 없는 칸/); // 상태는 전환 RPC 로만
  });

  it("고치기: 옛 버전이면 CONFLICT", async () => {
    const t = await upsert({ key: "T-EDIT", title: "고칠 작업" });
    expect(await upsert({ key: "T-EDIT", nextStep: "설계 먼저" }, t.version)).toMatchObject({ version: 2, nextStep: "설계 먼저" });
    await expectDbError(upsert({ key: "T-EDIT", nextStep: "늦은 저장" }, t.version), /CONFLICT/);
  });

  it("흐름: 예정 → 진행 → 검수 대기(근거 필수) → 완료(검수자·근거 필수), 이력에 이전·다음 상태", async () => {
    let t = await upsert({ key: "T-FLOW", title: "흐름", role: "front" });
    await expectDbError(move("T-FLOW", "done", t.version), /VALIDATION/); // 허용 표 밖
    t = await move("T-FLOW", "in_progress", t.version);
    await expectDbError(move("T-FLOW", "in_review", t.version), /근거가 필요/);
    t = await move("T-FLOW", "in_review", t.version, { evidence: [{ type: "commit", ref: "abc1234" }] });
    await expectDbError(move("T-FLOW", "done", t.version, { evidence: [{ type: "qa", ref: "QA-1" }] }), /검수자와 근거/);
    const idem = randomUUID();
    const reviewV = t.version;
    t = await move("T-FLOW", "done", reviewV, { reviewer: "master", evidence: [{ type: "qa", ref: "QA-1" }], idem });
    expect(t).toMatchObject({ status: "done", reviewer: "master", deployStatus: "local" });
    expect((await move("T-FLOW", "done", reviewV, { reviewer: "master", evidence: [{ type: "qa", ref: "QA-1" }], idem })).replayed).toBe(true);
    await expectDbError(move("T-FLOW", "done", 999, { reviewer: "x", evidence: [{}], idem }), /이미 다른 요청에 쓴 요청 식별 키/);
    const d = await admin<{ events: Array<{ kind: string; from: string | null; to: string }> }>("public.admin_dev_get_task($1, 'T-FLOW')", [P]);
    expect(d.events.map((e) => `${e.kind}:${e.from}>${e.to}`)).toEqual([
      "completed:in_review>done", "submitted:in_progress>in_review", "started:planned>in_progress", "assigned:null>planned", "created:null>planned",
    ]);
    expect(await admin("public.admin_dev_list_tasks($1, 'done')", [P])).toEqual([expect.objectContaining({ key: "T-FLOW" })]);
  });

  it("동시 전환: 같은 버전으로 두 번 바꾸면 두 번째는 CONFLICT", async () => {
    const t = await upsert({ key: "T-RACE", title: "경합" });
    await move("T-RACE", "in_progress", t.version);
    await expectDbError(move("T-RACE", "blocked", t.version, { note: "막힘" }), /CONFLICT/);
  });

  it("차단은 사유 필수·진행 목록에 보이고, 선행 작업이 남으면 착수도 재개도 못 함(D1)", async () => {
    let t = await upsert({ key: "T-BLOCK", title: "차단", dependsOn: ["T-EDIT"] });
    await expectDbError(move("T-BLOCK", "in_progress", t.version), /선행 작업/);
    await expectDbError(move("T-BLOCK", "blocked", t.version), /차단 사유/);
    t = await move("T-BLOCK", "blocked", t.version, { note: "키 입력 필요 — 재개: 주인님 입력 뒤" });
    const list = await admin<J[]>("public.admin_dev_list_tasks($1, 'in_progress', null, null, 'blocked')", [P]);
    expect(list.find((x) => x.key === "T-BLOCK")).toMatchObject({ blockedReason: expect.stringContaining("키 입력"), openDeps: ["T-EDIT"] });
    await expectDbError(move("T-BLOCK", "in_progress", t.version), /선행 작업/);
    t = await move("T-BLOCK", "planned", t.version);
    expect(t.blockedReason).toBeNull();
  });

  it("배포 상태는 완료 작업만, 배포 완료에는 버전·근거", async () => {
    const t = await admin<J>("public.admin_dev_get_task($1, 'T-FLOW')", [P]);
    await expectDbError(admin("public.admin_dev_set_deploy($1, 'T-FLOW', 'deployed', null, null, $2, $3)", [P, t.version, randomUUID()]), /버전과 근거/);
    // 실패한 시도(버전 없음)와 같은 키를 그대로 다시 써도 된다(실패는 기록하지 않는다). 같은 키·같은 값 재전송은 처음 결과(O2 확인)
    const idem = randomUUID();
    await expectDbError(admin("public.admin_dev_set_deploy($1, 'T-FLOW', 'deployed', null, null, $2, $3)", [P, t.version, idem]), /버전과 근거/);
    const args = [P, t.version, idem];
    expect(await admin("public.admin_dev_set_deploy($1, 'T-FLOW', 'deployed', 'd470c54', 'vercel run 1', $2, $3)", args)).toMatchObject({ deployStatus: "deployed", deployVersion: "d470c54" });
    expect(await admin("public.admin_dev_set_deploy($1, 'T-FLOW', 'deployed', 'd470c54', 'vercel run 1', $2, $3)", args)).toMatchObject({ deployVersion: "d470c54", replayed: true });
    const e = await admin<J>("public.admin_dev_get_task($1, 'T-EDIT')", [P]);
    await expectDbError(admin("public.admin_dev_set_deploy($1, 'T-EDIT', 'local', null, null, $2, $3)", [P, e.version, randomUUID()]), /완료 판정된 작업만/);
  });

  it("이력은 바꾸거나 지울 수 없다", async () => {
    await expectDbError(db.query("update app.dev_task_events set note = 'x'"), /IMMUTABLE_ROW/);
    await expectDbError(db.query("delete from app.dev_task_events"), /IMMUTABLE_ROW/);
  });
});

describe("요청", () => {
  it("승인 요청 승인 → 연결 작업이 같은 트랜잭션에서 승인 대기 → 예정, 범위가 같으면 제목이 달라도 중복(O1)", async () => {
    const t = await upsert({ key: "T-APPROVE", title: "승인 필요한 작업" });
    await move("T-APPROVE", "awaiting_approval", t.version);
    expect((await admin<J[]>("public.admin_dev_list_tasks($1, 'approvals')", [P])).map((x) => x.key)).toEqual(["T-APPROVE"]);
    const r = await request({ kind: "approval", title: "운영 DB 반영 승인", taskKey: "T-APPROVE", scope: "migration 1개" });
    expect(r).toMatchObject({ kind: "approval", status: "open", duplicate: false, taskKey: "T-APPROVE" });
    expect(String(r.key)).toMatch(/^REQ-\d{6}$/);
    expect(await request({ kind: "approval", title: "제목만 다름", taskKey: "T-APPROVE", scope: "migration 1개" })).toMatchObject({ key: r.key, duplicate: true });
    expect(await decide(String(r.key), "approve", r.version, { note: "승인합니다" })).toMatchObject({ status: "approved", decidedBy: "admin" });
    expect(await admin<J>("public.admin_dev_get_task($1, 'T-APPROVE')", [P])).toMatchObject({ status: "planned" });
    await expectDbError(decide(String(r.key), "approve", r.version), /CONFLICT/);
  });

  it("관리자 직접 실행: 할 일·대상·확인 장소 필수, 완료는 근거 필수, 판단·실행 칸 분리(기록만)", async () => {
    await expectDbError(request({ kind: "admin_exec", title: "로그인" }), /할 일·대상 환경·결과 확인 장소/);
    const r = await request({ kind: "admin_exec", title: "Vercel 로그인", execAction: "vercel login", execTarget: "로컬 PC", execVerifyAt: "vercel whoami 출력", targetRole: "master" });
    const s = await decide(String(r.key), "start", r.version);
    await expectDbError(decide(String(r.key), "done", s.version), /직접 확인한 근거/);
    expect(await decide(String(r.key), "done", s.version, { evidence: "whoami 결과 확인" })).toMatchObject({ status: "done", executedBy: "admin", resultEvidence: "whoami 결과 확인", decidedBy: null });
  });

  it("비밀값 모양은 거절", async () => {
    for (const body of ["비밀번호: hunter2", "api_key=abc", "sk-abcdefghijklmnopqrstuvwxyz", "ghp_abcdefghijklmnopqrstuvwxyz0123456789", "인증 코드: 123456"]) {
      await expectDbError(request({ kind: "role_memo", title: "메모", body }), /API 키는 요청에 적지 마세요/);
    }
    expect(await request({ kind: "role_memo", title: "메모", body: "비밀번호 재설정 화면 확인 필요" })).toMatchObject({ status: "open" });
  });

  it("반려·보류는 사유 필수, 다시 열기", async () => {
    const r = await request({ kind: "role_memo", title: "보류할 메모", targetRole: "front" });
    await expectDbError(decide(String(r.key), "hold", r.version), /사유/);
    const h = await decide(String(r.key), "hold", r.version, { note: "다음 주" });
    expect((await decide(String(r.key), "reopen", h.version)).status).toBe("open");
    expect((await admin<J[]>("public.admin_dev_list_requests($1, 'pending', null, 'front')", [P])).map((x) => x.key)).toContain(r.key);
  });
});

describe("지침 문서·수정안·역할 CLI(로그인 세션 + 멤버 역할)", () => {
  it("CLI: 내 역할을 세션으로 판단, 멤버 아닌 로그인은 NOT_FOUND", async () => {
    expect(await cli("front", "public.dev_cli_whoami($1)", [P])).toEqual({ project: P, role: "front" });
    await expectDbError(as(userId, "public.dev_cli_whoami($1)", [P]), /NOT_FOUND/);
    await expectDbError(as(outsiderAdmin, "public.dev_cli_inbox($1)", [P]), /NOT_FOUND/);
    const box = await cli<{ tasks: J[] }>("front", "public.dev_cli_inbox($1)", [P]);
    expect(box.tasks.every((t) => t.role === "front" || t.plannedRole === "front")).toBe(true);
    expect((await cli<{ tasks: J[] }>("master", "public.dev_cli_inbox($1)", [P])).tasks.length).toBeGreaterThan(box.tasks.length);
  });

  it("문서 동기화: master·backend 만, 승인 경로만, 같은 내용은 판 1개, 읽기 오류는 원문 유지", async () => {
    await expectDbError(sync("front", { path: "docs/dev-management/a.md", layer: "common", content: "x" }), /FORBIDDEN/);
    for (const path of ["../etc/passwd", "/abs.md", "src/x.md", "docs/../x.md"]) await expectDbError(sync("backend", { path, layer: "common", content: "x" }), /승인된 문서 경로/);
    const body = "# 공통\n한 줄\n두 줄\n세 줄\n";
    const meta = { path: "docs/dev-management/common.md", layer: "common", title: "공통 지침", ownerRole: "master", appliesTo: "모든 세션" };
    expect(await sync("backend", { ...meta, content: body, sourceVersion: "abc1234" })).toMatchObject({ changed: true, sha256: sha(body) });
    expect(await sync("backend", { ...meta, content: body })).toMatchObject({ changed: false });
    await sync("master", { path: "docs/dev-management/role-front.md", layer: "role", title: "Front", content: "front" });
    await sync("backend", { ...meta, error: "읽기 실패" });
    const doc = await admin<{ content: string; versions: unknown[]; fetchError: string }>("public.admin_dev_get_doc($1, 'docs/dev-management/common.md')", [P]);
    expect(doc).toMatchObject({ content: body, fetchError: "읽기 실패" });
    expect(doc.versions).toHaveLength(1);
    const list = await admin<Array<{ path: string; needsFill: boolean }>>("public.admin_dev_list_docs($1)", [P]);
    expect(list.map((d) => [d.path, d.needsFill])).toEqual([["docs/dev-management/common.md", false], ["docs/dev-management/role-front.md", true]]);
  });

  it("수정안: 원문이 바뀌면 자동 반영 없이 근거를 남기고, 충돌 기록·재개, 반영은 동기화된 새 판과 맞아야 기록", async () => {
    const base = sha("# 공통\n한 줄\n두 줄\n세 줄\n");
    await expectDbError(request({ kind: "doc_revision", title: "고침", docPath: "docs/dev-management/common.md", baseSha: "0".repeat(64), changes: [{ start: 2, end: 2, text: "새 줄" }] }), /기준 원문 판/);
    const r = await request({ kind: "doc_revision", title: "둘째 줄 고침", docPath: "docs/dev-management/common.md", baseSha: base, changes: [{ start: 2, end: 2, text: "한 줄(고침)" }], targetRole: "backend" });
    const meta = { path: "docs/dev-management/common.md", layer: "common", title: "공통 지침", ownerRole: "master", appliesTo: "모든 세션" };
    const next = "# 공통\n한 줄(다른 사람)\n두 줄\n세 줄\n";
    await sync("backend", { ...meta, content: next });
    const rq = await admin<{ status: string; events: Array<{ kind: string; note: string }> }>("public.admin_dev_get_request($1, $2)", [P, r.key]);
    expect(rq.status).toBe("open"); // 자동으로 반영·덮어쓰기 하지 않는다
    expect(rq.events[0]).toMatchObject({ kind: "note", note: expect.stringContaining("기준 판 이후 원문이 바뀜") });
    const b = await admin<{ baseContent: string; currentContent: string; currentSha: string }>("public.admin_dev_revision_bases($1, $2)", [P, r.key]);
    expect(b).toMatchObject({ baseContent: "# 공통\n한 줄\n두 줄\n세 줄\n", currentContent: next, currentSha: sha(next) });
    await expectDbError(decide(String(r.key), "conflict", r.version, { extra: { ranges: [] } }), /재개 조건/);
    const c = await decide(String(r.key), "conflict", r.version, { note: "2줄이 겹침 — 최신 원문 기준으로 다시 작성", extra: { ranges: [{ start: 2, end: 2 }] } });
    expect(c).toMatchObject({ status: "conflict", conflictRanges: [{ start: 2, end: 2 }] });
    const o = await decide(String(r.key), "reopen", c.version);
    // 반영 기록: 아직 동기화하지 않은 해시면 거절, 반영 후 동기화한 판이면 기록(대상 역할 CLI)
    const applied = "# 공통\n한 줄(다른 사람, 고침)\n두 줄\n세 줄\n";
    await expectDbError(cliDecide("backend", String(r.key), "done", o.version, { evidence: "커밋 반영", extra: { commit: "abc1234", appliedSha: sha(applied) } }), /먼저 동기화/);
    await sync("backend", { ...meta, content: applied });
    expect(await cliDecide("backend", String(r.key), "done", o.version, { evidence: "커밋 반영", extra: { commit: "abc1234", appliedSha: sha(applied) } })).toMatchObject({ status: "done", appliedCommit: "abc1234", executedBy: "backend" });
  });

  it("CLI 처리 기록: 대상 역할만, 승인·반려는 관리자 화면만, 멱등 키는 호출자에 묶임(D2)", async () => {
    const memo = await request({ kind: "role_memo", title: "front 메모", targetRole: "front" });
    await expectDbError(cliDecide("tester", String(memo.key), "done", memo.version), /NOT_FOUND/);
    const idem = randomUUID();
    expect((await cliDecide("front", String(memo.key), "hold", memo.version, { note: "내일", idem })).status).toBe("on_hold");
    expect((await cliDecide("front", String(memo.key), "hold", memo.version, { note: "내일", idem })).replayed).toBe(true);
    await expectDbError(cliDecide("master", String(memo.key), "hold", memo.version, { note: "내일", idem }), /이미 다른 요청에 쓴 요청 식별 키/);
    const appr = await request({ kind: "approval", title: "CLI 승인 시험", taskKey: "T-EDIT", targetRole: "front", scope: "CLI 시험" });
    for (const action of ["approve", "reject"]) await expectDbError(cliDecide("front", String(appr.key), action, appr.version), /관리자 화면/);
  });

  it("멤버에서 빼면 CLI 도 바로 NOT_FOUND", async () => {
    expect(await admin("public.admin_dev_set_member($1, 'dd-tester@example.test', null)", [P])).toEqual({ role: null, removed: true });
    await expectDbError(cli("tester", "public.dev_cli_whoami($1)", [P]), /NOT_FOUND/);
  });

  it("요청 이력도 바꿀 수 없고, 열람 기록에는 본문·원문·이메일 없이 키만", async () => {
    await expectDbError(db.query("delete from app.dev_request_events"), /IMMUTABLE_ROW/);
    const rows = (await db.query<{ params: object }>("select params from public.admin_access_log where rpc like 'admin_dev_%'")).rows;
    expect(rows.length).toBeGreaterThan(10);
    const all = JSON.stringify(rows);
    expect(all).not.toContain("한 줄(고침)");
    expect(all).not.toContain("whoami 결과 확인");
    expect(all).not.toContain("dd-front@example.test");
  });
});
