import { expect, it, vi } from "vitest";
import { parseLegalBody } from "@/features/legal/parse";

const M = vi.hoisted(() => ({ rpc: vi.fn(), tag: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, updateTag: M.tag, cacheLife: () => {}, cacheTag: () => {} }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({ rpc: M.rpc }), createSupabaseAnonClient: async () => ({ rpc: M.rpc }) }));
const { cachedLegalDocs } = await import("@/features/legal/public");
const { publishLegalDocAction, saveLegalDraftAction } = await import("@/app/admin/legal/actions");
const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

it("조항 나누기: 글 순서, 목록, 표, 범위 표시", () => {
  expect(parseLegalBody("머리말\r\n\r\n제1조 (목적)\n본문\n- 가\n- 나\n끝\n## 표 [고객 계정]\n| 곳 | 일 |\n|---|---|\n| A | 1 |\n| B | |\n제2조에 따라 처리")).toEqual([
    { title: "", scope: "all", blocks: [{ type: "text", text: "머리말" }] },
    { title: "제1조 (목적)", scope: "all", blocks: [{ type: "text", text: "본문" }, { type: "list", items: ["가", "나"] }, { type: "text", text: "끝" }] },
    { title: "표", scope: "client", blocks: [{ type: "table", head: ["곳", "일"], rows: [["A", "1"], ["B", ""]] }, { type: "text", text: "제2조에 따라 처리" }] },
  ]);
  expect(parseLegalBody("")).toEqual([]);
});

it("저장: 줄바꿈을 맞추고 판 번호를 넘긴다. 모르는 문서는 부르지 않는다", async () => {
  M.rpc.mockResolvedValue({ data: 2, error: null });
  expect(await saveLegalDraftAction({}, fd({ kind: "terms", revision: "1", title: "t", body: "a\r\nb" }))).toMatchObject({ ok: true });
  expect(M.rpc).toHaveBeenLastCalledWith("admin_save_legal_draft", { p_kind: "terms", p_title: "t", p_body: "a\nb", p_revision: 1 });
  M.rpc.mockClear();
  expect((await saveLegalDraftAction({}, fd({ kind: "x" }))).ok).toBeUndefined();
  expect(M.rpc).not.toHaveBeenCalled();
});

it("게시: 확인 체크와 날짜를 보고, 성공하면 공개 화면 캐시를 지운다", async () => {
  const ok = { kind: "policy", revision: "3", confirm: "on" };
  M.rpc.mockClear();
  for (const bad of [{ ...ok, confirm: "" }, { ...ok, effectiveOn: "2020-01-01" }, { ...ok, effectiveOn: "내일" }]) expect((await publishLegalDocAction({}, fd(bad))).errors).toBeDefined();
  expect(M.rpc).not.toHaveBeenCalled();
  M.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "VALIDATION: 빈칸을 채워 주세요" } });
  expect(await publishLegalDocAction({}, fd(ok))).toEqual({ message: "빈칸을 채워 주세요." });
  expect(M.tag).not.toHaveBeenCalled();
  M.rpc.mockResolvedValue({ data: "policy-20991231-1", error: null });
  expect(await publishLegalDocAction({}, fd({ ...ok, effectiveOn: "2099-12-31" }))).toMatchObject({ ok: true });
  expect(M.rpc).toHaveBeenLastCalledWith("admin_publish_legal_doc", { p_kind: "policy", p_revision: 3, p_effective_at: "2099-12-30T15:00:00.000Z" });
  expect(M.tag).toHaveBeenCalledWith("legal-docs");
});

it("공개 읽기: 처리방침은 policy 에서 읽고, 없으면 null, 오류면 던진다", async () => {
  M.rpc.mockImplementation(async (_fn: string, a: { p_kind: string }) =>
    a.p_kind === "policy" ? { data: { version: "policy-1", title: "처리방침", body: "머리말\n## 가 [공개 상담]\n본문", effective_at: "2026-12-31T15:00:00Z" }, error: null } : { data: null, error: null });
  expect(await cachedLegalDocs()).toMatchObject({
    terms: null,
    privacy: { version: "policy-1", effective: "2027-01-01", clauses: [{ id: "c1", title: "안내", badge: "공통" }, { id: "c2", title: "가", scope: "consult", badge: "공개 상담" }] },
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  M.rpc.mockImplementation(async () => ({ data: null, error: { code: "PGRST202", message: "x" } }));
  await expect(cachedLegalDocs()).rejects.toThrow("LEGAL_DOCS_READ_FAILED"); // 오류는 캐시하지 않는다
  vi.stubEnv("NEXT_PHASE", "phase-production-build");
  vi.stubEnv("VERCEL", "1"); // 배포 빌드는 실패해야 404 가 배포되지 않는다
  await expect(cachedLegalDocs()).rejects.toThrow("LEGAL_DOCS_READ_FAILED");
  vi.stubEnv("VERCEL", "");
  expect(await cachedLegalDocs()).toEqual({ privacy: null, terms: null });
  vi.unstubAllEnvs();
});
