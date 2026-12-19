import "server-only";
import type { PptxImage } from "@/server/export/pptx";
import { decodeDeckImage, type DeckImageDecodeRejectCode } from "./deck-image-decode";
import type { StoryboardImageRef } from "./storyboard-manifest";
import type { StoryboardSlide, StoryboardSlides } from "./storyboard-slides";

/**
 * AGENCY-P3-STORYBOARD-IMAGES-01: 슬라이드 목록의 그림(씬·무드보드·스토리라인·요약)과 로고를 한 장씩 읽어 디코딩한다.
 * - 같은 자산 판(assetId+versionNo)은 한 번만 로드·디코딩하고 누적 바이트도 한 번만 센다. 같은 자산의 다른 판은 따로 다룬다.
 * - 로드 순서는 슬라이드 순서대로 처음 나온 자리, 그다음 밝은·어두운 로고. 로더는 동시에 하나만 부른다.
 * - 결과는 슬라이드마다 그림 배열(그림 없는 스토리라인 단계는 null 자리 유지).
 * - 로고로만 쓰인 그림은 저해상도 경고를 하지 않고, 본문에도 쓰인 그림은 본문 자리마다 경고한다.
 * - 한도 초과·손상·로더 실패면 그 자리에서 멈추고 뒤 로더는 부르지 않는다. 부분 결과와 로더 내부 오류 문구는 내보내지 않는다.
 */

/** 로사장 v4.1 원본과 같게: 긴 변 2400px 이하(EXIF 회전 뒤, 확대 없음), JPEG 품질 90. 한도 합산은 줄인 뒤 바이트 */
export const STORYBOARD_IMAGE_MAX_EDGE = 2400;
export const STORYBOARD_JPEG_QUALITY = 90;

export type StoryboardImageLoader = (ref: StoryboardImageRef) => Promise<{ fileName: string; bytes: Uint8Array }>;

export type StoryboardImagesRejectCode = DeckImageDecodeRejectCode | "LOAD_FAILED" | "TOTAL_TOO_LARGE";

/** 처음 쓰인 자리: 슬라이드 번호(1부터) 또는 로고 */
export type StoryboardImagePlace = { slide: number } | { logo: "light" | "dark" };

export type StoryboardImagesResult =
  | {
      ok: true;
      /** slides 와 같은 길이. 그림 없는 장은 빈 배열 */
      slideImages: Array<Array<PptxImage | null>>;
      logo: { light: PptxImage | null; dark: PptxImage | null };
      /** 서로 다른 자산 판의 결과 바이트 합 */
      totalBytes: number;
      warnings: Array<{ slide: number; code: "LOW_RESOLUTION"; message: string }>;
    }
  | { ok: false; place: StoryboardImagePlace; code: StoryboardImagesRejectCode; message: string };

/** 슬라이드 안 그림 자리(순서 유지, 빈 단계는 null) */
function refsOf(s: StoryboardSlide): Array<StoryboardImageRef | null> {
  switch (s.kind) {
    case "scene":
      return [s.image];
    case "moodboard":
    case "summary":
      return s.images;
    case "storyline":
      return s.steps.map((x) => x.image);
    default:
      return [];
  }
}

const keyOf = (r: StoryboardImageRef) => `${r.assetId}@${r.versionNo}`;
const placeText = (p: StoryboardImagePlace) => ("slide" in p ? `${p.slide}번째 슬라이드 그림` : p.logo === "light" ? "로고" : "어두운 배경용 로고");

