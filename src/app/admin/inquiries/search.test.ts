import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AdminPublicInquiry } from "@/features/public-inquiries/contract";

/** ADM-A5 일부 /admin/inquiries 찾기: 폼·주소 유지·안내(합성 데이터) */
vi.mock("@/features/admin/server", () => ({ isAdmin: async () => true, countAdminNewPublicInquiries: async () => ({ ok: true, data: 0 }) }));
vi.mock("@/features/public-inquiries/server", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("../../_components/action-form", async () => {
  const { createElement: h } = await import("react");
  return { ActionForm: ({ submitLabel, children }: { submitLabel: string; children?: unknown }) => h("form", null, children as never, h("button", { type: "submit" }, submitLabel)) };
});
vi.mock("../admin.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("../../ui.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));

const { InquiriesView } = await import("./inquiries-view");
const { inquiriesHref } = await import("./inquiries-href");
const { INQ_COPY } = await import("./inquiry-copy");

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
