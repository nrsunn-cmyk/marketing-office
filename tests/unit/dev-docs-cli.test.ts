import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as cliModule from "../../scripts/dev-docs-cli.mjs";
import { CLI_COMMANDS, parseArgs, planPull, safeRepoPath, sha256Hex } from "../../scripts/dev-docs-cli.mjs";

const src = readFileSync("scripts/dev-docs-cli.mjs", "utf8");

describe("역할 CLI(DEV-DOCS-01)", () => {
  it("명령은 요청 조회·처리 결과 기록·지침 동기화·내려받기뿐", () => {
    expect(CLI_COMMANDS).toEqual(["whoami", "inbox", "decide", "sync", "pull", "sync-tasks"]);
    expect(src).not.toMatch(/dev_cli_task_event|dev_cli_create_request|admin_dev_/);
  });

  it("인자: 명령·위치 인자·--옵션", () => {
    expect(parseArgs(["decide", "REQ-000001", "--action", "done", "--note", "끝", "--dry"])).toEqual({
      cmd: "decide",
      pos: ["REQ-000001"],
      opt: { action: "done", note: "끝", dry: "true" },
    });
  });

  it("색인 경로는 저장소 안만", () => {
    expect(safeRepoPath("docs/dev-management/common.md")).toMatch(/docs[\\/]dev-management[\\/]common\.md$/);
    for (const p of ["../x.md", "/etc/passwd", "C:/x.md", "docs\\x.md", "", "docs/../../x"]) expect(safeRepoPath(p)).toBeNull();
  });

  it("인증은 기존 계정 로그인 세션(환경 변수), 별도 토큰·인자 비밀값 없음", () => {
    expect(src).toContain("signInWithPassword");
    expect(src).toContain("process.env.NEXT_PUBLIC_SUPABASE_URL");
    expect(src).toContain("process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    expect(src).toContain("process.env.DEV_DOCS_EMAIL");
    expect(src).not.toMatch(/DEV_DOCS_TOKEN|p_token|opt\.password|opt\.token|SECRET_KEY/);
  });

  it("끝날 때 이 실행의 세션만 로그아웃한다(다른 브라우저 로그인 유지, D4)", () => {
    expect(src).toContain('signOut({ scope: "local" })');
    expect(src).not.toMatch(/signOut\(\s*\)/);
  });

  it("--idem 재전송에는 --version 이 꼭 있어야 한다(O2)", () => {
    expect(src).toContain("--idem 으로 다시 보낼 때는 처음과 같은 --version 도 함께 주세요.");
  });

  it("색인: 모든 문서가 승인된 뿌리 아래, 층이 맞고, 파일이 있다", () => {
    const index = JSON.parse(readFileSync("docs/dev-management/index.json", "utf8")) as { docs: Array<{ path: string; layer: string }> };
    expect(index.docs.length).toBeGreaterThan(0);
    for (const d of index.docs) {
      expect(d.path.startsWith("docs/dev-management/")).toBe(true);
      expect(["common", "domain", "program", "role"]).toContain(d.layer);
      expect(() => readFileSync(d.path, "utf8")).not.toThrow();
    }
  });

  it("다른 스크립트가 쓸 수 있게 client·rpc·project 를 이름으로 내보낸다(Master 승인 전용 CLI)", () => {
    for (const k of ["client", "rpc", "project"]) expect(typeof (cliModule as Record<string, unknown>)[k]).toBe("function");
  });


  it("pull 판정: 로컬이 마지막으로 맞춘 판일 때만 덮어쓰고, 다르거나 없으면 보존(DEV-DOCS-GUIDE-EDIT-02)", () => {
    const doc = { sha256: sha256Hex("웹 판\n"), fileSha256: sha256Hex("파일 판\n") };
    expect(planPull(doc, "파일 판\n")).toBe("write");
    expect(planPull(doc, "웹 판\n")).toBe("already");
    expect(planPull(doc, "누가 따로 고침\n")).toBe("keep_local");
    expect(planPull(doc, null)).toBe("missing");
    expect(planPull({ sha256: doc.sha256, fileSha256: null }, "파일 판\n")).toBe("keep_local");
    expect(sha256Hex("a")).toBe("ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb");
  });

  it("pull 은 승인된 색인 경로만 쓰고, 쓴 뒤 sync 로 대기를 푼다", () => {
    expect(src).toContain('out.push({ path: doc.path, action: "not_in_index" })');
    expect(src).toMatch(/if \(action === "write"\) writeFileSync\(full, doc\.content, "utf8"\);\s+const r = await rpc\(sb, "dev_cli_sync_doc"/);
  });
});