export async function collectStoryboardImages(deck: StoryboardSlides, load: StoryboardImageLoader, opts: { maxTotalBytes: number; backgrounds?: readonly ("light" | "dark")[] }): Promise<StoryboardImagesResult> {
  if (!Number.isSafeInteger(opts.maxTotalBytes) || opts.maxTotalBytes < 1) throw new Error("maxTotalBytes 는 양의 안전 정수여야 합니다");

  // 처음 나온 순서대로 서로 다른 자산 판을 모은다. 본문에 한 번이라도 쓰이면 저해상도 경고를 한다
  const order: Array<{ ref: StoryboardImageRef; place: StoryboardImagePlace; inBody: boolean }> = [];
  const byKey = new Map<string, (typeof order)[number]>();
  const note = (ref: StoryboardImageRef, place: StoryboardImagePlace, inBody: boolean) => {
    const hit = byKey.get(keyOf(ref));
    if (hit) hit.inBody ||= inBody;
    else {
      const e = { ref, place, inBody };
      byKey.set(keyOf(ref), e);
      order.push(e);
    }
  };
  const slideRefs = deck.slides.map(refsOf);
  slideRefs.forEach((refs, i) => refs.forEach((r) => r && note(r, { slide: i + 1 }, true)));
  // 배경이 정해지기 전에는 두 로고를 모두 준비한다. 씬에는 로고를 넣지 않는다.
  const { backgrounds } = opts;
  const logos = { ...deck.logo };
  if (backgrounds !== undefined) {
    if (backgrounds.length !== deck.slides.length) throw new Error("배경 목록의 장 수가 슬라이드 수와 다릅니다");
    const used = new Set<"light" | "dark">();
    for (const [i, slide] of deck.slides.entries()) {
      const bg = backgrounds[i];
      if (bg !== "light" && bg !== "dark") throw new Error(`${i + 1}번째 장의 배경 값이 올바르지 않습니다`);
      if (slide.kind !== "scene") used.add(bg);
    }
    if (!used.has("light")) logos.light = null;
    if (!used.has("dark")) logos.dark = null;
  }
  if (logos.light) note(logos.light, { logo: "light" }, false);
  if (logos.dark) note(logos.dark, { logo: "dark" }, false);

  const decoded = new Map<string, { image: PptxImage; lowRes: { code: "LOW_RESOLUTION"; message: string } | null }>();
  let totalBytes = 0;
  for (const { ref, place, inBody } of order) {
    let file: { fileName: string; bytes: Uint8Array };
    try {
      file = await load(ref);
      if (!file || typeof file.fileName !== "string" || !(file.bytes instanceof Uint8Array)) throw new Error("not a file");
    } catch {
      const object = "slide" in place ? "을" : "를";
      return { ok: false, place, code: "LOAD_FAILED", message: `${placeText(place)}${object} 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.` };
    }
    const d = await decodeDeckImage(file.fileName, file.bytes, { allowSmall: !inBody, maxEdge: STORYBOARD_IMAGE_MAX_EDGE, jpegQuality: STORYBOARD_JPEG_QUALITY });
    if (!d.ok) return { ok: false, place, code: d.code, message: `${placeText(place)}: ${d.message}` };
    totalBytes += d.bytes.length;
    if (totalBytes > opts.maxTotalBytes) {
      return { ok: false, place, code: "TOTAL_TOO_LARGE", message: `${placeText(place)}에서 그림 전체 크기 한도를 넘었습니다. 그림 수나 크기를 줄여 주세요.` };
    }
    decoded.set(keyOf(ref), { image: { mime: d.mime, bytes: d.bytes, width: d.width, height: d.height }, lowRes: d.warnings[0] ?? null });
  }

  const warnings: Array<{ slide: number; code: "LOW_RESOLUTION"; message: string }> = [];
  const slideImages = slideRefs.map((refs, i) =>
    refs.map((r) => {
      if (!r) return null;
      const hit = decoded.get(keyOf(r))!;
      if (hit.lowRes) warnings.push({ slide: i + 1, code: hit.lowRes.code, message: hit.lowRes.message });
      return hit.image;
    }),
  );
  const logoOf = (r: StoryboardImageRef | null) => (r ? decoded.get(keyOf(r))!.image : null);
  return { ok: true, slideImages, logo: { light: logoOf(logos.light), dark: logoOf(logos.dark) }, totalBytes, warnings };
}
