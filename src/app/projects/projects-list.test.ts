import { describe, expect, it } from "vitest";
import { afterChangeLink, AUTH_RECOVERY_COPY } from "../_components/auth-recovery-copy";
import { taskRowLabel } from "./[projectId]/task-row-label";
import { PROJECTS_COPY, splitArchived } from "./projects-list";

describe("프로젝트 목록 보관 나누기 (UX-SCENARIO-AUDIT-06 D3)", () => {
  it("보관만 따로 모으고 각 묶음의 순서는 그대로", () => {
    const rows = [
      { id: "a", status: "active" },
      { id: "b", status: "archived" },
      { id: "c", status: "completed" },
      { id: "d", status: "archived" },
    ];
    const { open, archived } = splitArchived(rows);
    expect(open.map((r) => r.id)).toEqual(["a", "c"]);
    expect(archived.map((r) => r.id)).toEqual(["b", "d"]);
  });
  it("접힘 제목은 AGY 확정 문구", () => {
    expect(PROJECTS_COPY.archivedSummary(3)).toBe("보관된 프로젝트 (3)");
    expect(PROJECTS_COPY.archivedListLabel).toBe("보관된 프로젝트 목록");
    expect(PROJECTS_COPY.onlyArchived).toBe("진행 중인 프로젝트가 없습니다. 새 프로젝트를 만들거나 아래에서 보관된 프로젝트를 확인하세요.");
  });
});

describe("작업 줄 이름 (D2)", () => {
  it("'유형 (날짜)' — 유형 이름의 가운뎃점과 겹치지 않는다(P1)", () => {
    expect(taskRowLabel("로고 브리프", "11월 28일")).toBe("로고 브리프 (11월 28일)");
    expect(taskRowLabel("로고 브리프·프롬프트", "2025년 12월 31일")).toBe("로고 브리프·프롬프트 (2025년 12월 31일)");
  });
});

describe("비밀번호 찾기·변경 뒤 안내 (A1·A2)", () => {
  it("AGY 확정 문구", () => {
    expect(AUTH_RECOVERY_COPY).toMatchObject({
      resendNote: "메일이 오지 않으면 스팸함을 확인하거나 다시 요청해 주세요.",
      resendLink: "재설정 메일 다시 받기",
      changed: "비밀번호를 변경했습니다. 다음부터 새 비밀번호로 로그인합니다.",
    });
    expect(AUTH_RECOVERY_COPY.changed).not.toContain("로그인해 주세요");
  });
  it("이동 단추는 역할별 첫 화면", () => {
    expect(afterChangeLink("/workspace")).toEqual({ href: "/workspace", label: "업무실로 가기" });
    expect(afterChangeLink("/admin")).toEqual({ href: "/admin", label: "관리자 화면으로 가기" });
  });
});
