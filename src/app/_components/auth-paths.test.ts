import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { AUTH_PATHS, isAuthPath, isDarkEdgePath } from "./auth-paths";

const APP = resolve(__dirname, "..");

function pages(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return pages(p);
    return n === "page.tsx" ? [p] : [];
  });
}

describe("AUTH-ALWAYS-DARK-EDGE-FIX-03 인증 경로 목록", () => {
  it("AuthShell 을 쓰는 페이지 경로와 AUTH_PATHS 가 같다(새 인증 화면을 만들면 목록도 고친다)", () => {
    const used = pages(APP)
      .filter((p) => readFileSync(p, "utf8").includes("AuthShell"))
      .map((p) => "/" + p.slice(APP.length + 1).replace(/\\/g, "/").replace(/\/?page\.tsx$/, ""))
      .sort();
    expect(used).toEqual([...AUTH_PATHS].sort());
  });

  it("정확히 같은 경로만 인증 경로다", () => {
    expect(isAuthPath("/login")).toBe(true);
    expect(isAuthPath("/reset-password")).toBe(true);
    for (const p of ["/", "/workspace", "/login/x", "/admin", "/loginx"]) expect(isAuthPath(p)).toBe(false);
  });

  it("HOME-EDGE-DARK-01: 화면 밖 다크는 인증 경로와 공개 홈(/)만", () => {
    for (const p of [...AUTH_PATHS, "/"]) expect(isDarkEdgePath(p)).toBe(true);
    for (const p of ["/workspace", "/admin", "/progress/x", "/login/x", ""]) expect(isDarkEdgePath(p)).toBe(false);
  });
});
