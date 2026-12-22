import { describe, expect, it } from "vitest";
import { validateStoryboardManifest } from "./storyboard-manifest";
import { buildStoryboardSlides } from "./storyboard-slides";

/** AGENCY-P3-STORYBOARD-SLIDES-01: 검사기를 실제로 거친 결과로만 시험 */
const C = { confirmedBy: "11111111-2222-4333-8444-555555555555", confirmedAt: "2026-12-18T10:00:00+09:00" };
const u = (s: string) => ({ origin: "user" as const, text: s, original: s });
const id = (n: number) => `aaaaaaaa-bbbb-4ccc-8ddd-${String(n).padStart(12, "0")}`;
const img = (n: number, versionNo = 1) => ({ assetId: id(n), versionNo, confirmation: C });

/** 씬 번호는 기획서 번호 그대로(불연속 허용) */
const concept = (cid: string, sceneNos: number[], o: Record<string, unknown> = {}) => ({
  id: cid,
  plannedSceneNos: sceneNos,
  images: sceneNos.map((n) => ({ ...img(n, n + 1), sceneNo: n })),
  captions: sceneNos.map((n) => ({ sceneNo: n, title: u(`${cid} 씬 ${n}`), caption: u(`${cid} 캡션 ${n}  `) })),
  title_en: u(`Concept ${cid}`),
  project_brief: { key_points: [{ title: u("포인트"), body: u("본문") }] },
  key_concepts: [{ name: u("이름"), body: u("본문") }],
  ...o,
});
const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

const build = (concepts: unknown[], o: Record<string, unknown> = {}) => {
  const r = validateStoryboardManifest({
    meta: { client: u("나다움"), project: u("봄"), date: u("2026-12-18") },
    brand: { primary: "#000000", accent: "#FFFFFF" },
    brief: { background: [u("배경")], objectives: [u("목표")], target: [u("대상")], key_points: [u("지킬 것")] },
    concepts,
    ...o,
  });
  expect(r.errors).toEqual([]);
  return { r, s: buildStoryboardSlides(r) };
};
const kinds = (s: ReturnType<typeof buildStoryboardSlides>) => s.slides.map((x) => ("conceptId" in x ? `${x.conceptId}:${x.kind}${x.kind === "scene" ? x.sceneNo : ""}` : x.kind));

