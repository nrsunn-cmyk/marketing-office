import { DECK_LIMITS } from "./deck-manifest";
import { STORYBOARD_LIMITS, type StoryboardImageRef, type StoryboardIssue, type StoryboardManifest, type StoryboardManifestResult } from "./storyboard-manifest";

/**
 * AGENCY-P3-STORYBOARD-SLIDES-01: 검사를 통과한 확정 입력을 로사장 v4.1 순서의 슬라이드 목록과 그림 참조로 바꾼다. 순수 함수.
 * 순서: 표지 → 브리프 → [컨셉마다 섹션 → 프로젝트 브리프 → (무드보드) → 키 컨셉 → (스토리라인) → 씬×N(번호순) → 요약] → 마무리
 * - 글·씬 번호·자산 판은 검사 결과 그대로. 그림 없는 스토리라인 단계도 자리(null)를 지킨다.
 * - 요약 그림을 따로 주지 않으면 그 컨셉의 씬 그림 전부를 쓰고, 12장씩 나눠 요약 장을 더한다(원본은 13장째부터 버림 → 누락 방지).
 * - 장 수: 입력 예상(검사기 slideCount) + 추가 요약 장 = 최종. 40장 초과 경고는 검사기가 이미 냈으면 다시 내지 않는다.
 * - 로고는 슬라이드 밖 별도 참조(어두운 판이 없으면 밝은 판을 쓴다 — 원본 규칙).
 */

type ConceptHead = { conceptId: string; conceptTitleEn: string };

export type StoryboardSlide =
  | { kind: "cover"; client: string; project: string; date: string; subtitle: string | null }
  | { kind: "brief"; brief: StoryboardManifest["brief"] }
  | (ConceptHead & { kind: "section"; titleKr: string | null; tagline: string | null })
  | (ConceptHead & { kind: "projectBrief"; projectBrief: StoryboardManifest["concepts"][number]["projectBrief"] })
  | (ConceptHead & { kind: "moodboard"; caption: string | null; images: StoryboardImageRef[] })
  | (ConceptHead & { kind: "keyConcept"; keyConcepts: Array<{ name: string; body: string }> })
  | (ConceptHead & { kind: "storyline"; steps: Array<{ label: string | null; text: string; image: StoryboardImageRef | null }> })
  | (ConceptHead & { kind: "scene"; sceneNo: number; title: string | null; caption: string; image: StoryboardImageRef })
  | (ConceptHead & { kind: "summary"; images: StoryboardImageRef[]; fromScenes: boolean; part: number; parts: number })
  | { kind: "closing"; headline: string | null; body: string | null };

export interface StoryboardSlides {
  /** 검사기가 낸 예상 장 수 */
  expectedSlideCount: number;
  /** 씬 그림 요약을 12장씩 나눠 더한 장 수 */
  extraSummarySlides: number;
  /** 최종 장 수 = slides.length */
  slideCount: number;
  slides: StoryboardSlide[];
  logo: { light: StoryboardImageRef | null; dark: StoryboardImageRef | null };
  /** 이 단계에서 새로 생긴 경고만(검사기 경고와 겹치지 않음) */
  warnings: StoryboardIssue[];
}

const chunk = <T>(xs: readonly T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

export function buildStoryboardSlides(result: StoryboardManifestResult): StoryboardSlides {
  const m = result.manifest;
  // 검사를 통과하지 않은 입력으로는 만들지 않는다(호출 순서 오류)
  if (!result.ok || !m) throw new Error("검사를 통과한 제안서 입력만 슬라이드로 바꿀 수 있습니다");

  const slides: StoryboardSlide[] = [
    { kind: "cover", client: m.meta.client, project: m.meta.project, date: m.meta.date, subtitle: m.meta.subtitle },
    { kind: "brief", brief: m.brief },
  ];
  let extraSummarySlides = 0;
  for (const c of m.concepts) {
    const head: ConceptHead = { conceptId: c.id, conceptTitleEn: c.titleEn };
    slides.push({ ...head, kind: "section", titleKr: c.titleKr, tagline: c.tagline });
    slides.push({ ...head, kind: "projectBrief", projectBrief: c.projectBrief });
    if (c.moodboard) slides.push({ ...head, kind: "moodboard", caption: c.moodboard.caption, images: c.moodboard.images });
    slides.push({ ...head, kind: "keyConcept", keyConcepts: c.keyConcepts });
    if (c.storyline.length) slides.push({ ...head, kind: "storyline", steps: c.storyline });
    for (const s of c.scenes) slides.push({ ...head, kind: "scene", sceneNo: s.sceneNo, title: s.title, caption: s.caption, image: s.image });
    const fromScenes = c.summaryImages === null;
    const parts = chunk(c.summaryImages ?? c.scenes.map((s) => s.image), STORYBOARD_LIMITS.gridImagesMax);
    parts.forEach((images, i) => slides.push({ ...head, kind: "summary", images, fromScenes, part: i + 1, parts: parts.length }));
    extraSummarySlides += parts.length - 1;
  }
  slides.push({ kind: "closing", headline: m.closing?.headline ?? null, body: m.closing?.body ?? null });

  const expectedSlideCount = result.slideCount;
  // 검사기의 장 수 계산과 이 순서가 어긋나면 그림이 엉뚱한 장에 붙으므로 바로 멈춘다
  if (slides.length !== expectedSlideCount + extraSummarySlides) throw new Error("예상 장 수와 슬라이드 목록이 맞지 않습니다");

  const max = DECK_LIMITS.slidesRecommendedMax;
  const warnings: StoryboardIssue[] =
    slides.length > max && expectedSlideCount <= max
      ? [{ code: "SLIDE_LIMIT_EXCEEDED", where: "deck", message: `요약 장 ${extraSummarySlides}장을 더해 ${slides.length}장으로 ${max}장을 넘습니다. 장을 잘라 내지 않습니다.` }]
      : [];

  return {
    expectedSlideCount,
    extraSummarySlides,
    slideCount: slides.length,
    slides,
    logo: { light: m.brand.logo, dark: m.brand.logoOnDark ?? m.brand.logo },
    warnings,
  };
}
