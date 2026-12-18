import type { StoryboardManifest } from "@/features/agency-video/storyboard-manifest";
import type { StoryboardSlide, StoryboardSlides } from "@/features/agency-video/storyboard-slides";
import type { Box, Para } from "./pptx";
import type { PlacedImage, SlideBackground, StoryboardMedia } from "./storyboard-media";
import { pictureShape, rectShape, textShape, type StoryboardShape } from "./storyboard-pptx";

/**
 * AGENCY-P3-STORYBOARD-LAYOUT-01(1차): 로사장 v4.1 build_deck.py 의 표지(s_cover)·컨셉 섹션(s_section)·씬(s_scene)·마무리(s_closing)
 * 좌표·색·문구·로고·배경을 그대로 옮긴다. 새 디자인 없음. 순수 함수.
 * - 단위: 원본 인치 × 914400 = EMU(반올림). 슬라이드 13.333 × 7.5, 여백 0.7.
 * - 색: 원본 mix·on_dark·luminance 와 같은 계산(to_hex 의 int 버림 포함). 기본 ink #1C1C1E, paper #FFFFFF.
 * - 글 맞춤(fit): 원본 est_lines·est_height 를 옮겨 같은 단계(0.5pt)로 줄이고, 본문 12pt 아래로는 안 줄이며, 넘치면 경고.
 * - 장별 배경(밝음/어두움)은 storyboardBackgrounds 하나로 정해 그림 수집·media 연결·배치가 같이 쓴다.
 * 옮기지 못한 원본 요소(공용 도형 함수 제약)는 STORYBOARD_LAYOUT_LIMITS 에 적고 결과 warnings 로 알린다.
 */

const EMU = 914400;
const W = 13.333;
const H = 7.5;
const MARGIN = 0.7;
const BODY_MIN_PT = 12;
const e = (inch: number) => Math.round(inch * EMU);
const box = (x: number, y: number, w: number, h: number): Box => ({ x: e(x), y: e(y), w: e(w), h: e(h) });

/** 원본에 있으나 지금 공용 도형 함수로는 옮기지 못한 것(누락 아님을 알리려고 결과에 함께 싣는다) */
export const STORYBOARD_LAYOUT_LIMITS = [
  "글꼴: 원본은 run 마다 latin=brand.font_en(없으면 font_kr), ea·cs=brand.font_kr(기본 Pretendard). 공용 글 상자는 latin Arial·ea·cs 맑은 고딕 고정 — 필요 인자: Para 에 font {latin, ea} (검사된 글꼴 이름, 속성 값 이스케이프)",
  "자간(tracking): 원본 표지 부제 spc=200, 씬 eyebrow spc=150. 공용 글 상자에 없음 — 필요 인자: Para.spc(정수)",
  "자동 맞춤: 원본은 글 상자 자동 크기 없음(MSO_AUTO_SIZE.NONE). 공용 글 상자는 normAutofit(넘치면 PowerPoint 가 줄임) — 필요 인자: textBox autofit 끔 선택",
  "브리프·프로젝트 브리프·무드보드·키 컨셉·스토리라인·요약 장은 2차 대상(이번에는 배치하지 않음)",
] as const;

