import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

/** ADM-D3 동의 문구 판 화면·서버 함수(합성 데이터) */
const st = vi.hoisted(() => ({ result: { data: null as unknown, error: null as null | { code?: string; message: string } } }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({ rpc: async () => st.result }) }));
vi.mock("../../admin.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("../../../ui.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
const { listConsentVersions } = await import("@/features/admin/consent");
const { ConsentVersionsView } = await import("./consent-view");

const v2 = { version: "privacy-v2-20261124", publishedOn: "2026-11-24", purpose: "목적", items: "항목", retention: "<b>보관</b>", refusal: "거부", note: "메모", known: true, inquiryCount: 3 };
describe("동의 문구 판", () => {
  it("서버 함수: 열 변환, 비관리자는 NOT_FOUND", async () => {
    st.result = { data: [v2], error: null };
    expect(await listConsentVersions()).toEqual({ ok: true, data: [v2] });
    st.result = { data: null, error: { code: "42501", message: "FORBIDDEN" } };
    expect(await listConsentVersions()).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });
  it("화면: 지금 쓰는 판 표시·건수·4요소 글자 그대로·판 이름 앵커, 원문 없는 판 경고", () => {
    const html = renderToString(createElement(ConsentVersionsView, { rows: [v2, { ...v2, version: "privacy-v0-legacy", known: false, publishedOn: null, note: null, inquiryCount: 1 }] }));
    expect(html).toContain('id="privacy-v2-20261124"');
    expect(html).toContain("(지금 쓰는 판)");
    expect(html).toContain("이 판에 동의한 상담 <!-- -->3<!-- -->건");
    expect(html).toContain("&lt;b&gt;보관&lt;/b&gt;");
    expect(html).toContain("원문이 기록돼 있지 않습니다");
  });
  it("못 불러오면 오류, 없으면 빈 안내", () => {
    expect(renderToString(createElement(ConsentVersionsView, { rows: null }))).toContain("불러오지 못했습니다");
    expect(renderToString(createElement(ConsentVersionsView, { rows: [] }))).toContain("기록된 동의 문구 판이 없습니다");
  });
});
