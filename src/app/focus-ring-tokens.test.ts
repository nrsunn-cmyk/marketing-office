import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** FOCUS-RING-LIGHT-01(AGY msg_0d8f7f918bb3): 밝은 화면 초점선 #b45309, 다크(토글·OS)는 #f59e0b, 두께·간격·관리자 색은 그대로 */
const tokens = readFileSync(join(process.cwd(), "src/styles/tokens.css"), "utf8");
const admin = readFileSync(join(process.cwd(), "src/app/admin/admin.module.css"), "utf8");

/** 선택자로 시작하는 블록 본문(첫 번째 닫는 괄호까지) */
function block(css: string, start: string): string {
  const i = css.indexOf(start);
  expect(i, start).toBeGreaterThanOrEqual(0);
  return css.slice(i, css.indexOf("}", i));
}
const ring = (b: string) => /--focus-ring-color:\s*(#[0-9a-f]{6})/i.exec(b)?.[1]?.toLowerCase();

describe("키보드 초점선 색 토큰", () => {
  it("밝은 화면(:root, data-theme=light)은 #b45309, 두께 3px·간격 2px", () => {
    const light = block(tokens, ":root,\n[data-theme=\"light\"] {");
    expect(ring(light)).toBe("#b45309");
    expect(light).toMatch(/--focus-ring-width:\s*3px/);
    expect(light).toMatch(/--focus-ring-offset:\s*2px/);
  });

  it("다크 토글과 OS 다크(data-theme 없음)는 #f59e0b 를 따로 적는다(밝은 값을 물려받지 않게)", () => {
    expect(ring(block(tokens, '[data-theme="dark"] {'))).toBe("#f59e0b");
    const media = tokens.slice(tokens.indexOf("@media (prefers-color-scheme: dark)"));
    expect(ring(block(media, ':root:not([data-theme="light"]) {'))).toBe("#f59e0b");
  });

  it("관리자 화면 초점색은 범위 밖(#f5d0fe 유지)", () => {
    expect(ring(admin)).toBe("#f5d0fe");
  });
});