// ---------------------------------------------------------------- 색(원본 color utils 그대로)
const hex2 = (h: string) => h.replace(/^#/, "").toUpperCase();
const tuple = (h: string) => [0, 2, 4].map((i) => parseInt(hex2(h).slice(i, i + 2), 16));
const toHex = (t: number[]) => t.map((v) => Math.max(0, Math.min(255, Math.trunc(v))).toString(16).padStart(2, "0")).join("").toUpperCase();
export const mix = (a: string, b: string, t: number) => {
  const ta = tuple(a);
  const tb = tuple(b);
  return toHex(ta.map((v, i) => v * (1 - t) + tb[i] * t));
};
const luminance = (h: string) => {
  const [r, g, b] = tuple(h).map((v) => v / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const onDark = (c: string) => (luminance(c) < 0.45 ? mix(c, "#ffffff", 0.45) : hex2(c));

// ---------------------------------------------------------------- 글 맞춤 추정(원본 est_lines·est_height 그대로)
const WIDE = /[ᄀ-ᅟ〈〉⺀-〾ぁ-㏿㐀-䶿一-鿿ꀀ-꓏ꥠ-꥿가-힣豈-﫿︐-︙︰-﹯＀-｠￠-￦\u{1F300}-\u{1F64F}\u{1F900}-\u{1F9FF}\u{20000}-\u{3FFFD}]/u;
function charW(ch: string): number {
  if (ch === " ") return 0.3;
  if (WIDE.test(ch)) return 1.0;
  if (/\p{Nd}/u.test(ch) || /\p{Lu}/u.test(ch)) return 0.6;
  if (/\p{L}/u.test(ch)) return 0.55;
  return 0.4;
}
export function estLines(text: string, sizePt: number, boxWIn: number): number {
  const maxW = (boxWIn / (sizePt / 72)) * 0.96;
  let total = 0;
  for (const para of text.split("\n")) {
    let n = 1;
    let cur = 0;
    for (const tok of para.split(/(\s+)/)) {
      if (!tok) continue;
      const w = Array.from(tok).reduce((s, c) => s + charW(c), 0);
      if (/^\s+$/.test(tok)) {
        cur += w;
        continue;
      }
      if (cur + w > maxW && cur > 0) {
        n += 1;
        cur = 0;
      }
      if (w > maxW) {
        n += Math.floor(w / maxW);
        cur = w % maxW;
      } else cur += w;
    }
    total += n;
  }
  return total;
}
const estHeight = (paras: readonly string[], sizePt: number, spacing: number, boxWIn: number) =>
  (paras.reduce((s, p) => s + estLines(p, sizePt, boxWIn), 0) * sizePt * 1.2 * spacing) / 72;

// ---------------------------------------------------------------- 테마·배경
export interface StoryboardTheme {
  primary: string;
  accent: string;
  ink: string;
  paper: string;
  muted: string;
  sceneFit: "contain" | "cover";
  /** 마무리 장 아래 날짜(원본 meta['date']) */
  date: string;
}
/** 확정 입력(brand·meta)에서 배치에 쓰는 값만 */
export function storyboardTheme(m: Pick<StoryboardManifest, "brand" | "meta">): StoryboardTheme {
  const { brand } = m;
  const ink = brand.ink ?? "#1C1C1E";
  const paper = brand.paper ?? "#FFFFFF";
  return { primary: hex2(brand.primary), accent: hex2(brand.accent), ink: hex2(ink), paper: hex2(paper), muted: mix(ink, paper, 0.55), sceneFit: brand.sceneFit, date: m.meta.date };
}

const DARK = new Set<StoryboardSlide["kind"]>(["cover", "section", "keyConcept", "closing"]);
/** 원본 new_slide(dark) 값. 그림 수집(로고 판 고르기)·media 연결·배치가 이 하나를 같이 쓴다 */
export const storyboardBackgrounds = (deck: Pick<StoryboardSlides, "slides">): SlideBackground[] => deck.slides.map((s) => (DARK.has(s.kind) ? "dark" : "light"));

// ---------------------------------------------------------------- 장 배치
export interface LayoutWarning {
  slide: number;
  message: string;
}

/** 원본 add_text: 줄마다 문단, 왼쪽 맞춤, 줄 간격 spacing, fit 이면 추정 높이에 맞춰 0.5pt 씩 줄임 */
function text(
  ctx: { next: () => number; warn: (m: string) => void },
  x: number,
  y: number,
  w: number,
  h: number,
  body: string,
  o: { size: number; color: string; bold?: boolean; anchor?: "t" | "ctr" | "b"; spacing?: number; fit?: [number, string] },
): StoryboardShape {
  const spacing = o.spacing ?? 1.2;
  const lines = body.split("\n");
  let size = o.size;
  if (o.fit) {
    const min = Math.max(o.fit[0], Math.min(size, BODY_MIN_PT));
    while (estHeight(lines, size, spacing, w) > h && size - 0.5 >= min) size -= 0.5;
    if (estHeight(lines, size, spacing, w) > h) ctx.warn(`${o.fit[1]}: 글자 크기를 ${size}pt까지 줄여도 박스를 넘칠 수 있습니다 — 문구를 줄이거나 항목을 나눠 주세요`);
  }
  const paras: Para[] = lines.map((t) => ({ text: t, sz: Math.round(size * 100), color: o.color, bold: o.bold, spacing: Math.round(spacing * 100000) }));
  return textShape({ id: ctx.next(), box: box(x, y, w, h), paras, anchor: o.anchor ?? "t" });
}

/** 원본 add_logo: 높이 0.4in, 폭은 비율대로 최대 2.0in, 오른쪽 아래(여백 0.7·아래 0.35) */
function logo(ctx: { next: () => number }, placed: PlacedImage | null): StoryboardShape | null {
  if (!placed) return null;
  const { width: iw, height: ih } = placed.image;
  const w = Math.min((0.4 * iw) / ih, 2.0);
  const h = (w * ih) / iw;
  return pictureShape({ placed, id: ctx.next(), box: box(W - MARGIN - w, H - 0.35 - h, w, h), fit: "contain" });
}

export interface LaidOutSlide {
  background: string;
  shapes: StoryboardShape[];
}

/**
 * 한 장 배치. 지원하는 4종이 아니면 null(2차 대상). media 는 buildStoryboardMedia 결과의 같은 장.
 * 배경 색은 storyboardBackgrounds 와 같은 규칙: 어두우면 primary, 밝으면 paper.
 */
export function layoutStoryboardSlide(
  slide: StoryboardSlide,
  index: number,
  theme: StoryboardTheme,
  media: StoryboardMedia["slides"][number],
  warnings: LayoutWarning[],
): LaidOutSlide | null {
  let id = 1;
  const ctx = { next: () => ++id, warn: (message: string) => warnings.push({ slide: index + 1, message }) };
  const T = theme;
  const full = W - 2 * MARGIN;
  const dark = DARK.has(slide.kind);
  const background = dark ? T.primary : T.paper;
  const shapes: Array<StoryboardShape | null> = [];
  switch (slide.kind) {
    case "cover":
      shapes.push(
        text(ctx, MARGIN, 2.3, full, 1.4, slide.client, { size: 48, color: "FFFFFF", bold: true, anchor: "b", fit: [28, "표지 고객사명"] }),
        text(ctx, MARGIN, 3.85, full, 0.8, slide.project, { size: 28, color: mix(T.primary, "#ffffff", 0.85), fit: [16, "표지 프로젝트명"] }),
        text(ctx, MARGIN, 4.75, full, 0.4, slide.subtitle ?? "AI VIDEO KEY VISUAL", { size: 14, color: onDark(T.accent), bold: true }),
        text(ctx, MARGIN, H - 0.9, full, 0.4, slide.date, { size: 12, color: mix(T.primary, "#ffffff", 0.6) }),
        logo(ctx, media.logo),
      );
      break;
    case "section":
      shapes.push(text(ctx, MARGIN, 4.1, full, 1.2, `${slide.conceptId}. ${slide.conceptTitleEn}`, { size: 44, color: "FFFFFF", bold: true, anchor: "b", fit: [24, `${slide.conceptId} 섹션 제목`] }));
      if (slide.titleKr) shapes.push(text(ctx, MARGIN, 5.4, full, 0.5, slide.titleKr, { size: 20, color: mix(T.primary, "#ffffff", 0.8) }));
      if (slide.tagline) shapes.push(text(ctx, MARGIN, H - 0.9, full, 0.4, slide.tagline, { size: 12, color: mix(T.primary, "#ffffff", 0.55) }));
      shapes.push(logo(ctx, media.logo));
      break;
    case "scene": {
      const band = 1.35;
      const no = String(slide.sceneNo).padStart(2, "0");
      // eyebrow: 대문자, accent, 11pt 굵게(자간 150 은 제약 목록)
      shapes.push(text(ctx, MARGIN, 0.2, 6, 0.3, `${slide.conceptId}. ${slide.conceptTitleEn}`.toUpperCase(), { size: 11, color: T.accent, bold: true }));
      shapes.push(text(ctx, MARGIN, 0.45, 5.5, 0.5, `SCENE #${no}`, { size: 24, color: T.ink, bold: true }));
      if (slide.title) shapes.push(text(ctx, MARGIN, 0.98, 5.6, 0.3, slide.title, { size: 12, color: T.muted, fit: [9.5, `${slide.conceptId} 씬 ${slide.sceneNo} 제목`] }));
      shapes.push(text(ctx, 6.8, 0.22, W - 6.8 - MARGIN, 1.05, slide.caption, { size: 13, color: T.ink, spacing: 1.25, anchor: "ctr", fit: [10, `${slide.conceptId} 씬 ${slide.sceneNo} 캡션`] }));
      const placed = media.images[0];
      if (!placed) throw new Error(`${index + 1}번째 장: 씬 그림이 없습니다`);
      // 원본 put_image(backdrop=ink): 그림 칸 전체에 ink 상자를 깔고 그 위에 scene_fit 으로 그림
      shapes.push(rectShape({ id: ctx.next(), box: box(0, band, W, H - band), color: T.ink }));
      shapes.push(pictureShape({ placed, id: ctx.next(), box: box(0, band, W, H - band), fit: T.sceneFit }));
      break;
    }
    case "closing":
      shapes.push(text(ctx, MARGIN, 2.8, full, 1.2, slide.headline ?? "Next Step", { size: 40, color: "FFFFFF", bold: true, anchor: "b" }));
      if (slide.body) shapes.push(text(ctx, MARGIN, 4.2, 9, 1.6, slide.body, { size: 16, color: mix(T.primary, "#ffffff", 0.8), spacing: 1.35, fit: [11, "마무리 본문"] }));
      shapes.push(text(ctx, MARGIN, H - 0.9, full, 0.4, T.date, { size: 12, color: mix(T.primary, "#ffffff", 0.55) }));
      shapes.push(logo(ctx, media.logo));
      break;
    default:
      return null;
  }
  return { background, shapes: shapes.filter((s): s is StoryboardShape => s !== null) };
}
