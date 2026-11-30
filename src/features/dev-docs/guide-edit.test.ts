import { beforeEach, describe, expect, it, vi } from "vitest";

/** DEV-DOCS-GUIDE-EDIT-02 지침 웹 저장: 서버 함수 입력 검사·줄바꿈 맞춤·RPC 인자, 서버 동작 칸·안내(가짜 클라이언트). DB 규칙은 tests/db/dev-guide-edit.test.ts */
const st = vi.hoisted(() => ({ calls: [] as Array<[string, Record<string, unknown> | undefined]>, result: { data: null as unknown, error: null as null | { code?: string; message: string } } }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      st.calls.push([fn, args]);
      return st.result;
    },
  }),
}));

const { saveDevGuide } = await import("./server");
const { saveGuideAction } = await import("@/app/admin/dev-docs/guide-actions");
const { DOC_SYNC_STATE_LABELS, DOC_SYNC_STATES } = await import("./contract");

const BASE = "a".repeat(64);
const PATH = "docs/dev-management/common.md";
const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
beforeEach(() => {
  st.calls = [];
  st.result = { data: { path: PATH, sha256: "b".repeat(64), changed: true, syncState: "web_ahead" }, error: null };
});

describe("saveDevGuide", () => {
  it("줄바꿈 CRLF·CR 을 LF 로 맞춰 보낸다(파일 해시와 어긋나지 않게)", async () => {
    expect(await saveDevGuide({ path: PATH, baseSha: BASE, content: "첫 줄\r\n둘째 줄\r셋째\n" })).toMatchObject({ ok: true, data: { changed: true } });
    expect(st.calls).toEqual([["admin_dev_save_doc", { p_project: "nadaum", p_path: PATH, p_base_sha: BASE, p_content: "첫 줄\n둘째 줄\n셋째\n" }]]);
  });
  it("경로·기준 해시·빈 원문·20만 자 초과는 DB 를 부르지 않는다", async () => {
    expect(await saveDevGuide({ path: "../x.md", baseSha: BASE, content: "a" })).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await saveDevGuide({ path: "docs\\x.md", baseSha: BASE, content: "a" })).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await saveDevGuide({ path: PATH, baseSha: "xyz", content: "a" })).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await saveDevGuide({ path: PATH, baseSha: BASE, content: " \r\n " })).toMatchObject({ ok: false, code: "VALIDATION", message: "지침 원문을 비울 수 없습니다." });
    expect(await saveDevGuide({ path: PATH, baseSha: BASE, content: "가".repeat(200_001) })).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(st.calls).toEqual([]);
  });
  it("그사이 바뀌었으면 CONFLICT(새로 고침 안내)", async () => {
    st.result = { data: null, error: { code: "P0001", message: "CONFLICT: 화면을 연 뒤 원문이 바뀌었습니다" } };
    expect(await saveDevGuide({ path: PATH, baseSha: BASE, content: "a" })).toMatchObject({ ok: false, code: "CONFLICT", message: expect.stringContaining("새로 고친") });
  });
});

describe("saveGuideAction(Front 계약: path·baseSha·content)", () => {
  it("저장 성공·바뀐 것 없음 안내", async () => {
    expect(await saveGuideAction({}, fd({ path: PATH, baseSha: BASE, content: "새 원문" }))).toEqual({ ok: true, message: "지침을 저장했습니다. 저장소 파일에는 CLI pull 로 반영됩니다." });
    st.result = { data: { path: PATH, sha256: BASE, changed: false, syncState: "in_sync" }, error: null };
    expect(await saveGuideAction({}, fd({ path: PATH, baseSha: BASE, content: "같은 원문" }))).toEqual({ ok: true, message: "바뀐 내용이 없습니다." });
  });
  it("입력 오류는 content 칸 오류, 충돌은 안내 문구", async () => {
    expect(await saveGuideAction({}, fd({ path: PATH, baseSha: BASE, content: "  " }))).toEqual({ errors: { content: "지침 원문을 비울 수 없습니다." } });
    st.result = { data: null, error: { message: "CONFLICT: x" } };
    expect(await saveGuideAction({}, fd({ path: PATH, baseSha: BASE, content: "a" }))).toMatchObject({ message: expect.stringContaining("새로 고친") });
  });
});

describe("동기화 상태 이름", () => {
  it("DB 상태 4종과 같고 모두 한글 이름이 있다", () => {
    expect(DOC_SYNC_STATES).toEqual(["in_sync", "web_ahead", "conflict", "empty"]);
    for (const s of DOC_SYNC_STATES) expect(DOC_SYNC_STATE_LABELS[s]).toMatch(/[가-힣]/);
  });
});
