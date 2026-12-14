import { describe, expect, it } from "vitest";
import { IMAGE_ANALYSIS_LIMITS, checkImageAnalysis, imageAnalysisBlockReason, imageAnalysisUserText, isImageAnalysisMime } from ".";

const OK = {
  summary: "합성 설명",
  altText: "합성 대체 텍스트",
  tags: ["합성"],
  colors: ["#A1B2C3"],
  mood: "차분함",
  brandCheck: [{ rule: "로고 여백", ok: true, note: "" }],
  channelFit: { blog: "본문", instagram: "피드", threads: "첨부" },
};
const asset = { kind: "file", mime: "image/png", bytes: 1000, upload_status: "stored", deleted_at: null, purged_at: null };

describe("대상 조건", () => {
  it("PNG·JPEG·WEBP 5MB 이하·저장 완료·휴지통 아님만 통과", () => {
    expect(imageAnalysisBlockReason(asset)).toBeNull();
    expect(imageAnalysisBlockReason({ ...asset, mime: "image/webp", bytes: IMAGE_ANALYSIS_LIMITS.maxBytes })).toBeNull();
    for (const bad of [{ mime: "image/gif" }, { mime: "application/pdf" }, { mime: null }, { kind: "text" }, { upload_status: "pending" }, { deleted_at: "2026-12-10" }, { purged_at: "2026-12-10" }])
      expect(imageAnalysisBlockReason({ ...asset, ...bad })).toMatch(/PNG·JPEG·WEBP/);
    expect(imageAnalysisBlockReason({ ...asset, bytes: IMAGE_ANALYSIS_LIMITS.maxBytes + 1 })).toMatch(/5MB/);
    expect(imageAnalysisBlockReason({ ...asset, bytes: null })).toMatch(/5MB/);
    expect(isImageAnalysisMime("image/jpeg")).toBe(true);
    expect(isImageAnalysisMime("image/gif")).toBe(false);
  });
});

describe("결과 검사", () => {
  it("정상 결과는 통과", () => {
    expect(checkImageAnalysis(OK)).toEqual({ ok: true, data: OK });
    expect(checkImageAnalysis({ ...OK, brandCheck: [], tags: [], colors: [] }).ok).toBe(true);
  });
  it("길이 초과·형식 밖 키·잘못된 색·개수 초과·빠진 칸은 탈락", () => {
    const bad: unknown[] = [
      { ...OK, summary: "가".repeat(201) },
      { ...OK, altText: "" },
      { ...OK, extra: 1 },
      { ...OK, colors: ["red"] },
      { ...OK, colors: Array(6).fill("#000000") },
      { ...OK, tags: Array(11).fill("a") },
      { ...OK, brandCheck: Array(11).fill({ rule: "r", ok: true, note: "" }) },
      { ...OK, brandCheck: [{ rule: "r", ok: "yes", note: "" }] },
      { ...OK, channelFit: { blog: "a", instagram: "b" } },
      { ...OK, channelFit: { ...OK.channelFit, x: "c" } },
      null,
      "문자열",
    ];
    for (const b of bad) {
      const r = checkImageAnalysis(b);
      expect(r.ok, JSON.stringify(b)?.slice(0, 80)).toBe(false);
      if (!r.ok) expect(r.problems.length).toBeGreaterThan(0);
    }
  });
});

describe("외부로 보내는 글", () => {
  it("브랜드 규칙만 넣고 2000자로 자른다", () => {
    expect(imageAnalysisUserText(null)).toBe("브랜드 규칙: 없음");
    expect(imageAnalysisUserText("  ")).toBe("브랜드 규칙: 없음");
    expect(imageAnalysisUserText("로고는 왼쪽 위")).toContain("로고는 왼쪽 위");
    expect(imageAnalysisUserText("가".repeat(3000)).length).toBeLessThan(2100);
  });
});
