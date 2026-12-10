import { describe, expect, it } from "vitest";
import { isCaseScope } from "@/features/showcase/contract";
import { CONSENT_COPY, clampScope } from "./case-consent";

describe("FLOW-B-FE-01 /progress 공개 동의 카드", () => {
  const req = { show_client_name: true, show_logo: false, show_images: true, show_industry: false, show_live_url: true };
  it("고객은 요청 범위를 줄이기만 한다(요청 안 한 칸은 켜도 false)", () => {
    const out = clampScope(req, { show_client_name: false, show_logo: true, show_images: true, show_live_url: true });
    expect(out).toEqual({ show_client_name: false, show_logo: false, show_images: true, show_industry: false, show_live_url: true });
    expect(isCaseScope(out)).toBe(true);
  });
  it("확정 문구(AGY 인계서 화면 ④)", () => {
    expect(CONSENT_COPY.give).toBe("선택한 범위로 공개 동의하기");
    expect(CONSENT_COPY.withdraw).toBe("공개 동의 철회 (즉시 비공개)");
    expect(CONSENT_COPY.note("rev")).toContain("연락처·문의 원문은 절대 공개되지 않습니다.");
  });
});
