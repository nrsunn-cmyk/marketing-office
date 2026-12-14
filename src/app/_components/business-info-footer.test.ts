import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/features/business-info/server", () => ({ BUSINESS_INFO_TAG: "business-info", getPublicBusinessInfo: vi.fn() }));
const { BusinessInfoView } = await import("./business-info-footer");
const info = { companyName: "나다움 상회", ceoName: "김대표", businessNumber: "123-45-67890", address: "서울특별시 어딘가로 1, 2층", phone: "02-123-4567", email: "hello@example.test" };
const draw = (o = {}) => renderToStaticMarkup(createElement(BusinessInfoView, { info: { ...info, ...o } }));

/** BUSINESS-INFO-ADMIN-01 공개 바닥글 사업자 정보(AGY FOOTER-PROVIDER-HANDOFF) */
describe("바닥글 사업자 정보", () => {
  it("상호·대표자·등록번호 / 주소 / 연락처 3줄, 이름표 붙은 구역", () => {
    const h = draw();
    expect(h).toContain('aria-label="사업자 정보"');
    expect(h).toContain(">사업자 정보</h2>");
    for (const t of ["상호 <bdi>나다움 상회</bdi>", "대표자 <bdi>김대표</bdi>", "사업자등록번호 <bdi>123-45-67890</bdi>", "사업장 주소 <bdi>서울특별시 어딘가로 1, 2층</bdi>", "문의 전화 <bdi>02-123-4567</bdi>", "문의 이메일 <bdi>hello@example.test</bdi>"])
      expect(h).toContain(t);
    expect(h.match(/<p /g)).toHaveLength(3);
  });
  it("빈 연락처는 라벨째 빠지고, 둘 다 없으면 연락처 줄도 없다", () => {
    const one = draw({ phone: null });
    expect(one).not.toContain("문의 전화");
    expect(one).toContain("문의 이메일");
    const none = draw({ phone: null, email: null });
    expect(none).not.toContain("문의");
    expect(none.match(/<p /g)).toHaveLength(2);
  });
});
