import { describe, expect, it } from "vitest";
import { LOGO_RESULT_COPY, readLastLogoInput, readLogoResult } from "./logo-result-model";

/** TASK-RESULT-SHAPE-FRONT-GUARD-01: 로고 결과·지난 입력은 형식이 맞을 때만 읽는다 */
const good = {
  brief: "브리프",
  imagePrompt: "프롬프트",
  constraints: [],
  missingInformation: [{ field: "colors", label: "선호 색상" }],
  input: { companyName: "꽃집", strengths: ["친절"], preferredStyles: [], colors: [], references: [], forbidden: [] },
  generator: { mode: "template", templateVersion: "logo-template@1" },
};

describe("로고 결과 형식 검사", () => {
  it("정상 결과는 화면이 쓰는 필드를 돌려준다", () => {
    expect(readLogoResult(good)).toEqual({ brief: "브리프", imagePrompt: "프롬프트", missingInformation: [{ label: "선호 색상" }] });
  });

  it("Tester 재현 모양({brief}만, 빈 값, 다른 타입)은 null", () => {
    for (const c of [{ brief: "api" }, {}, null, undefined, "글자", [], { ...good, missingInformation: "없음" }, { ...good, imagePrompt: 3 }]) {
      expect(readLogoResult(c)).toBeNull();
    }
  });

  it("지난 입력은 로고 입력 형식이 맞을 때만, 아니면 null(기본값 사용)", () => {
    expect(readLastLogoInput(good)?.companyName).toBe("꽃집");
    expect(readLastLogoInput(good)?.strengths).toEqual(["친절"]);
    for (const c of [{ brief: "api" }, { input: {} }, { input: { companyName: "꽃집", strengths: "친절" } }, null, "글자"]) {
      expect(readLastLogoInput(c)).toBeNull();
    }
  });

  it("안내 문구는 결과 영역 대체용 한 줄", () => {
    expect(LOGO_RESULT_COPY.unreadable).toContain("화면에 표시할 수 없는 형식");
  });
});
