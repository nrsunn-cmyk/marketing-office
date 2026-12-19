import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./studio.module.css", import.meta.url), "utf8");

describe("좌측 메뉴 섹션 색", () => {
  it("일곱 카테고리가 밝은 화면과 어두운 화면에서 각각 다른 색을 가진다", () => {
    const tones = [...css.matchAll(/\.menu \.sec-(\w+)\s*\{\s*--section-accent:\s*light-dark\((#[\da-f]{6}),\s*(#[\da-f]{6})\)/gi)];
    expect(tones.map(([, section]) => section).sort()).toEqual(["analysis", "keep", "make", "publish", "set", "start", "work"]);
    expect(new Set(tones.map(([, , light]) => light))).toHaveLength(7);
    expect(new Set(tones.map(([, , , dark]) => dark))).toHaveLength(7);
    expect(css.match(/--section-accent\s*:/g)).toHaveLength(7);
  });
});
