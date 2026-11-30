import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AdminPublicInquiry } from "@/features/public-inquiries/contract";

/** ADM-A5 일부 /admin/inquiries 찾기: 폼·주소 유지·안내(합성 데이터) */
vi.mock("@/features/admin/server", () => ({ isAdmin: async () => true, countAdminNewPublicInquiries: async () => ({ ok: true, data: 0 }) }));
const delMock = vi.fn();
vi.mock("@/features/public-inquiries/server", () => ({ deletePublicInquiryAsAdmin: (...a: unknown[]) => delMock(...a) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const redirectTo = vi.fn();
vi.mock("next/navigation", () => ({ redirect: (to: string) => redirectTo(to) }));
vi.mock("../../_components/action-form", async () => {
  const { createElement: h } = await import("react");
  return { ActionForm: ({ submitLabel, children }: { submitLabel: string; children?: unknown }) => h("form", null, children as never, h("button", { type: "submit" }, submitLabel)) };
});
vi.mock("../admin.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("../../ui.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));

const { InquiriesView } = await import("./inquiries-view");
const { inquiriesHref } = await import("./inquiries-href");
const { INQ_COPY } = await import("./inquiry-copy");
const { deleteInquiryAction } = await import("./actions");

const ID = "11111111-1111-4111-8111-111111111111";
const row = {
  id: ID, refCode: "ND-261130-AAAAAA", createdAt: "2026-11-30T03:00:00Z", status: "new", companyName: "합성", contactName: "담당", phone: "010",
  services: ["logo"], serviceLabels: ["로고 제작"], otherService: null, message: "m", referenceUrl: null, desiredTimeline: null, budgetRange: null,
  privacyConsentAt: "2026-11-30T03:00:00Z", consentVersion: "v", statusChangedAt: null, updatedAt: "u",
} as AdminPublicInquiry;
const counts = { new: 1, contacted: 0, quoted: 0, closed: 0 };
const noop = async () => ({});
const view = (p: Record<string, unknown>) =>
  renderToString(createElement(InquiriesView, { counts, rows: [row], nextCursor: null, status: null, cursor: null, selectedId: null, action: noop, deleteAction: noop, ...p }));

describe("주소", () => {
  it("찾기 조건을 싣고, due 보기에서는 뺀다", () => {
    expect(inquiriesHref({ status: "new", q: "꽃 집", from: "2026-11-01", to: "2026-11-30" })).toBe("/admin/inquiries?status=new&q=%EA%BD%83+%EC%A7%91&from=2026-11-01&to=2026-11-30");
    expect(inquiriesHref({ due: true, q: "꽃" })).toBe("/admin/inquiries?due=1");
  });
});

describe("찾기 폼", () => {
  it("GET 폼, 지금 상태를 숨은 칸으로 유지, 입력값 채움, 지우기 링크", () => {
    const html = view({ status: "new", search: { q: "꽃집", from: "2026-11-01", to: "" } });
    expect(html).toContain('action="/admin/inquiries"');
    expect(html).toContain('role="search"');
    expect(html).toContain('<input type="hidden" name="status" value="new"/>');
    expect(html).toContain('value="꽃집"');
    expect(html).toContain('value="2026-11-01"');
    expect(html).toContain(`href="/admin/inquiries?status=new">${INQ_COPY.searchClear}`);
    expect(html).toContain(INQ_COPY.searchOn);
  });
  it("조건이 있으면 탭·고르기·다음 쪽 주소에도 싣는다", () => {
    const html = view({ search: { q: "꽃", from: "", to: "" }, nextCursor: "c|d" });
    expect(html).toContain("/admin/inquiries?status=contacted&amp;q=%EA%BD%83");
    expect(html).toContain(`q=%EA%BD%83&amp;id=${ID}`);
    expect(html).toContain("q=%EA%BD%83&amp;before=c%7Cd");
  });
  it("조건이 없으면 안내·지우기 없음, due 보기에는 폼 없음", () => {
    const plain = view({ search: { q: "", from: "", to: "" } });
    expect(plain).not.toContain(INQ_COPY.searchClear);
    expect(plain).not.toContain(INQ_COPY.searchOn);
    expect(view({ due: true })).not.toContain('role="search"');
  });
  it("찾기 결과가 없을 때와 조건이 틀렸을 때 안내", () => {
    expect(view({ rows: [], search: { q: "없음", from: "", to: "" } })).toContain(INQ_COPY.searchEmpty);
    expect(view({ rows: null, listError: "기간은 최대 366일입니다.", search: { q: "", from: "2025-01-01", to: "2026-12-31" } })).toContain("기간은 최대 366일입니다.");
  });
});

describe("CSV 내려받기 칸", () => {
  it("기간이 있으면 경고 문구와 GET 폼(조건 숨은 칸), 없으면 안내만, due 에는 없음", () => {
    const on = view({ status: "new", search: { q: "꽃", from: "2026-11-01", to: "2026-11-30" } });
    expect(on).toContain('action="/admin/inquiries/export" method="get"');
    for (const v of ['name="status" value="new"', 'name="q" value="꽃"', 'name="from" value="2026-11-01"', 'name="to" value="2026-11-30"']) expect(on).toContain(v);
    expect(on).toContain(INQ_COPY.exportWarn);
    expect(on).toContain(INQ_COPY.exportSubmit);
    expect(on).not.toMatch(/<a[^>]*\/admin\/inquiries\/export/);
    const off = view({ search: { q: "꽃", from: "2026-11-01", to: "" } });
    expect(off).toContain(INQ_COPY.exportNeedPeriod);
    expect(off).not.toContain("/admin/inquiries/export");
    expect(view({ due: true })).not.toContain(INQ_COPY.exportHeading);
  });
});

describe("Tester QA-ADM-A5-SEARCH-01", () => {
  it("D1: 공백만인 검색어는 조건이 아니다(안내·지우기·탭 주소에 q 없음)", () => {
    const html = view({ search: { q: "   ", from: "", to: "" } });
    expect(html).not.toContain(INQ_COPY.searchOn);
    expect(html).not.toContain(INQ_COPY.searchClear);
    expect(html).not.toContain("q=");
    expect(view({ search: { q: "  꽃 ", from: "", to: "" } })).toContain("status=new&amp;q=%EA%BD%83\"");
  });
  it("O1: 찾기 결과에서 지우면 같은 찾기 결과로 돌아간다(조건 숨은 칸 → 주소)", async () => {
    // 확인 영역은 펼친 뒤에만 그려져(클라이언트 상태) 서버 렌더로는 안 보인다 → 부품이 조건을 받아 숨은 칸으로 싣는지 원본으로 본다
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/app/admin/inquiries/delete-inquiry.tsx", "utf8");
    for (const k of ["q", "from", "to"]) expect(src).toContain(`name="${k}" value={search.${k}}`);
    expect(readFileSync("src/app/admin/inquiries/inquiries-view.tsx", "utf8")).toContain("search={search} action={deleteAction}");
    delMock.mockResolvedValue({ ok: true, data: { refCode: "ND-261130-AAAAAA" } });
    const f = new FormData();
    for (const [k, v] of Object.entries({ id: ID, status: "new", q: " 꽃 ", from: "2026-11-01", to: "잘못" })) f.set(k, v);
    await deleteInquiryAction({}, f);
    expect(redirectTo).toHaveBeenLastCalledWith("/admin/inquiries?status=new&q=%EA%BD%83&from=2026-11-01&deleted=ND-261130-AAAAAA");
  });
});
