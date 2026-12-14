import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/image-analysis/actions", () => ({ analyzeImageAction: vi.fn(async () => ({})) }));

const { ImageAnalysisForm } = await import("./analysis-form");
const C = await import("@/domain/image-analysis");

/** IMAGE-ANALYSIS-CONSENT-01: AGY 문구 v2·배치(주인님·Master 승인) 정적 확인. 체크 뒤 단추가 켜지는 동작은 DOM 시험 도구가 없어 Tester 실화면 확인 몫 */
describe("이미지 설명 분석 실행 폼", () => {
  const html = renderToStaticMarkup(
    createElement(ImageAnalysisForm, {
      assetId: "11111111-1111-4111-8111-111111111111",
      choices: [{ provider: "anthropic", label: "Claude (Anthropic)", models: [{ id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", note: "균형(추천)" }] }],
      defaultChoice: "anthropic:claude-sonnet-5-5",
    }),
  );

  it("AGY 문구가 글자 그대로, 배치는 전송·주의 안내 → [필수] 확인 칸 → 보조 안내 → 분석하기", () => {
    expect(C.IMAGE_ANALYSIS_CONSENT_LABEL).toBe("[필수] 이미지(위치·기기정보 포함)와 브랜드 규칙에 개인정보가 없거나, 외부 AI 분석에 대한 고객 동의를 받았습니다.");
    expect(C.IMAGE_ANALYSIS_CONSENT_HINT).toBe("위 항목을 확인해 체크하면 분석을 시작할 수 있습니다.");
    expect(C.IMAGE_ANALYSIS_CONSENT_REQUIRED).toBe("분석을 실행하려면 개인정보 미포함 또는 고객 동의 확인에 체크해 주세요.");
    const at = (s: string) => html.indexOf(s);
    const order = [C.IMAGE_ANALYSIS_SEND_NOTICE, C.IMAGE_ANALYSIS_PRIVACY_NOTICE, C.IMAGE_ANALYSIS_CONSENT_LABEL, C.IMAGE_ANALYSIS_CONSENT_HINT, "분석하기"].map(at);
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("확인 칸은 기본 미체크, 보조 안내와 연결, 첫 화면에서 분석하기 단추는 비활성", () => {
    const box = /<input[^>]*name="consent"[^>]*\/>/.exec(html)?.[0] ?? "";
    expect(box).toContain('type="checkbox"');
    expect(box).toContain('value="yes"');
    expect(box).not.toContain("checked");
    expect(box).toContain('aria-describedby="img-consent-hint"');
    expect(html).toContain('id="img-consent-hint"');
    expect(html).toMatch(/<button[^>]*disabled[^>]*>분석하기|<button[^>]*disabled=""[^>]*>[^<]*분석하기/);
  });
});
