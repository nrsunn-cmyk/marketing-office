import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AdminTodaySection, orderToday, TODAY_COPY, type AdminToday } from "./admin-today";

const item = (kind: "overdue" | "new" | "stale", id: string) => ({ kind, id, companyName: `업체${id}`, title: "홈페이지", at: "2026-12-01T00:00:00Z", stage: "in_progress" });

describe("ADMIN-HOME-TODAY-01 오늘 할 일", () => {
  it("큐 순서: 연락일 지남 → 새 상담 → 정체, 최대 10건", () => {
    const items = [item("stale", "s1"), item("new", "n1"), item("overdue", "o1"), ...Array.from({ length: 12 }, (_, i) => item("new", `n${i + 2}`))];
    const out = orderToday(items);
    expect(out).toHaveLength(10);
    expect(out[0]!.kind).toBe("overdue");
    expect(out[1]!.kind).toBe("new");
  });
  it("새 상담이면서 오늘까지 연락할 상담은 한 줄만('오늘까지 연락' 줄을 남김)", () => {
    const out = orderToday([item("new", "x"), item("overdue", "x"), item("stale", "x")]);
    expect(out.map((i) => i.kind)).toEqual(["overdue", "stale"]);
  });
  it("목록 건수는 서버의 중복 없는 total 을 쓴다(카드 숫자는 그대로)", () => {
    const today: AdminToday = { counts: { newInquiries: 1, overdueContacts: 1, staleProjects: 0, total: 1 }, items: [item("overdue", "x")] };
    const html = renderToStaticMarkup(createElement(AdminTodaySection, { today }));
    expect(html).toContain("지금 바로 처리할 목록 (1건)");
    expect(html.match(/>1건</g)).toHaveLength(2);
  });
  it("0건: 카드 3개 모두 '완료', 초록 안내 한 줄(확정 문구)", () => {
    const html = renderToStaticMarkup(createElement(AdminTodaySection, { today: { counts: { newInquiries: 0, overdueContacts: 0, staleProjects: 0 }, items: [] } }));
    expect(html.match(/>완료</g)).toHaveLength(3);
    expect(html).toContain(TODAY_COPY.emptyTitle);
    expect(html).toContain('role="status"');
    expect(html).not.toContain("지금 바로 처리할 목록");
  });
  it("건수 있으면 배지·이동 주소(기존 화면 필터 그대로)", () => {
    const today: AdminToday = { counts: { newInquiries: 1, overdueContacts: 1, staleProjects: 1 }, items: [item("new", "n1"), item("overdue", "o1"), item("stale", "s1")] };
    const html = renderToStaticMarkup(createElement(AdminTodaySection, { today }));
    expect(html).toContain("지금 바로 처리할 목록 (3건)");
    for (const s of ["확인 필요", "우선 연락", "단계 점검"]) expect(html).toContain(s);
    for (const h of ['href="/admin/inquiries?status=new"', 'href="/admin/inquiries?due=1"', 'href="/admin/projects?stale=1"', 'href="/admin/inquiries?id=o1"', 'href="/admin/projects/s1"']) expect(html).toContain(h);
    expect(html.indexOf("오늘까지 연락<")).toBeLessThan(html.indexOf("상담 확인 →"));
    expect(html).toContain("오늘까지 연락할 상담");
    expect(html).toContain("작업 중 · 마지막 변경");
  });
  it("못 읽으면 안내 한 줄(가짜 0건으로 보이지 않게)", () => {
    const html = renderToStaticMarkup(createElement(AdminTodaySection, { today: null }));
    expect(html).toContain(TODAY_COPY.error);
    expect(html).not.toContain(">완료<");
  });
});
