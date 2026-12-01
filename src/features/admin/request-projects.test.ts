import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** CLIENT-PROGRESS-01 P2 서버 함수: 입력 검사·RPC 인자·결과 변환·오류 숨김(가짜 클라이언트). DB 규칙은 tests/db/client-progress.test.ts */
const st = vi.hoisted(() => ({
  calls: [] as Array<{ fn: string; args?: Record<string, unknown> }>,
  result: {} as Record<string, { data: unknown; error: unknown }>,
  storage: [] as Array<{ op: string; args: unknown[] }>,
  signFail: false,
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      st.calls.push({ fn, args });
      return st.result[fn] ?? { data: null, error: null };
    },
    storage: {
      from: (bucket: string) => ({
        createSignedUploadUrl: async (path: string) => {
          st.storage.push({ op: "createSignedUploadUrl", args: [bucket, path] });
          return st.signFail ? { data: null, error: { message: "denied" } } : { data: { token: "tok", path }, error: null };
        },
        createSignedUrl: async (path: string, sec: number, opt: unknown) => {
          st.storage.push({ op: "createSignedUrl", args: [bucket, path, sec, opt] });
          return { data: { signedUrl: `https://s.test/${path}?token=t&download=` }, error: null };
        },
        remove: async (paths: string[]) => {
          st.storage.push({ op: "remove", args: [bucket, paths] });
          return { data: null, error: null };
        },
      }),
    },
  }),
}));
const m = await import("./request-projects");

const ID = "11111111-1111-4111-8111-111111111111";
const ID2 = "22222222-2222-4222-8222-222222222222";
const row = { id: ID, inquiry_id: ID2, ref_code: "ND-261201-ABCDEF", company_name: "합성 상회", kind: "music", title: "음악 제작", stage: "in_progress", stage_changed_at: "2026-12-01T01:00:00Z", revision: 3, updated_at: "t", docs_total: 2, docs_received: 1, items_total: 4 };
let errSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  st.calls.length = 0;
  st.storage.length = 0;
  st.signFail = false;
  st.result = {};
  errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => errSpy.mockRestore());

describe("목록", () => {
  it("거르기 인자와 결과 변환(모르는 단계 키는 버림)", async () => {
    st.result.admin_list_request_projects = { data: { items: [row], counts: { received: 2, in_progress: 1, bogus: 9 }, stale: 1 }, error: null };
    const r = await m.listRequestProjects({ stage: "in_progress", kind: "music", inquiryId: "not-uuid" });
    expect(st.calls[0]).toEqual({ fn: "admin_list_request_projects", args: { p_stage: "in_progress", p_kind: "music", p_inquiry_id: null, p_limit: 300, p_query: null } });
    expect(r).toEqual({
      ok: true,
      data: {
        items: [{ id: ID, inquiryId: ID2, refCode: "ND-261201-ABCDEF", companyName: "합성 상회", kind: "music", title: "음악 제작", stage: "in_progress", stageChangedAt: "2026-12-01T01:00:00Z", revision: 3, updatedAt: "t", docsTotal: 2, docsReceived: 1, itemsTotal: 4, stale: false }],
        counts: { received: 2, in_progress: 1 },
        stale: 1,
      },
    });
  });
  it("관리자가 아니면 NOT_FOUND(화면을 숨김), 그 밖의 오류는 코드만 기록", async () => {
    st.result.admin_list_request_projects = { data: null, error: { code: "42501", message: "FORBIDDEN: 관리자만" } };
    expect(await m.listRequestProjects()).toMatchObject({ ok: false, code: "NOT_FOUND" });
    st.result.admin_list_request_projects = { data: null, error: { code: "XX000", message: "내부 원문" } };
    const r = await m.listRequestProjects();
    expect(r).toMatchObject({ ok: false, code: "ERROR" });
    expect(JSON.stringify(errSpy.mock.calls)).not.toContain("내부 원문");
  });
});

