import { describe, expect, it } from "vitest";
import { workLinkOf } from "./work-link";

describe("의뢰 진행 → 제작 작업 연결(ADMIN-IA-IMPL-01)", () => {
  const INQ = "11111111-1111-4111-8111-111111111111";
  it("업무실로 옮긴 상담이면 제작 프로젝트 주소", () => {
    expect(workLinkOf({ ok: true, data: { projectId: "p-1" } }, INQ)).toEqual({
      kind: "open",
      href: "/projects/p-1",
    });
  });
  it("아직 안 옮겼으면 그 상담 화면으로 안내", () => {
    expect(workLinkOf({ ok: true, data: null }, INQ)).toEqual({
      kind: "notYet",
      href: `/admin/inquiries?id=${INQ}`,
    });
  });
  it("못 읽으면 링크를 숨긴다", () => {
    expect(workLinkOf({ ok: false }, INQ)).toBeNull();
  });
});
