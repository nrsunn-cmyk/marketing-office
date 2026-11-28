import { describe, expect, it } from "vitest";
import { CLIENT_ARCHIVE_COPY } from "./client-archive-copy";

describe("보관한 고객 문구 (UX-SCENARIO-AUDIT-07 C1)", () => {
  it("AGY 확정 문구", () => {
    expect(CLIENT_ARCHIVE_COPY).toEqual({
      archivedNotice: "보관된 고객입니다. 새 프로젝트나 회사 프로필을 추가하려면 먼저 고객 보관을 해제해 주세요.",
      archiveHelp: "이 고객을 보관 목록으로 옮깁니다. 이미 만들어진 프로젝트는 그대로 유지됩니다.",
    });
  });
});
