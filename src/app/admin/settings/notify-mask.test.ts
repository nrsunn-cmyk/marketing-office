import { describe, expect, it } from "vitest";
import { NOTIFY_STATUS, maskEmail, maskList, maskPhone, maskRecipient } from "./notify-mask";

describe("알림 받는 사람 가리기 (NOTIFY-SETTINGS-1)", () => {
  it("이메일은 첫 글자와 도메인만", () => {
    expect(maskEmail("owner@nadaum.co.kr")).toBe("o***@nadaum.co.kr");
    expect(maskEmail("a@x.kr")).toBe("a***@x.kr");
    for (const bad of ["", "@x.kr", "abc", "abc@"]) expect(maskEmail(bad)).toBe("***");
  });

  it("전화번호는 끝 4자리만, 짧거나 이상하면 통째로", () => {
    expect(maskPhone("01012345678")).toBe("010-****-5678");
    expect(maskPhone("010-1234-5678")).toBe("010-****-5678");
    expect(maskPhone("021234567")).toBe("****-4567");
    for (const bad of ["", "1234", "abc"]) expect(maskPhone(bad)).toBe("***");
  });

  it("원문 숫자, 아이디가 결과에 남지 않는다", () => {
    expect(maskRecipient("sms", "01012345678")).not.toContain("1234");
    expect(maskRecipient("kakao", "01012345678")).not.toContain("1234");
    expect(maskRecipient("email", "secretname@x.kr")).not.toContain("secretname");
  });

  it("카드 한 줄: 없음, 한 명, 여러 명", () => {
    expect(maskList("email", [])).toBe("받는 사람 없음");
    expect(maskList("email", ["a@x.kr"])).toBe("a***@x.kr");
    expect(maskList("phone", ["01012345678", "01099998888", "01011112222"])).toBe("010-****-5678 외 2명");
  });

  it("상태 4개가 배지 색 3가지로 대응한다(off 는 이력에 쓰지 않음)", () => {
    expect(Object.fromEntries(Object.entries(NOTIFY_STATUS).map(([k, v]) => [k, v.tone]))).toEqual({ sent: "ok", pending: "warn", sending: "warn", failed: "err" });
  });
});