describe("buildStoryboardSlides", () => {
  it("v4.1 순서(여러 컨셉), 원문·씬 번호·자산 판 그대로, 그림 없는 스토리라인 단계 자리 유지", () => {
    const { s } = build([
      concept("A", [1, 3, 7], { moodboard: { caption: u("무드"), images: [img(90), img(91)] }, storyline: [{ label: u("도입"), text: u("하나"), image: img(92) }, { text: u("둘") }, { text: u("셋"), image: img(93) }] }),
      concept("B", [2], { summary: { images: [img(95)] } }),
    ], { closing: { headline: u("감사합니다") } });
    expect(kinds(s)).toEqual([
      "cover", "brief",
      "A:section", "A:projectBrief", "A:moodboard", "A:keyConcept", "A:storyline", "A:scene1", "A:scene3", "A:scene7", "A:summary",
      "B:section", "B:projectBrief", "B:keyConcept", "B:scene2", "B:summary",
      "closing",
    ]);
    const scene3 = s.slides.find((x) => x.kind === "scene" && x.sceneNo === 3)!;
    expect(scene3).toMatchObject({ caption: "A 캡션 3  ", title: "A 씬 3", image: { assetId: id(3), versionNo: 4 }, conceptTitleEn: "Concept A" });
    const story = s.slides.find((x) => x.kind === "storyline")!;
    expect(story.kind === "storyline" && story.steps.map((x) => [x.label, x.text, x.image?.assetId ?? null])).toEqual([["도입", "하나", id(92)], [null, "둘", null], [null, "셋", id(93)]]);
    expect(s.slides.at(-1)).toEqual({ kind: "closing", headline: "감사합니다", body: null });
    // 요약: A 는 씬 그림 재사용(번호순), B 는 따로 준 그림
    const sums = s.slides.filter((x) => x.kind === "summary");
    expect(sums.map((x) => x.kind === "summary" && [x.fromScenes, x.images.map((i) => i.assetId)])).toEqual([[true, [id(1), id(3), id(7)]], [false, [id(95)]]]);
    expect([s.expectedSlideCount, s.extraSummarySlides, s.slideCount]).toEqual([17, 0, 17]);
  });

  it("씬 12개면 요약 1장, 13개면 12+1 두 장(누락 없음), 따로 준 요약 12장은 1장", () => {
    const twelve = build([concept("A", range(12))]).s;
    expect(twelve.slides.filter((x) => x.kind === "summary").map((x) => x.kind === "summary" && x.images.length)).toEqual([12]);
    expect(twelve.extraSummarySlides).toBe(0);

    const thirteen = build([concept("A", range(13))]).s;
    const sums = thirteen.slides.filter((x) => x.kind === "summary");
    expect(sums.map((x) => x.kind === "summary" && [x.part, x.parts, x.images.length])).toEqual([[1, 2, 12], [2, 2, 1]]);
    expect(sums.flatMap((x) => (x.kind === "summary" ? x.images.map((i) => i.assetId) : []))).toEqual(range(13).map(id));
    expect([thirteen.expectedSlideCount, thirteen.extraSummarySlides, thirteen.slideCount]).toEqual([3 + 4 + 13, 1, 3 + 4 + 13 + 1]);
    expect(kinds(thirteen).slice(-3)).toEqual(["A:summary", "A:summary", "closing"]);

    const given = build([concept("A", range(13), { summary: { images: range(12).map((n) => img(200 + n)) } })]).s;
    expect(given.slides.filter((x) => x.kind === "summary")).toHaveLength(1);
    expect(given.extraSummarySlides).toBe(0);
  });

  it("51장(검사기가 이미 40장 경고) — 장 수 보존, 경고 중복 없음", () => {
    const { r, s } = build(["A", "B", "C"].map((c) => concept(c, range(10), { moodboard: { images: [img(90)] }, storyline: [{ text: u("이야기") }] })));
    expect(r.warnings.filter((w) => w.code === "SLIDE_LIMIT_EXCEEDED")).toHaveLength(1);
    expect([s.expectedSlideCount, s.extraSummarySlides, s.slideCount]).toEqual([51, 0, 51]);
    expect(s.warnings).toEqual([]);
    expect(s.slides.filter((x) => x.kind === "scene")).toHaveLength(30);
  });

  it("예상 40장이 추가 요약 장으로 넘으면 이 단계에서 경고 1번", () => {
    // 3 + A(4+무드보드+스토리라인+13) + B(4+14) = 40, 추가 요약 A 1 + B 1 → 42
    const { r, s } = build([concept("A", range(13), { moodboard: { images: [img(90)] }, storyline: [{ text: u("이야기") }] }), concept("B", range(14).map((n) => n + 100))]);
    expect(r.warnings.filter((w) => w.code === "SLIDE_LIMIT_EXCEEDED")).toEqual([]);
    expect([s.expectedSlideCount, s.extraSummarySlides, s.slideCount]).toEqual([40, 2, 42]);
    expect(s.warnings.map((w) => w.code)).toEqual(["SLIDE_LIMIT_EXCEEDED"]);
  });

  it("로고는 슬라이드 밖 별도 참조(어두운 판 없으면 밝은 판), 검사 실패 결과는 거절", () => {
    const both = build([concept("A", [1])], { brand: { primary: "#000000", accent: "#FFFFFF", logo: img(80), logo_on_dark: img(81, 3) } }).s;
    expect(both.logo).toEqual({ light: { assetId: id(80), versionNo: 1 }, dark: { assetId: id(81), versionNo: 3 } });
    const light = build([concept("A", [1])], { brand: { primary: "#000000", accent: "#FFFFFF", logo: img(80) } }).s;
    expect(light.logo.dark).toEqual(light.logo.light);
    expect(build([concept("A", [1])]).s.logo).toEqual({ light: null, dark: null });
    expect(JSON.stringify(both.slides)).not.toContain(id(80));

    const bad = validateStoryboardManifest({});
    expect(() => buildStoryboardSlides(bad)).toThrow(/검사를 통과한/);
  });
});