describe("상세", () => {
  it("이력·자료·기록 변환", async () => {
    st.result.admin_get_request_project = {
      data: {
        ...row,
        stage_log: [{ from_stage: null, to_stage: "received", note: null, changed_at: "a" }, { from_stage: "received", to_stage: "in_progress", note: "계약금", changed_at: "b" }],
        items: [{ id: ID2, kind: "required_doc", title: "사업자등록증", description: null, stage: null, link_url: null, has_file: false, file_name: null, doc_status: "received", client_visible: true, revision: 2, updated_at: "u" }],
        updates: [{ id: ID, stage: "in_progress", title: "1차 시안", body: "본문", item_ids: [ID2], client_visible: false, revision: 1, created_at: "c" }],
      },
      error: null,
    };
    const r = await m.getRequestProject(ID);
    expect(r.ok && r.data.stageLog[1]).toEqual({ fromStage: "received", toStage: "in_progress", note: "계약금", changedAt: "b", changedByEmail: null });
    expect(r.ok && r.data.items[0]).toMatchObject({ kind: "required_doc", docStatus: "received", clientVisible: true, hasFile: false });
    expect(r.ok && r.data.updates[0]).toMatchObject({ title: "1차 시안", itemIds: [ID2], clientVisible: false });
  });
  it("id 형식이 틀리면 DB 를 부르지 않는다", async () => {
    expect(await m.getRequestProject("x")).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(st.calls).toEqual([]);
  });
});

describe("쓰기", () => {
  it("단계 저장: 인자, 메모 앞뒤 공백 제거, 판 번호 충돌은 CONFLICT", async () => {
    st.result.admin_set_request_project_stage = { data: row, error: null };
    await m.setRequestProjectStage({ id: ID, stage: "review", note: "  검수 요청  ", revision: 3 });
    expect(st.calls[0]).toEqual({ fn: "admin_set_request_project_stage", args: { p_id: ID, p_stage: "review", p_note: "검수 요청", p_expected_revision: 3 } });
    st.result.admin_set_request_project_stage = { data: null, error: { code: "P0001", message: "CONFLICT: 다른 관리자가 먼저" } };
    expect(await m.setRequestProjectStage({ id: ID, stage: "review", revision: 2 })).toMatchObject({ ok: false, code: "CONFLICT" });
    expect(await m.setRequestProjectStage({ id: ID, stage: "nope", revision: 2 })).toMatchObject({ ok: false, code: "VALIDATION" });
  });
  it("자료 저장: 필요 문서는 상태 기본 요청함, 다른 종류는 상태 없음, http 링크 거절", async () => {
    st.result.admin_save_request_project_item = { data: { id: ID2 }, error: null };
    await m.saveProjectItem({ projectId: ID, kind: "required_doc", title: " 사업자등록증 ", clientVisible: true });
    expect(st.calls[0]!.args).toEqual({
      p_project_id: ID, p_item_id: null,
      p_data: { kind: "required_doc", title: "사업자등록증", description: null, stage: null, link_url: null, doc_status: "requested", client_visible: true },
      p_expected_revision: null,
    });
    await m.saveProjectItem({ projectId: ID, kind: "image", title: "시안", docStatus: "checked", linkUrl: "https://a.test/x.png", clientVisible: false });
    expect((st.calls[1]!.args!.p_data as Record<string, unknown>).doc_status).toBeNull();
    expect(await m.saveProjectItem({ projectId: ID, kind: "image", title: "x", linkUrl: "http://a.test", clientVisible: false })).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await m.saveProjectItem({ projectId: ID, kind: "image", title: "x", linkUrl: "javascript:alert(1)", clientVisible: false })).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(st.calls.length).toBe(2);
  });
  it("DB 검사 문구는 칸 이름을 떼고 한글로 보여 준다", async () => {
    st.result.admin_save_request_project_update = { data: null, error: { code: "22023", message: "VALIDATION: item_ids: 이 프로젝트의 자료만 붙일 수 있습니다" } };
    const r = await m.saveProjectUpdate({ projectId: ID, stage: "in_progress", title: "t", itemIds: [ID2, ID2], clientVisible: true });
    expect(r).toEqual({ ok: false, code: "VALIDATION", message: "이 프로젝트의 자료만 붙일 수 있습니다." });
    expect((st.calls[0]!.args!.p_data as Record<string, unknown>).item_ids).toEqual([ID2]); // 겹친 자료는 하나로
  });
  it("프로젝트 더하기는 신청 id, 고치기는 프로젝트 id 만 보낸다", async () => {
    st.result.admin_save_request_project = { data: row, error: null };
    await m.saveRequestProject({ inquiryId: ID2, kind: "app", title: "주문 앱" });
    await m.saveRequestProject({ id: ID, inquiryId: ID2, kind: "app", title: "주문 앱", revision: 3 });
    expect(st.calls.map((c) => [c.args!.p_id, c.args!.p_inquiry_id])).toEqual([[null, ID2], [ID, null]]);
    expect(await m.saveRequestProject({ inquiryId: ID2, kind: "game", title: "x" })).toMatchObject({ ok: false, code: "VALIDATION" });
  });
  it("숨기기: 종류는 item·update 만", async () => {
    expect(await m.hideProjectRecord({ type: "project", id: ID, revision: 1 })).toMatchObject({ ok: false, code: "NOT_FOUND" });
    await m.hideProjectRecord({ type: "item", id: ID, revision: 1 });
    expect(st.calls[0]).toEqual({ fn: "admin_hide_request_project_record", args: { p_type: "item", p_id: ID, p_expected_revision: 1 } });
  });
});

