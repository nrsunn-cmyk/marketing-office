import { describe, expect, it } from "vitest";
import { parseWorkboard, roleOf, taskKeyOf } from "../../scripts/dev-docs-cli.mjs";

/** DEV-TASKS-SYNC-01 점유판 해석(합성 점유판). DB 규칙은 tests/db/dev-tasks-sync.test.ts */
const WB = [
  "# 작업 점유판",
  "",
  "## 진행 중",
  "",
  "| CLI | 대상 경로 | 작업 내용 | 시작 |",
  "|---|---|---|---|",
  "| Claude(Backend) CC-BACK-01 | `Plan/x.md` | CLIENT-PROGRESS-01 고객 신청 프로젝트 | 2026-12-01 |",
  "| Claude(Front) CC-ENG-01 | SEO-10-FOUNDATION-01: worktree | ready_review: ea83109 | 2026-12-01 |",
  "| Codex Master / CX-MASTER-01 | 번호 없는 줄 | 조율만 | 2026-12-01 |",
  "| AGY / AG-UI-01 | Design/a.html | ADMIN-LAYOUT-02 시안 | 2026-12-01 |",
  "",
  "## 요청 (다른 CLI가 점유한 파일을 고쳐야 할 때)",
  "| CLI | 대상 | 요청 | 상태 |",
  "| Claude(Tester) | x | REQ-IGNORED-01 무시되어야 함 | 열림 |",
  "",
  "## 완료",
  "",
  "| CLI | 대상 경로 | 결과 |",
  "|---|---|---|",
  "| Claude(Backend) CC-BACK-01 | a | CLIENT-PROGRESS-01 예전 완료 줄(진행 중이 앞선다) |",
  "| Claude(Tester) CC-TEST-01 | b | QA-SEO-10-FOUNDATION-01 PASS |",
  "| Claude(Tester) CC-TEST-01 | c | QA-SEO-10-FOUNDATION-01 더 오래된 줄 |",
  "| Claude(Backend) CC-BACK-01 | d | OLD-TASK-99 아주 오래된 줄 |",
].join("\r\n");

describe("작업 번호·역할", () => {
  it("세션 이름은 작업 번호가 아니다, 숫자가 있는 번호만", () => {
    expect(taskKeyOf("Claude(Backend) CC-BACK-01 CLIENT-PROGRESS-01 작업")).toBe("CLIENT-PROGRESS-01");
    expect(taskKeyOf("UTF-8 인코딩, ADM-A2 전환")).toBe("ADM-A2");
    expect(taskKeyOf("READ-ONLY 조회")).toBeNull();
    expect(taskKeyOf("소문자 abc-01 은 아님")).toBeNull();
    expect(taskKeyOf("파일 CLIENT-PROGRESS-PLAN-01.md")).toBe("CLIENT-PROGRESS-PLAN-01");
  });
  it("CLI 칸 → 역할", () => {
    expect(["Claude(Backend) CC-BACK-01", "Claude(Front)", "Claude(Tester) / CC-TEST-01", "AGY / AG-UI-01", "Codex Master / CX-MASTER-01", "누구"].map(roleOf)).toEqual([
      "backend", "front", "tester", "design", "master", null,
    ]);
  });
});

describe("점유판 읽기", () => {
  it("진행 중·완료만, 요청 구역은 무시, 같은 번호는 진행 중·위 줄이 앞선다(CRLF 도 됨)", () => {
    const r = parseWorkboard(WB);
    expect(r.tasks.map((t) => [t.key, t.status, t.role])).toEqual([
      ["CLIENT-PROGRESS-01", "in_progress", "backend"],
      ["SEO-10-FOUNDATION-01", "in_progress", "front"],
      ["ADMIN-LAYOUT-02", "in_progress", "design"],
      ["QA-SEO-10-FOUNDATION-01", "done", "tester"],
      ["OLD-TASK-99", "done", "backend"],
    ]);
    expect(r.skipped.noKey).toBe(1);
    expect(r.tasks[0]!.title).toBe("CLIENT-PROGRESS-01 고객 신청 프로젝트");
    expect(r.tasks[3]!.title).toBe("QA-SEO-10-FOUNDATION-01 PASS");
  });
  it("완료는 위에서부터 doneLimit 줄만 본다", () => {
    const keys = parseWorkboard(WB, { doneLimit: 2 }).tasks.map((t) => t.key);
    expect(keys).toContain("QA-SEO-10-FOUNDATION-01");
    expect(keys).not.toContain("OLD-TASK-99");
  });
  it("제목은 백틱을 빼고 200자, 세션은 60자에서 자른다", () => {
    const long = `| ${"가".repeat(80)} | x | LONG-01 \`코드\` ${"나".repeat(300)} | t |`;
    const r = parseWorkboard(`## 진행 중\n${long}`);
    expect(r.tasks[0]!.title.length).toBe(200);
    expect(r.tasks[0]!.title).not.toContain("`");
    expect(r.tasks[0]!.session.length).toBe(60);
  });
});
