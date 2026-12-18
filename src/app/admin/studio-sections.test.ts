import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** ADMIN-LEFTNAV D1: 섹션별 색(.sec-*)이 기본·명시 다크·자동 다크 모두 `.menu section` 기본값보다 우선해야 한다 */
const css = readFileSync(new URL("./studio.module.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** 규칙 선택자 → [id, 클래스·속성·가상클래스, 요소] 우선순위(:global() 은 벗기고, :not() 은 안쪽만 센다) */
function specificity(sel: string): [number, number, number] {
  const s = sel.replace(/:global\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g, "$1").replace(/:not\(/g, "(");
  const ids = s.match(/#[\w-]+/g)?.length ?? 0;
  const cls = s.match(/\.[\w-]+|\[[^\]]+\]|:[\w-]+/g)?.length ?? 0;
  const els = s.replace(/\[[^\]]+\]/g, "").match(/(^|[\s>(+~])[a-z][\w-]*/g)?.length ?? 0;
  return [ids, cls, els];
}
const cmp = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const selectors = (needle: RegExp) => [...css.matchAll(/([^{}]+)\{[^{}]*--tint:/g)].map((m) => m[1].trim()).filter((s) => needle.test(s));

describe("좌측 메뉴 섹션 색 우선순위", () => {
  it("우선순위 계산이 맞다", () => {
    expect(specificity(".menu section")).toEqual([0, 1, 1]);
    expect(specificity(':global(:root:not([data-theme="light"])) .menu .sec-make')).toEqual([0, 4, 0]);
  });
  for (const [name, ctx] of [["기본", /^\.menu/], ["명시 다크", /^:global\(\[data-theme="dark"\]\) \.menu/], ["자동 다크", /^:global\(:root:not/]] as const) {
    it(`${name}: 다섯 섹션 색이 기본 섹션 규칙을 이긴다`, () => {
      const base = selectors(ctx).filter((s) => s.endsWith(".menu section"));
      const secs = selectors(ctx).filter((s) => /\.sec-(make|auto|work|keep|set)$/.test(s));
      expect(base, name).toHaveLength(1);
      expect(secs.map((s) => s.match(/sec-\w+$/)![0]).sort(), name).toEqual(["sec-auto", "sec-keep", "sec-make", "sec-set", "sec-work"]);
      for (const s of secs) expect(cmp(specificity(s), specificity(base[0])), s).toBeGreaterThan(0);
    });
  }
});