describe("자료함 파일(P5)", () => {
  it("올리기 예약: 이름·형식·크기 검사(DB 부르기 전), 통과하면 예약 뒤 서명 올리기 토큰", async () => {
    for (const bad of [
      { fileName: "a/b.png", mime: "image/png", size: 10 },
      { fileName: "a\\b.png", mime: "image/png", size: 10 }, // 역슬래시
      { fileName: "a\u0001.png", mime: "image/png", size: 10 }, // 제어 문자
      { fileName: "a.svg", mime: "image/svg+xml", size: 10 },
      { fileName: "a.png", mime: "image/png", size: 52428801 },
      { fileName: " ", mime: "image/png", size: 10 },
    ]) expect(await m.beginItemUpload({ itemId: ID, ...bad })).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(st.calls).toEqual([]);
    st.result.admin_begin_project_item_upload = { data: { upload_id: ID2, storage_key: `p/${ID}/${ID2}.png` }, error: null };
    const r = await m.beginItemUpload({ itemId: ID, fileName: " 최종 시안.png ", mime: "image/png", size: 10 });
    expect(st.calls[0]!.args).toEqual({ p_item_id: ID, p_file_name: "최종 시안.png", p_mime: "image/png", p_size: 10 });
    expect(st.storage).toEqual([{ op: "createSignedUploadUrl", args: ["client-progress", `p/${ID}/${ID2}.png`] }]);
    expect(r).toEqual({ ok: true, data: { uploadId: ID2, path: `p/${ID}/${ID2}.png`, token: "tok", expiresAt: "" } });
  });
  it("서명 올리기 주소를 못 만들면 일반 오류(저장소 메시지는 화면·기록에 없음)", async () => {
    st.result.admin_begin_project_item_upload = { data: { upload_id: ID2, storage_key: "k" }, error: null };
    st.signFail = true;
    expect(await m.beginItemUpload({ itemId: ID, fileName: "a.png", mime: "image/png", size: 10 })).toMatchObject({ ok: false, code: "ERROR" });
    expect(JSON.stringify(errSpy.mock.calls)).not.toContain("denied");
  });
  it("확정 뒤 지울 파일을 저장소에서 지우고 DB 에 확인한다", async () => {
    st.result.admin_finish_project_item_upload = { data: { id: ID, revision: 4 }, error: null };
    st.result.admin_list_progress_file_trash = { data: ["old/key.png"], error: null };
    st.result.admin_confirm_progress_file_trash = { data: 1, error: null };
    expect(await m.finishItemUpload({ uploadId: ID2, sha256: "A".repeat(64), revision: 3 })).toEqual({ ok: true, data: { id: ID, revision: 4 } });
    expect(st.calls[0]!.args).toEqual({ p_upload_id: ID2, p_sha256: "a".repeat(64), p_expected_revision: 3 });
    expect(st.storage).toEqual([{ op: "remove", args: ["client-progress", ["old/key.png"]] }]);
    expect(st.calls.map((c) => c.fn)).toEqual(["admin_finish_project_item_upload", "admin_list_progress_file_trash", "admin_confirm_progress_file_trash"]);
  });
  it("관리자 받기 링크는 60초·내려받기·한글 이름 한 번만 인코딩", async () => {
    st.result.admin_project_item_file = { data: { storage_key: "p/i/u.pdf", file_name: "견적서.pdf" }, error: null };
    const r = await m.adminItemFileUrl(ID);
    expect(st.storage[0]).toEqual({ op: "createSignedUrl", args: ["client-progress", "p/i/u.pdf", 60, { download: true }] });
    expect(r.ok && new URL(r.data.url).searchParams.get("download")).toBe("견적서.pdf");
  });
  it("지울 파일이 없으면 저장소를 부르지 않는다", async () => {
    st.result.admin_list_progress_file_trash = { data: [], error: null };
    expect(await m.purgeProgressFileTrash()).toEqual({ ok: true, data: 0 });
    expect(st.storage).toEqual([]);
  });
});
