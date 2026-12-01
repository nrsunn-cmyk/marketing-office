import { describe, expect, it } from "vitest";
import { CONTACT, SERVICE_OPTIONS } from "./brand-copy";
import { firstErrorField, footerPhone, mergePreset, pausedView, telHref, readContactForm, validateContact, type ContactInput } from "./contact-model";

/** NADAUM-BRAND-FRONT-01 상담 폼 화면 쪽 입력 검사(서버 검증은 Backend 3B) */
const ok: ContactInput = {
  company_name: "합성 업체",
  contact_name: "홍길동",
  phone: "010-1234-5678",
  services: ["홈페이지 제작", "로고 제작", "쇼츠·릴스 영상"],
  other_service: "",
  message: "브랜드 홈페이지가 필요합니다.",
  reference_url: "",
  desired_timeline: "",
  budget_range: "",
  privacy_consent: true,
};

describe("상담 폼 입력 검사", () => {
  it("올바른 입력(여러 서비스를 한 번에)은 오류가 없다", () => {
    expect(validateContact(ok)).toEqual({});
  });

  it("필수 칸·서비스 1개 이상·동의가 없으면 각 칸에 오류, 첫 오류는 화면 순서대로", () => {
    const e = validateContact({ ...ok, company_name: "", contact_name: "", phone: "", services: [], message: "", privacy_consent: false });
    expect(Object.keys(e).sort()).toEqual(["company_name", "contact_name", "message", "phone", "privacy_consent", "services"].sort());
    expect(firstErrorField(e)).toBe("company_name");
    expect(firstErrorField(validateContact({ ...ok, services: [] }))).toBe("services");
  });

  it("연락처는 숫자 8~15자리(하이픈·공백·괄호·+ 허용), 글자가 섞이면 오류", () => {
    for (const p of ["010-1234-5678", "02 123 4567", "+82 10-1234-5678", "(031)123-4567"]) expect(validateContact({ ...ok, phone: p }).phone, p).toBeUndefined();
    for (const p of ["1234", "010-abcd-5678", "1".repeat(16)]) expect(validateContact({ ...ok, phone: p }).phone, p).toBeDefined();
  });

  it("'기타'를 고르면 한 줄 내용이 필요하고, 참고 URL 은 http(s) 주소만", () => {
    expect(validateContact({ ...ok, services: ["기타"], other_service: "" }).other_service).toBeDefined();
    expect(validateContact({ ...ok, services: ["기타"], other_service: "브로슈어" })).toEqual({});
    expect(validateContact({ ...ok, reference_url: "javascript:alert(1)" }).reference_url).toBeDefined();
    expect(validateContact({ ...ok, reference_url: "example.com" }).reference_url).toBeDefined();
    expect(validateContact({ ...ok, reference_url: "https://example.com/a" })).toEqual({});
  });

  it("폼 읽기: 7종 밖의 값·중복은 버리고, '기타'를 고르지 않으면 기타 내용은 비운다, 동의는 체크만", () => {
    const fd = new FormData();
    fd.set("company_name", "  합성 업체 ");
    for (const v of ["홈페이지 제작", "홈페이지 제작", "AI 영상", "로고 제작"]) fd.append("services", v);
    fd.set("other_service", "무시됨");
    fd.set("privacy_consent", "on");
    const r = readContactForm(fd);
    expect(r.company_name).toBe("합성 업체");
    expect(r.services).toEqual(["홈페이지 제작", "로고 제작"]);
    expect(r.other_service).toBe("");
    expect(r.privacy_consent).toBe(true);
  });

  it("카드 미리 선택은 기존 선택을 지우지 않고 더한다(화면 순서 유지)", () => {
    expect(mergePreset(["로고 제작"], ["쇼츠·릴스 영상", "광고·상품 이미지"])).toEqual(["쇼츠·릴스 영상", "로고 제작", "광고·상품 이미지"]);
    expect(mergePreset(["홈페이지 제작"], ["홈페이지 제작"])).toEqual(["홈페이지 제작"]);
    expect(SERVICE_OPTIONS).toHaveLength(10);
  });
});

describe("접수 꺼짐 안내 (ADMIN-BATCH1 ⑤)", () => {
  const copy = { pausedDefault: "기본", pausedNoContact: "연락처 없음" };
  const base = { enabled: false, pausedMessage: null, fallbackPhone: null, fallbackEmail: null };
  it("켜져 있거나 상태가 없으면 폼(null)", () => {
    expect(pausedView(undefined, copy)).toBeNull();
    expect(pausedView({ ...base, enabled: true, pausedMessage: "x" }, copy)).toBeNull();
  });
  it("관리자 문구가 먼저, 연락처는 tel·mailto", () => {
    expect(pausedView({ ...base, pausedMessage: " 12월 1일까지 쉽니다 ", fallbackPhone: "02-123-4567", fallbackEmail: "a@b.co" }, copy)).toEqual({
      message: "12월 1일까지 쉽니다",
      contacts: [
        { kind: "phone", value: "02-123-4567", href: "tel:021234567" },
        { kind: "email", value: "a@b.co", href: "mailto:a@b.co" },
      ],
    });
  });
  it("관리자 문구가 없으면 연락처 유무로 기본 문구를 고른다, 이상한 이메일은 뺀다", () => {
    expect(pausedView({ ...base, fallbackPhone: "+82 10-1234-5678" }, copy)).toEqual({ message: "기본", contacts: [{ kind: "phone", value: "+82 10-1234-5678", href: "tel:+821012345678" }] });
    expect(pausedView({ ...base, fallbackEmail: "메일 없음" }, copy)).toEqual({ message: "연락처 없음", contacts: [] });
  });
  it("기본 문구는 서버 거절 문구와 같다", () => {
    expect(CONTACT.pausedDefault).toBe("지금은 온라인 상담 접수를 잠시 쉬고 있습니다. 안내된 연락처로 문의해 주세요.");
  });
});

describe("대표 전화 링크(BRAND-PHONE-01)", () => {
  it("telHref: 숫자와 + 만 남기고, 숫자가 없으면 null", () => {
    expect(telHref("010-8927-7081")).toBe("tel:01089277081");
    expect(telHref("+82 10-8927-7081")).toBe("tel:+821089277081");
    expect(telHref("(02) 123 4567")).toBe("tel:021234567");
    expect(telHref("+")).toBeNull();
    expect(telHref("없음")).toBeNull();
  });
  it("footerPhone: 관리자 값이 전화 모양이면 그 값, 아니면 기본값", () => {
    expect(footerPhone(undefined, "010-8927-7081")).toEqual({ value: "010-8927-7081", href: "tel:01089277081" });
    expect(footerPhone(" 02-123-4567 ", "010-8927-7081")).toEqual({ value: "02-123-4567", href: "tel:021234567" });
    for (const bad of ["", "  ", "전화", "02-123-4567#", "1".repeat(31), "() -"]) expect(footerPhone(bad, "010-8927-7081").value, bad).toBe("010-8927-7081");
  });
});
