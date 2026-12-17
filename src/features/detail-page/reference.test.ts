import { describe, expect, it } from "vitest";
import { checkDetailPageCapture, MAX_CAPTURE_BYTES, MAX_DIRECTION_LENGTH, withDetailPageReference } from "./reference";

describe("상세페이지 레퍼런스", () => {
  const brief = { title: "제품 소개", assetCount: 2 };

  it("입력이 비어 있거나 공백뿐이면 원래 브리프를 그대로 반환한다", () => {
    expect(withDetailPageReference(brief, {})).toBe(brief);
    expect(withDetailPageReference(brief, { captureName: " ", structure: "  ", direction: "\n" })).toBe(brief);
  });

  it("제공된 필드만 추가하고 캡처는 직접 확인으로 표시한다", () => {
    expect(withDetailPageReference(brief, { captureName: "sample.png", structure: " 제품 사진 먼저 " })).toEqual({
      ...brief,
      reference: { version: 1, capture: { name: "sample.png", review: "manual" }, structure: "제품 사진 먼저" },
    });
  });

  it("방향 메모 길이를 제한한다", () => {
    expect(withDetailPageReference(brief, { direction: "가".repeat(MAX_DIRECTION_LENGTH + 1) })).toEqual({
      ...brief, reference: { version: 1, direction: "가".repeat(MAX_DIRECTION_LENGTH) },
    });
  });

  it("허용되는 이미지의 파일 형식을 확인한다", async () => {
    const png = new File([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)], "sample.png");
    await expect(checkDetailPageCapture(png)).resolves.toEqual({ ok: true, fileName: "sample.png", mime: "image/png" });
  });

  it("확장자 위장, 빈 이미지, 지원하지 않는 형식 및 초과 용량을 거절한다", async () => {
    const files = [
      new File(["text"], "sample.png"),
      new File([], "sample.png"),
      new File(["GIF89a"], "sample.gif"),
      new File([new Uint8Array(MAX_CAPTURE_BYTES + 1)], "sample.png"),
    ];
    for (const file of files) await expect(checkDetailPageCapture(file)).resolves.toMatchObject({ ok: false });
  });
});
