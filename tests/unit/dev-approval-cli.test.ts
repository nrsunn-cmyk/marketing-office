import { expect, it } from "vitest";
import { changedFiles } from "../../scripts/dev-approval-cli.mjs";

it("Git 커밋에서 작업에 연결할 상대 경로와 변경 종류를 읽는다", () => {
  expect(changedFiles(["A", "docs/새 기획서.md", "M", "src/work.ts", "D", "old.txt", "A", ".env.local", ""].join("\0"))).toEqual([
    { status: "A", path: "docs/새 기획서.md" },
    { status: "M", path: "src/work.ts" },
    { status: "D", path: "old.txt" },
  ]);
  expect(() => changedFiles(["M", "src/../other.md", ""].join("\0"))).toThrow(/경로/);
  expect(() => changedFiles(["M", "C:/outside.md", ""].join("\0"))).toThrow(/경로/);
  expect(() => changedFiles("M\0")).toThrow(/형식/);
});
