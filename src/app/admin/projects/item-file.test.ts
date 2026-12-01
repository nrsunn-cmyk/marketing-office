import { describe, expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));
const { formatBytes, mimeOf } = await import("./item-file");
const { isUploadMime, uploadExtensionOk } = await import("@/features/client-progress/contract");

/** CLIENT-PROGRESS-01 P5 관리자 파일 칸: 형식 짐작과 크기 표기 */
describe("파일 형식 짐작", () => {
  it("브라우저가 준 형식이 먼저, 비어 있으면 확장자(.hwp 등)", () => {
    expect(mimeOf({ name: "a.png", type: "image/png" })).toBe("image/png");
    expect(mimeOf({ name: "계약서.HWP", type: "" })).toBe("application/x-hwp");
    expect(mimeOf({ name: "음원.m4a", type: "" })).toBe("audio/mp4");
    expect(mimeOf({ name: "모름.xyz", type: "" })).toBe("");
  });
  it("실행될 수 있는 형식은 올릴 수 없다", () => {
    for (const bad of ["image/svg+xml", "text/html", "application/javascript", ""]) expect(isUploadMime(bad)).toBe(false);
    for (const good of ["image/png", "application/pdf", "audio/mpeg", "application/x-hwp"]) expect(isUploadMime(good)).toBe(true);
  });
  it("크기 표기", () => {
    expect([formatBytes(512), formatBytes(2048), formatBytes(5 * 1024 * 1024)]).toEqual(["512B", "2.0KB", "5.0MB"]);
  });
});

describe("형식 ↔ 확장자 짝(Tester 경미 지적, DB 와 같은 규칙)", () => {
  it("맞는 짝만", () => {
    expect(uploadExtensionOk("image/png", "로고.PNG")).toBe(true);
    expect(uploadExtensionOk("image/jpeg", "사진.jpeg")).toBe(true);
    expect(uploadExtensionOk("application/x-hwp", "계약서.hwp")).toBe(true);
    for (const [m, n] of [["text/plain", "x.exe"], ["text/plain", "x.html"], ["image/jpeg", "a.png"], ["image/png", "확장자없음"], ["image/svg+xml", "a.svg"]]) {
      expect([m, n, uploadExtensionOk(m!, n!)]).toEqual([m, n, false]);
    }
  });
});
