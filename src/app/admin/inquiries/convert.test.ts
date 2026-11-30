import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** ADM-A2 업무실로 옮기기: 서버 함수 입력 검사·인자·오류, 서버 동작 안내, 상세 칸 그리기(합성 데이터) */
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
vi.mock("@/features/admin/server", () => ({ isAdmin: async () => true, countAdminNewPublicInquiries: async () => ({ ok: true, data: 0 }) }));
vi.mock("../../_components/action-form", async () => {
  const { createElement: h } = await import("react");
  return { ActionForm: ({ submitLabel, children }: { submitLabel: string; children?: unknown }) => h("form", null, children as never, h("button", { type: "submit" }, submitLabel)) };
});
vi.mock("../admin.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("../../ui.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));

const { convertInquiry, getInquiryConversion } = await import("@/features/admin/inquiry-convert");
const { convertInquiryAction } = await import("./convert-actions");
const { InquiryConvertPanel } = await import("./inquiry-convert");
const { INQ_COPY } = await import("./inquiry-copy");

const ID = "11111111-1111-4111-8111-111111111111";
const C1 = "22222222-2222-4222-8222-222222222222";
const P1 = "33333333-3333-4333-8333-333333333333";
const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
beforeEach(() => {
  st.calls = [];
  st.result = { data: { clientId: C1, projectId: P1, created: true }, error: null };
});

describe("서버 함수", () => {
  it("빈 이름·제목은 null 로(상담 값으로 채움), 앞뒤 공백 제거", async () => {
    expect(await convertInquiry({ inquiryId: ID, clientName: "  ", projectTitle: " 첫 일 " })).toEqual({ ok: true, data: { clientId: C1, projectId: P1, created: true } });
    expect(st.calls).toEqual([["admin_convert_public_inquiry", { p_inquiry_id: ID, p_client_name: null, p_project_title: "첫 일" }]]);
  });
  it("200자 초과·id 형식 오류는 DB 를 부르지 않는다", async () => {
    expect(await convertInquiry({ inquiryId: ID, clientName: "가".repeat(201) })).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await convertInquiry({ inquiryId: "x" })).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(st.calls).toEqual([]);
  });
  it("업무실 없음 안내는 DB 문구 그대로, 비관리자는 NOT_FOUND", async () => {
    st.result = { data: null, error: { code: "22023", message: "VALIDATION: 지금 관리자 계정에 업무실이 없습니다. 업무실을 먼저 만든 뒤 옮겨 주세요" } };
    expect(await convertInquiry({ inquiryId: ID })).toEqual({ ok: false, code: "VALIDATION", message: "지금 관리자 계정에 업무실이 없습니다. 업무실을 먼저 만든 뒤 옮겨 주세요." });
    st.result = { data: null, error: { code: "42501", message: "FORBIDDEN" } };
    expect(await convertInquiry({ inquiryId: ID })).toMatchObject({ ok: false, code: "NOT_FOUND", message: "페이지를 찾을 수 없습니다." });
  });
  it("옮긴 결과 읽기: 없으면 null", async () => {
    st.result = { data: null, error: null };
    expect(await getInquiryConversion(ID)).toEqual({ ok: true, data: null });
    st.result = { data: { clientId: C1, projectId: P1, convertedAt: "2026-11-30T01:00:00Z", convertedBy: "a@example.test" }, error: null };
    expect(await getInquiryConversion(ID)).toEqual({ ok: true, data: { clientId: C1, projectId: P1, convertedAt: "2026-11-30T01:00:00Z", convertedBy: "a@example.test" } });
  });
});

describe("서버 동작", () => {
  it("처음·이미 옮김 안내, 실패는 서버 문구", async () => {
    expect(await convertInquiryAction({}, fd({ id: ID, clientName: "", projectTitle: "" }))).toEqual({ ok: true, message: INQ_COPY.convertDone });
    st.result = { data: { clientId: C1, projectId: P1, created: false }, error: null };
    expect(await convertInquiryAction({}, fd({ id: ID }))).toEqual({ ok: true, message: INQ_COPY.convertAlready });
    st.result = { data: null, error: { code: "P0002", message: "NOT_FOUND: x" } };
    expect(await convertInquiryAction({}, fd({ id: ID }))).toEqual({ message: "상담 접수를 찾을 수 없습니다. 이미 삭제되었을 수 있습니다." });
  });
});

describe("상세 칸", () => {
  const panel = (conversion: Parameters<typeof InquiryConvertPanel>[0]["conversion"]) =>
    renderToString(createElement(InquiryConvertPanel, { inquiryId: ID, companyName: "합성 <상회>", defaultTitle: "합성 · 로고 제작", conversion, action: async () => ({}) }));
  it("아직이면 안내·기본값 채운 폼", () => {
    const html = panel(null);
    expect(html).toContain(INQ_COPY.convertHint);
    expect(html).toContain('value="합성 &lt;상회&gt;"');
    expect(html).toContain('value="합성 · 로고 제작"');
    expect(html).toContain(INQ_COPY.convertSubmit);
  });
  it("옮겼으면 폼 없이 고객·프로젝트 링크", () => {
    const html = panel({ clientId: C1, projectId: P1, convertedAt: "2026-11-30T01:00:00Z", convertedBy: "a@example.test" });
    expect(html).not.toContain("<form");
    expect(html).toContain(`href="/clients/${C1}"`);
    expect(html).toContain(`href="/projects/${P1}"`);
    expect(html).toContain("업무실로 옮겼습니다(a@example.test).");
  });
  it("못 불러오면 오류 안내", () => {
    expect(panel(undefined)).toContain(INQ_COPY.convertLoadError);
  });
});
