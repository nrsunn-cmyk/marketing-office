import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// DEV-DOCS-01 화면 정적 점검: Tester QA-DEV-DOCS-01 D3(성공 안내가 사라짐) 회귀 방지, 메뉴 이름, 원문 렌더 금지
const ROOT = "src/app/admin/dev-docs";
const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : f.endsWith(".tsx") ? [join(d, f)] : []));
const all = files(ROOT).map((f) => [f, readFileSync(f, "utf8")] as const);

describe("개발 문서 관리 화면", () => {
  it("폼을 판 번호 key 로 다시 그리지 않는다(성공 안내 유지, D3)", () => {
    for (const [f, s] of all) expect(s, f).not.toMatch(/<ActionForm\s+key=/);
  });
  it("원문·본문을 HTML 로 렌더하지 않는다", () => {
    for (const [f, s] of all) expect(s, f).not.toMatch(/dangerouslySetInnerHTML/);
  });
  it("관리자 탭 이름은 「개발 문서 관리」, 하위 일곱 메뉴 이름은 운영지침 그대로", () => {
    // ADMIN-TOP-TOOLS-SUBTAB-01: 메뉴 이름은 주 메뉴(app-nav)가 그린다(admin-parts 의 쓰이지 않던 상수는 지움)
    const nav = readFileSync("src/app/_components/app-nav.tsx", "utf8");
    expect(nav).toContain('href="/admin/dev-docs"');
    expect(nav).toContain("<span>개발 문서 관리</span>");
    const c = readFileSync("src/features/dev-docs/contract.ts", "utf8");
    for (const label of ["한눈에 보기", "개발 진행 중", "개발완료", "개발승인 대기중", "개발 예정", "관리자 실행요청", "지침 관리"]) expect(c).toContain(`label: "${label}"`);
  });
});
