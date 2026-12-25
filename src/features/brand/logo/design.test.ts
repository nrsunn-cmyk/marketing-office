import { describe, expect, it } from "vitest";
import { loadSync } from "opentype.js";
import { profileSchema } from "../profile";
import { contrast, draw, propose, vary, type Brief } from "./design";

const font = loadSync("node_modules/pretendard/dist/public/static/Pretendard-Bold.otf");
const brief: Brief = { name: "나다움 & A", industry: "교육", mood: "", color: "#125948", slogan: "매일 나답게", layout: "가로" };
const reference = { direction: "세로형", insights: ["자연"], preset: "", structure: "", url: "" };

describe("브랜드 로고", () => {
  it.each(["가로","심볼","워드마크"] as const)("%s 시안 네 개를 각각 다른 자체 포함 벡터로 만든다", layout => {
    const drafts = propose({ ...brief, layout }, reference);
    const logos = drafts.map(d => draw(d, font));
    expect(new Set(logos.map(l => l.svg)).size).toEqual(4);
    for (const logo of logos) {
      expect(profileSchema.safeParse(logo).success).toBe(true);
      expect(logo.svg).not.toMatch(/<text|나다움|NaN|Infinity|href=|<image/);
      expect(logo.iconSvg).toContain('viewBox="0 0 128 128"');
      expect(logo.colors[0]).toBe("#125948");
      expect(logo.svg).not.toContain(logo.colors[3]);
    }
  });
  it("방향성과 강점을 반영하고 변형 시 원본과 메인 색을 보존한다", () => {
    const first = propose(brief, reference)[0];
    expect(first.layout).toBe("세로");
    expect(first.motif).toBe(0);
    const next = vary(first);
    expect(first.turn).toBe(0);
    expect(next.colors[0]).toBe(first.colors[0]);
    expect(draw(first, font).svg).not.toBe(draw(next, font).svg);
  });
  it("변형 여덟 개는 서로 다르고 심볼과 글자를 회전하지 않는다", () => {
    const drafts = [propose(brief, reference)[0]];
    while (drafts.length < 8) drafts.push(vary(drafts[drafts.length - 1]));
    const logos = drafts.map(d => draw(d, font).svg);
    expect(new Set(logos).size).toBe(8);
    for (const svg of logos) expect(svg).not.toMatch(/rotate|skew|gradient|NaN/i);
  });
  it("색상을 검증하고 낮은 대비와 높은 대비를 구분한다", () => {
    expect(contrast("#ffffff","#000000")).toBe(21);
    expect(contrast("#123456","#123456")).toBe(1);
    const draft = propose(brief, reference)[0];
    draft.colors[0] = 'red" onclick="';
    expect(() => draw(draft, font)).toThrow("색상");
  });
});
