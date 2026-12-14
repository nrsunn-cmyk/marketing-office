import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../admin-parts", () => ({ kstDateTime: (iso: string) => `KST(${iso})` }));
const { BusinessInfoSection } = await import("./business-info-section");
const base = { companyName: "임시 상호", ceoName: "임시 대표", businessNumber: "000-00-00000", address: "임시 주소", phone: null, email: null, published: false, revision: 3, updatedAt: "2026-12-14T00:00:00Z", provisional: true };
const draw = (info: object | null) => renderToStaticMarkup(createElement(BusinessInfoSection, { info: info as never, action: vi.fn() }));

/** BUSINESS-INFO-ADMIN-01 관리자 「공개 사업자 정보」 */
describe("관리자 공개 사업자 정보", () => {
  it("임시 값이면 공개 전 배지와 안내, 칸마다 이름표와 현재 값, 판 번호, 공개 체크 해제", () => {
    const h = draw(base);
    expect(h).toContain(">공개 전<");
    expect(h).toMatch(/role="status">지금은 임시 값입니다\. 실제 사업자등록번호를 넣어야 공개를 켤 수 있습니다\./);
    for (const [id, name, v] of [["biz-company", "companyName", "임시 상호"], ["biz-ceo", "ceoName", "임시 대표"], ["biz-number", "businessNumber", "000-00-00000"], ["biz-address", "address", "임시 주소"], ["biz-phone", "phone", ""], ["biz-email", "email", ""]]) {
      expect(h).toContain(`<label for="${id}">`);
      expect(h).toMatch(new RegExp(`<input id="${id}"[^>]* name="${name}" value="${v}"`));
    }
    expect(h).toContain('name="revision" value="3"');
    expect(h).toMatch(/<input type="checkbox" name="published"\/>/);
    expect(h).toContain("마지막 변경 KST(2026-12-14T00:00:00Z)");
  });
  it("실제 값으로 공개 중이면 공개 중 배지, 임시 안내 없음, 체크됨", () => {
    const h = draw({ ...base, provisional: false, published: true, businessNumber: "123-45-67890", phone: "02-1", email: "a@b.test" });
    expect(h).toContain(">공개 중<");
    expect(h).not.toContain("임시 값입니다");
    expect(h).toMatch(/name="published" checked=""/);
    expect(h).toMatch(/name="email"[^>]*value="a@b.test"/);
  });
  it("못 읽으면 오류만(빈 폼으로 덮어쓰지 않게)", () => {
    const h = draw(null);
    expect(h).toContain('role="alert"');
    expect(h).not.toContain("<form");
  });
});
