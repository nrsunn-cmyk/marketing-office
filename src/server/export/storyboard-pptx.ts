import { pptxPackage, rect, slideDoc, textBox, type Box, type PackageSlide, type Para } from "./pptx";
import type { PlacedImage, StoryboardMedia } from "./storyboard-media";
import { storyboardPicture, type EmuBox, type PictureFit } from "./storyboard-picture";
import type { ZipEntry } from "./zip";

/**
 * AGENCY-P3-STORYBOARD-PPTX-01: 광고 영상 제안서 전용 .pptx 조립. 순수 함수.
 * - 문서 뼈대는 일반 덱과 같은 pptxPackage(바이트 같게 떼어 낸 것)를 쓴다. 장 수 40 상한 없음(51장 등 지원).
 * - 장마다 도형은 아래 세 함수(그림·글·색 상자)로만 만든다. 사용자 XML 을 받는 길이 없다:
 *   이 모듈이 만든 도형 객체만 받아들이고(WeakSet), 글은 xmlText 로만, 색·크기·id 는 값 검사 뒤 숫자·16진수로만 들어간다.
 * - 그림 관계·파일은 buildStoryboardMedia 결과를 그대로 쓴다. 장의 그림 도형 rId 집합과 그 장 관계 집합이 같아야 한다
 *   (관계만 있고 안 그린 그림, 관계 없는 그림 도형 모두 거절). 그림 파일은 처음 쓰는 장 바로 뒤에 넣는다.
 * - 1번 장은 표지 레이아웃(1), 나머지는 본문 레이아웃(2). 테마는 고정 중립 색(실제 색은 도형이 그린다).
 */

export interface StoryboardShape {
  readonly id: number;
  readonly xml: string;
  readonly picture: { rId: string; target: string } | null;
}

/** shortcut: 장 수 안전 상한 200(컨셉 3 × 씬 30 수준을 넉넉히 넘김), 실제 상한이 정해지면 그 값으로 */
export const STORYBOARD_PPTX_MAX_SLIDES = 200;
const MAX_ID = 2 ** 32 - 1;
const MAX_COORD = 27273042316900;
const HEX = /^[0-9A-F]{6}$/;
const made = new WeakSet<StoryboardShape>();
const THEME_SCHEME = ["000000", "FFFFFF", "1F2937", "F3F4F6", "2563EB", "DB2777", "059669", "D97706", "7C3AED", "0891B2", "2563EB", "7C3AED"] as const;

function shape(id: number, xml: string, picture: StoryboardShape["picture"]): StoryboardShape {
  const s = Object.freeze({ id, xml, picture });
  made.add(s);
  return s;
}
function checkId(id: number) {
  if (!Number.isInteger(id) || id < 2 || id > MAX_ID) throw new Error("도형 id 가 올바르지 않습니다");
}
function checkBox(b: Box) {
  for (const k of ["x", "y", "w", "h"] as const) {
    const v = b?.[k];
    if (!Number.isSafeInteger(v) || v < (k === "w" || k === "h" ? 1 : 0) || v > MAX_COORD) throw new Error(`상자 ${k} 값이 올바르지 않습니다`);
  }
}
function checkHex(hex: string) {
  if (typeof hex !== "string" || !HEX.test(hex)) throw new Error("색 값은 대문자 16진수 6자리여야 합니다");
}

/** 그림 도형(contain·cover). 관계는 buildStoryboardMedia 가 붙인 rId 그대로 */
export function pictureShape(a: { placed: PlacedImage; id: number; box: EmuBox; fit: PictureFit }): StoryboardShape {
  const { xml } = storyboardPicture(a);
  return shape(a.id, xml, { rId: a.placed.rId, target: a.placed.target });
}

