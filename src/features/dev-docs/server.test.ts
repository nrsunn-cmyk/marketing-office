import { beforeEach, describe, expect, it, vi } from "vitest";

const st = vi.hoisted(() => ({ calls: [] as Array<[string, Record<string, unknown> | undefined]>, result: { data: null as unknown, error: null as null | { code?: string; message: string } } }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      st.calls.push([fn, args]);
      return st.result;
    },
  }),
}));

import { checkDevRevision, createDevRequest, decideDevRequest, devDbFail, getDevTask, listDevTasks, saveDevTask, transitionDevTask } from "./server";

const IDEM = "11111111-2222-4333-8444-555555555555";
beforeEach(() => {
  st.calls = [];
  st.result = { data: null, error: null };
});

describe("개발 문서 서버 함수(DEV-DOCS-01)", () => {
  it("DB 오류 문구: 관리자 아님은 페이지 없음, VALIDATION·NOT_FOUND 는 문구만, CONFLICT 는 새로 고침 안내, 그 밖은 일반 문구", () => {
    expect(devDbFail("x", { code: "42501", message: "FORBIDDEN: 관리자만" })).toEqual({ ok: false, code: "NOT_FOUND", message: "페이지를 찾을 수 없습니다." });
    expect(devDbFail("x", { message: "VALIDATION: note: 차단 사유와 재개 조건을 적어 주세요" })).toEqual({ ok: false, code: "VALIDATION", message: "차단 사유와 재개 조건을 적어 주세요." });
    expect(devDbFail("x", { message: "NOT_FOUND: 작업을 찾을 수 없습니다" })).toEqual({ ok: false, code: "NOT_FOUND", message: "작업을 찾을 수 없습니다." });
    expect(devDbFail("x", { message: "CONFLICT: 먼저 바꿈" })).toMatchObject({ code: "CONFLICT", message: expect.stringContaining("새로 고친") });
    expect(devDbFail("x", { code: "XX000", message: "boom secret" })).toMatchObject({ code: "ERROR" });
  });

  it("목록: 모르는 상태값은 빼고, 검색어는 자른다", async () => {
    st.result = { data: [], error: null };
    await listDevTasks({ tab: "in_progress", status: "weird", q: "  찾기  " });
    expect(st.calls[0]).toEqual(["admin_dev_list_tasks", { p_project: "nadaum", p_tab: "in_progress", p_role: null, p_program: null, p_status: null, p_q: "찾기" }]);
  });

  it("작업 ID 형식이 틀리면 DB 를 부르지 않는다", async () => {
    expect(await getDevTask("bad key")).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await saveDevTask({ key: "ab", title: "x" }, null, IDEM)).toMatchObject({ ok: false, code: "ERROR" }); // 형식은 맞음(대문자로 보냄), 가짜 DB 가 빈 값을 돌려줌
    expect(await saveDevTask({ key: "T-1", title: "x" }, null, "not-uuid")).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await saveDevTask({ key: "T-1", title: "  " }, null, IDEM)).toMatchObject({ ok: false, message: "작업 제목을 입력해 주세요." });
    expect(await saveDevTask({ key: "T-1", title: "x", dependsOn: ["bad dep"] }, null, IDEM)).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(st.calls.map((c) => c[0])).toEqual(["admin_dev_upsert_task"]); // 소문자 ab 는 대문자로 바꿔 보낸다
    expect(st.calls[0]![1]!.p_task).toEqual({ key: "AB", title: "x" });
  });

  it("저장: 넘긴 칸만 보내고 빈 값은 빈 글자(지우기)", async () => {
    st.result = { data: { key: "T-1", version: 2 }, error: null };
    const r = await saveDevTask({ key: "t-1", nextStep: "  설계  ", scopeFiles: "", dependsOn: ["t-0", "T-0"], priority: 2 }, 1, IDEM);
    expect(r).toEqual({ ok: true, data: { key: "T-1", version: 2 } });
    expect(st.calls[0]).toEqual(["admin_dev_upsert_task", { p_project: "nadaum", p_task: { key: "T-1", nextStep: "설계", scopeFiles: "", priority: 2, dependsOn: ["T-0"] }, p_expected_version: 1, p_idem: IDEM }]);
  });

  it("전환: 빈 근거는 빼고 보낸다", async () => {
    st.result = { data: { key: "T-1" }, error: null };
    await transitionDevTask({ key: "T-1", to: "in_review", expectedVersion: 3, evidence: [{ type: "commit", ref: " abc1234 " }, { type: "x" }] }, IDEM);
    expect(st.calls[0]![1]).toMatchObject({ p_to: "in_review", p_expected_version: 3, p_evidence: [{ type: "commit", ref: "abc1234", note: null }], p_note: null });
  });

  it("요청 만들기: 유형·제목 확인, 문서 수정안만 changes 를 싣는다", async () => {
    expect(await createDevRequest({ kind: "nope", title: "x" }, IDEM)).toMatchObject({ ok: false, code: "VALIDATION" });
    st.result = { data: { key: "REQ-000001", duplicate: false }, error: null };
    await createDevRequest({ kind: "admin_exec", title: " 로그인 ", execAction: "vercel login", execTarget: "PC", execVerifyAt: "whoami", changes: [{ start: 1, end: 1, text: "x" }] }, IDEM);
    expect(st.calls[0]![1]!.p_req).toEqual({ kind: "admin_exec", title: "로그인", execAction: "vercel login", execTarget: "PC", execVerifyAt: "whoami" });
  });

  it("요청 처리: 모르는 처리는 막고, 커밋·해시는 소문자로", async () => {
    expect(await decideDevRequest({ key: "REQ-000001", action: "boom" as never, expectedVersion: 1 }, IDEM)).toMatchObject({ ok: false });
    st.result = { data: { key: "REQ-000001" }, error: null };
    await decideDevRequest({ key: "REQ-000001", action: "done", expectedVersion: 1, commit: "ABC1234", appliedSha: "A".repeat(64) }, IDEM);
    expect(st.calls[0]![1]!.p_extra).toEqual({ commit: "abc1234", appliedSha: "a".repeat(64) });
  });

  it("수정안 확인: DB 원문 두 판으로 충돌 판정", async () => {
    st.result = { data: { baseContent: "a\nb\n", currentContent: "a\nB\n", changes: [{ start: 2, end: 2, text: "bb" }], baseSha: "s1", currentSha: "s2", version: 4 }, error: null };
    expect(await checkDevRevision("REQ-000002")).toEqual({ ok: true, data: { state: "conflict", ranges: [{ start: 2, end: 2 }], changed: [{ start: 2, end: 2 }], baseSha: "s1", currentSha: "s2", version: 4 } });
    expect(await checkDevRevision("bad")).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });
});
