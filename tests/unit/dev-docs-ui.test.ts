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
    // 업무실 머리는 「개발 문서 관리」, 관리자 콘솔은 설정 2줄째 「📚 개발 문서」(ADMIN-TOP-NAV-V2-01 인계서 이름)
    const nav = readFileSync("src/app/_components/app-nav.tsx", "utf8");
    expect(nav).toContain('href="/admin/dev-docs"');
    expect(nav).toContain("<span>개발 문서 관리</span>");
    expect(readFileSync("src/app/admin/admin-subnav.tsx", "utf8")).toContain('{ href: "/admin/dev-docs", label: "개발 문서", icon: "📚" }');
    const c = readFileSync("src/features/dev-docs/contract.ts", "utf8");
    for (const label of ["한눈에 보기", "개발 진행 중", "개발완료", "개발승인 대기중", "개발 예정", "관리자 실행요청", "지침 관리"]) expect(c).toContain(`label: "${label}"`);
  });
});