/** 글 상자. 글은 xmlText 로만 들어간다 */
/** 글꼴 이름: 1~64자, 제어 문자·꺾쇠·따옴표·& 없음(속성값은 xmlText 로도 한 번 더 감싼다) */
const FONT_NAME = /^[^\u0000-\u001F\u007F<>"'&]{1,64}$/;

/** 글 상자. 글은 xmlText 로만 들어간다. autofit=false 면 자동 크기 끔(원본 제안서 서식) */
export function textShape(a: { id: number; box: Box; paras: readonly Para[]; anchor?: "t" | "ctr" | "b"; autofit?: boolean }): StoryboardShape {
  checkId(a.id);
  checkBox(a.box);
  if (a.anchor !== undefined && !["t", "ctr", "b"].includes(a.anchor)) throw new Error("글 정렬 값이 올바르지 않습니다");
  for (const p of a.paras) {
    if (typeof p.text !== "string") throw new Error("글이 올바르지 않습니다");
    if (!Number.isInteger(p.sz) || p.sz < 100 || p.sz > 400000) throw new Error("글자 크기가 올바르지 않습니다");
    checkHex(p.color);
    if (p.spacing !== undefined && (!Number.isInteger(p.spacing) || p.spacing < 0 || p.spacing > 13200000)) throw new Error("줄 간격이 올바르지 않습니다");
    if (p.align !== undefined && p.align !== "l" && p.align !== "r") throw new Error("글 맞춤 값이 올바르지 않습니다");
    if (p.spc !== undefined && (!Number.isInteger(p.spc) || p.spc < -400000 || p.spc > 400000)) throw new Error("자간 값이 올바르지 않습니다");
    if (p.font !== undefined) {
      for (const n of [p.font?.latin, p.font?.ea]) {
        if (typeof n !== "string" || !FONT_NAME.test(n) || !n.trim()) throw new Error("글꼴 이름이 올바르지 않습니다");
      }
    }
  }
  if (a.autofit !== undefined && typeof a.autofit !== "boolean") throw new Error("자동 크기 값이 올바르지 않습니다");
  return shape(a.id, textBox(a.id, `Text ${a.id}`, a.box, a.paras, a.anchor, a.autofit ?? true), null);
}

/**
 * 색 상자(글 없음). rounded·line 은 원본 add_rect 의 둥근 모서리(adj 0.06)·0.75pt 테두리.
 * 둘 다 없으면 공용 rect 와 같은 XML.
 */
export function rectShape(a: { id: number; box: Box; color: string; rounded?: boolean; line?: string }): StoryboardShape {
  checkId(a.id);
  checkBox(a.box);
  checkHex(a.color);
  if (a.line !== undefined) checkHex(a.line);
  if (a.rounded !== undefined && typeof a.rounded !== "boolean") throw new Error("둥근 모서리 값이 올바르지 않습니다");
  if (!a.rounded && a.line === undefined) return shape(a.id, rect(a.id, `Rect ${a.id}`, a.box, a.color), null);
  const geom = a.rounded ? '<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 6000"/></a:avLst></a:prstGeom>' : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
  const ln = a.line === undefined ? "<a:ln><a:noFill/></a:ln>" : `<a:ln w="9525"><a:solidFill><a:srgbClr val="${a.line}"/></a:solidFill></a:ln>`;
  const b = a.box;
  return shape(
    a.id,
    `<p:sp><p:nvSpPr><p:cNvPr id="${a.id}" name="Rect ${a.id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${b.x}" y="${b.y}"/><a:ext cx="${b.w}" cy="${b.h}"/></a:xfrm>${geom}<a:solidFill><a:srgbClr val="${a.color}"/></a:solidFill>${ln}</p:spPr></p:sp>`,
    null,
  );
}

export interface StoryboardPptxInput {
  /** docProps 제목(xmlText) */
  title: string;
  exportedAt: Date;
  media: StoryboardMedia;
  slides: ReadonlyArray<{ background: string; shapes: readonly StoryboardShape[]; notes?: string | null }>;
}

export function buildStoryboardPptx(input: StoryboardPptxInput): Uint8Array {
  const { media, slides } = input;
  const n = slides.length;
  if (n < 1 || n > STORYBOARD_PPTX_MAX_SLIDES) throw new Error("슬라이드 수가 범위를 벗어났습니다");
  if (media.slides.length !== n) throw new Error("그림 연결의 장 수가 슬라이드 수와 다릅니다");
  if (!(input.exportedAt instanceof Date) || Number.isNaN(input.exportedAt.getTime())) throw new Error("내보낸 시각이 올바르지 않습니다");

  const mediaByName = new Map<string, ZipEntry>(media.media.map((m) => [m.name, m]));
  const placedMedia = new Set<string>();
  const out = slides.map((s, i): PackageSlide => {
    const at = `${i + 1}번째 장`;
    checkHex(s.background);
    const ids = new Set<number>();
    const pics = new Map<string, string>();
    for (const sh of s.shapes) {
      if (!made.has(sh)) throw new Error(`${at}: 이 모듈의 도형 함수로 만든 도형만 넣을 수 있습니다`);
      if (ids.has(sh.id)) throw new Error(`${at}: 도형 id ${sh.id} 가 겹칩니다`);
      ids.add(sh.id);
      if (!sh.picture) continue;
      // 같은 그림을 한 장에 두 번 놓는 것(같은 rId·같은 대상)은 허용, 같은 rId 가 다른 대상을 가리키면 거절
      const seen = pics.get(sh.picture.rId);
      if (seen !== undefined && seen !== sh.picture.target) throw new Error(`${at}: 같은 그림 관계 번호가 서로 다른 그림을 가리킵니다`);
      pics.set(sh.picture.rId, sh.picture.target);
    }
    const rels = media.slides[i].rels;
    if (new Set(rels.map(([rId]) => rId)).size !== rels.length) throw new Error(`${at}: 그림 관계 번호가 겹칩니다`);
    if (pics.size !== rels.length || rels.some(([rId, , target]) => pics.get(rId) !== target)) {
      throw new Error(`${at}: 그림 도형과 그림 관계가 맞지 않습니다`);
    }
    const files: ZipEntry[] = [];
    for (const [, , target] of rels) {
      const name = `ppt/${target.slice(3)}`;
      const entry = mediaByName.get(name);
      if (!entry) throw new Error(`${at}: 관계 대상 그림 파일이 없습니다`);
      if (!placedMedia.has(name)) {
        placedMedia.add(name);
        files.push(entry);
      }
    }
    const notes = typeof s.notes === "string" && s.notes.trim() ? s.notes : null;
    return { xml: slideDoc(s.background, s.shapes.map((x) => x.xml).join("")), layout: i === 0 ? 1 : 2, notes, rels, media: files };
  });
  if (placedMedia.size !== media.media.length) throw new Error("어느 장에서도 쓰지 않는 그림 파일이 있습니다");

  return pptxPackage({
    title: input.title,
    exportedAt: input.exportedAt,
    themeName: "제안서",
    scheme: THEME_SCHEME,
    masterBg: "FFFFFF",
    mediaTypes: media.contentTypes.map((c) => c.contentType),
    slides: out,
  });
}
