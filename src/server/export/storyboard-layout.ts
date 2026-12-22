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
 * 원본 10종 장(s_cover·s_brief·s_section·s_project_brief·s_moodboard·s_key_concept·s_storyline·s_scene·s_summary·s_closing)을 모두 옮긴다.
 * 글꼴(한·영)·자간·자동 크기 끔도 원본과 같다. 원본과 일부러 다르게 한 점은 STORYBOARD_LAYOUT_LIMITS 에 적는다.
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
  "휴대폰으로 세로로 찍은 사진처럼 방향 정보(EXIF)가 든 사진: 원본은 방향 정보를 무시해 누운 채로 쓰고, 이 앱은 사진을 바로 세워서 쓴다. 그래서 무드보드·요약 격자의 칸 모양과, 칸을 채우려고 사진을 자르는 방향·영역이 원본과 달라질 수 있다",
  "칸 채우기(cover): 무드보드·스토리라인·요약 칸과 씬을 cover 로 고른 경우, 사진 비율이 칸과 다르면 칸을 꽉 채우도록 가운데를 기준으로 위아래나 양옆 가장자리가 잘린다. 중요한 내용은 사진 가운데에 두는 것이 안전하다",
  "요약 12장 초과: 원본은 13장째부터 버리고, 여기서는 12장씩 요약 장을 나눠 장마다 격자를 다시 계산한다. 나뉜 요약 장 제목에는 컨셉 안 순서를 붙인다(예: SUMMARY 1/2, SUMMARY 2/2). 한 장뿐이면 원본처럼 SUMMARY",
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
/**
 * 원본 _char_w 판정 표: 파이썬 3.15 unicodedata(유니코드 17.0) 전체에서 만든 구간 [시작, 끝, …].
 * WIDE = east_asian_width W·F, DIGIT = str.isdigit(원 숫자·위 첨자 포함), SPACE = str.isspace(re \s 와 같음).
 * isupper 는 \p{Uppercase}(Lu + Other_Uppercase, 로마 숫자 포함), isalpha 는 \p{L} — 파이썬과 같은 정의.
 * 다시 만들 때: unicodedata 로 같은 조건을 0..0x10FFFF 에서 구간으로 묶는다.
 */
const WIDE = [
  0x1100, 0x115F, 0x231A, 0x231B, 0x2329, 0x232A, 0x23E9, 0x23EC, 0x23F0, 0x23F0, 0x23F3, 0x23F3, 0x25FD, 0x25FE, 0x2614, 0x2615, 0x2630, 0x2637,
  0x2648, 0x2653, 0x267F, 0x267F, 0x268A, 0x268F, 0x2693, 0x2693, 0x26A1, 0x26A1, 0x26AA, 0x26AB, 0x26BD, 0x26BE, 0x26C4, 0x26C5, 0x26CE, 0x26CE,
  0x26D4, 0x26D4, 0x26EA, 0x26EA, 0x26F2, 0x26F3, 0x26F5, 0x26F5, 0x26FA, 0x26FA, 0x26FD, 0x26FD, 0x2705, 0x2705, 0x270A, 0x270B, 0x2728, 0x2728,
  0x274C, 0x274C, 0x274E, 0x274E, 0x2753, 0x2755, 0x2757, 0x2757, 0x2795, 0x2797, 0x27B0, 0x27B0, 0x27BF, 0x27BF, 0x2B1B, 0x2B1C, 0x2B50, 0x2B50,
  0x2B55, 0x2B55, 0x2E80, 0x2E99, 0x2E9B, 0x2EF3, 0x2F00, 0x2FD5, 0x2FF0, 0x303E, 0x3041, 0x3096, 0x3099, 0x30FF, 0x3105, 0x312F, 0x3131, 0x318E,
  0x3190, 0x31E5, 0x31EF, 0x321E, 0x3220, 0x3247, 0x3250, 0xA48C, 0xA490, 0xA4C6, 0xA960, 0xA97C, 0xAC00, 0xD7A3, 0xF900, 0xFAFF, 0xFE10, 0xFE19,
  0xFE30, 0xFE52, 0xFE54, 0xFE66, 0xFE68, 0xFE6B, 0xFF01, 0xFF60, 0xFFE0, 0xFFE6, 0x16FE0, 0x16FE4, 0x16FF0, 0x16FF6, 0x17000, 0x18CD5, 0x18CFF,
  0x18D1E, 0x18D80, 0x18DF2, 0x1AFF0, 0x1AFF3, 0x1AFF5, 0x1AFFB, 0x1AFFD, 0x1AFFE, 0x1B000, 0x1B122, 0x1B132, 0x1B132, 0x1B150, 0x1B152, 0x1B155,
  0x1B155, 0x1B164, 0x1B167, 0x1B170, 0x1B2FB, 0x1D300, 0x1D356, 0x1D360, 0x1D376, 0x1F004, 0x1F004, 0x1F0CF, 0x1F0CF, 0x1F18E, 0x1F18E, 0x1F191,
  0x1F19A, 0x1F200, 0x1F202, 0x1F210, 0x1F23B, 0x1F240, 0x1F248, 0x1F250, 0x1F251, 0x1F260, 0x1F265, 0x1F300, 0x1F320, 0x1F32D, 0x1F335, 0x1F337,
  0x1F37C, 0x1F37E, 0x1F393, 0x1F3A0, 0x1F3CA, 0x1F3CF, 0x1F3D3, 0x1F3E0, 0x1F3F0, 0x1F3F4, 0x1F3F4, 0x1F3F8, 0x1F43E, 0x1F440, 0x1F440, 0x1F442,
  0x1F4FC, 0x1F4FF, 0x1F53D, 0x1F54B, 0x1F54E, 0x1F550, 0x1F567, 0x1F57A, 0x1F57A, 0x1F595, 0x1F596, 0x1F5A4, 0x1F5A4, 0x1F5FB, 0x1F64F, 0x1F680,
  0x1F6C5, 0x1F6CC, 0x1F6CC, 0x1F6D0, 0x1F6D2, 0x1F6D5, 0x1F6D8, 0x1F6DC, 0x1F6DF, 0x1F6EB, 0x1F6EC, 0x1F6F4, 0x1F6FC, 0x1F7E0, 0x1F7EB, 0x1F7F0,
  0x1F7F0, 0x1F90C, 0x1F93A, 0x1F93C, 0x1F945, 0x1F947, 0x1F9FF, 0x1FA70, 0x1FA7C, 0x1FA80, 0x1FA8A, 0x1FA8E, 0x1FAC6, 0x1FAC8, 0x1FAC8, 0x1FACD,
  0x1FADC, 0x1FADF, 0x1FAEA, 0x1FAEF, 0x1FAF8, 0x20000, 0x2FFFD, 0x30000, 0x3FFFD,
];
const DIGIT = [
  0x30, 0x39, 0xB2, 0xB3, 0xB9, 0xB9, 0x660, 0x669, 0x6F0, 0x6F9, 0x7C0, 0x7C9, 0x966, 0x96F, 0x9E6, 0x9EF, 0xA66, 0xA6F, 0xAE6, 0xAEF, 0xB66, 0xB6F,
  0xBE6, 0xBEF, 0xC66, 0xC6F, 0xCE6, 0xCEF, 0xD66, 0xD6F, 0xDE6, 0xDEF, 0xE50, 0xE59, 0xED0, 0xED9, 0xF20, 0xF29, 0x1040, 0x1049, 0x1090, 0x1099,
  0x1369, 0x1371, 0x17E0, 0x17E9, 0x1810, 0x1819, 0x1946, 0x194F, 0x19D0, 0x19DA, 0x1A80, 0x1A89, 0x1A90, 0x1A99, 0x1B50, 0x1B59, 0x1BB0, 0x1BB9,
  0x1C40, 0x1C49, 0x1C50, 0x1C59, 0x2070, 0x2070, 0x2074, 0x2079, 0x2080, 0x2089, 0x2460, 0x2468, 0x2474, 0x247C, 0x2488, 0x2490, 0x24EA, 0x24EA,
  0x24F5, 0x24FD, 0x24FF, 0x24FF, 0x2776, 0x277E, 0x2780, 0x2788, 0x278A, 0x2792, 0xA620, 0xA629, 0xA8D0, 0xA8D9, 0xA900, 0xA909, 0xA9D0, 0xA9D9,
  0xA9F0, 0xA9F9, 0xAA50, 0xAA59, 0xABF0, 0xABF9, 0xFF10, 0xFF19, 0x104A0, 0x104A9, 0x10A40, 0x10A43, 0x10D30, 0x10D39, 0x10D40, 0x10D49, 0x10E60,
  0x10E68, 0x11052, 0x1105A, 0x11066, 0x1106F, 0x110F0, 0x110F9, 0x11136, 0x1113F, 0x111D0, 0x111D9, 0x112F0, 0x112F9, 0x11450, 0x11459, 0x114D0,
  0x114D9, 0x11650, 0x11659, 0x116C0, 0x116C9, 0x116D0, 0x116E3, 0x11730, 0x11739, 0x118E0, 0x118E9, 0x11950, 0x11959, 0x11BF0, 0x11BF9, 0x11C50,
  0x11C59, 0x11D50, 0x11D59, 0x11DA0, 0x11DA9, 0x11DE0, 0x11DE9, 0x11F50, 0x11F59, 0x16130, 0x16139, 0x16A60, 0x16A69, 0x16AC0, 0x16AC9, 0x16B50,
  0x16B59, 0x16D70, 0x16D79, 0x1CCF0, 0x1CCF9, 0x1D7CE, 0x1D7FF, 0x1E140, 0x1E149, 0x1E2F0, 0x1E2F9, 0x1E4F0, 0x1E4F9, 0x1E5F1, 0x1E5FA, 0x1E950,
  0x1E959, 0x1F100, 0x1F10A, 0x1FBF0, 0x1FBF9,
];
const SPACE = [
  0x9, 0xD, 0x1C, 0x20, 0x85, 0x85, 0xA0, 0xA0, 0x1680, 0x1680, 0x2000, 0x200A, 0x2028, 0x2029, 0x202F, 0x202F, 0x205F, 0x205F, 0x3000, 0x3000,
];
function inRanges(r: readonly number[], cp: number): boolean {
  let lo = 0;
  let hi = r.length / 2 - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cp < r[mid * 2]) hi = mid - 1;
    else if (cp > r[mid * 2 + 1]) lo = mid + 1;
    else return true;
  }
  return false;
}
const isSpace = (ch: string) => inRanges(SPACE, ch.codePointAt(0)!);
/** 원본 _char_w(글자 하나, em 단위) */
export function charW(ch: string): number {
  const cp = ch.codePointAt(0)!;
  if (ch === " ") return 0.3;
  if (inRanges(WIDE, cp)) return 1.0;
  if (inRanges(DIGIT, cp) || /\p{Uppercase}/u.test(ch)) return 0.6;
  if (/\p{L}/u.test(ch)) return 0.55;
  return 0.4;
}
/** 파이썬 re.split(r"(\s+)") 처럼 공백 덩어리를 남기며 자른다(공백 판정은 str.isspace) */
function splitWs(para: string): string[] {
  const out: string[] = [];
  let cur = "";
  let ws: boolean | null = null;
  for (const ch of para) {
    const w = isSpace(ch);
    if (ws !== null && w !== ws) {
      out.push(cur);
      cur = "";
    }
    cur += ch;
    ws = w;
  }
  if (cur) out.push(cur);
  return out;
}
export function estLines(text: string, sizePt: number, boxWIn: number): number {
  const maxW = (boxWIn / (sizePt / 72)) * 0.96;
  let total = 0;
  for (const para of text.split("\n")) {
    let n = 1;
    let cur = 0;
    for (const tok of splitWs(para)) {
      if (!tok) continue;
      const w = Array.from(tok).reduce((s, c) => s + charW(c), 0);
      if (isSpace(tok[0])) {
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
  /** 원본 set_run_font: latin=font_en(없으면 font_kr), ea·cs=font_kr(기본 Pretendard) */
  font: { latin: string; ea: string };
  /** 원본 ctx.line = mix(ink, paper, 0.82) */
  line: string;
  /** 푸터·브리프 제목용 원본 meta */
  client: string;
  project: string;
  /** 요약 장 국문 제목(원본 c['title_kr']) — 슬라이드 목록에 없어서 컨셉 id 로 찾는다 */
  titleKrById: ReadonlyMap<string, string | null>;
}
/** 확정 입력(brand·meta·concepts)에서 배치에 쓰는 값만 */
export function storyboardTheme(m: Pick<StoryboardManifest, "brand" | "meta" | "concepts">): StoryboardTheme {
  const { brand } = m;
  const ink = brand.ink ?? "#1C1C1E";
  const paper = brand.paper ?? "#FFFFFF";
  return {
    primary: hex2(brand.primary),
    accent: hex2(brand.accent),
    ink: hex2(ink),
    paper: hex2(paper),
    muted: mix(ink, paper, 0.55),
    sceneFit: brand.sceneFit,
    date: m.meta.date,
    font: { latin: brand.fontEn ?? brand.fontKr ?? "Pretendard", ea: brand.fontKr ?? "Pretendard" },
    line: mix(ink, paper, 0.82),
    client: m.meta.client,
    project: m.meta.project,
    titleKrById: new Map(m.concepts.map((c) => [c.id, c.titleKr])),
  };
}

const DARK = new Set<StoryboardSlide["kind"]>(["cover", "section", "keyConcept", "closing"]);
/** 원본 new_slide(dark) 값. 그림 수집(로고 판 고르기)·media 연결·배치가 이 하나를 같이 쓴다 */
export const storyboardBackgrounds = (deck: Pick<StoryboardSlides, "slides">): SlideBackground[] => deck.slides.map((s) => (DARK.has(s.kind) ? "dark" : "light"));

// ---------------------------------------------------------------- 장 배치
export interface LayoutWarning {
  slide: number;
  message: string;
}

/** 원본 add_text: 줄마다 문단, 왼쪽 맞춤, 줄 간격 spacing, 자동 크기 끔, 브랜드 글꼴·자간, fit 이면 추정 높이에 맞춰 0.5pt 씩 줄임 */
function text(
  ctx: { next: () => number; warn: (m: string) => void; font: StoryboardTheme["font"] },
  x: number,
  y: number,
  w: number,
  h: number,
  body: string | readonly string[],
  o: { size: number; color: string; bold?: boolean; anchor?: "t" | "ctr" | "b"; spacing?: number; tracking?: number; fit?: [number, string] },
): StoryboardShape {
  const spacing = o.spacing ?? 1.2;
  // 원본: 목록이면 항목마다 문단, 글이면 줄마다 문단
  const lines = typeof body === "string" ? body.split("\n") : [...body];
  let size = o.size;
  if (o.fit) {
    const min = Math.max(o.fit[0], Math.min(size, BODY_MIN_PT));
    while (estHeight(lines, size, spacing, w) > h && size - 0.5 >= min) size -= 0.5;
    if (estHeight(lines, size, spacing, w) > h) ctx.warn(`${o.fit[1]}: 글자 크기를 ${size}pt까지 줄여도 박스를 넘칠 수 있습니다 — 문구를 줄이거나 항목을 나눠 주세요`);
  }
  const paras: Para[] = lines.map((t) => ({ text: t, sz: Math.round(size * 100), color: o.color, bold: o.bold, spacing: Math.round(spacing * 100000), font: ctx.font, spc: o.tracking }));
  return textShape({ id: ctx.next(), box: box(x, y, w, h), paras, anchor: o.anchor ?? "t", autofit: false });
}

/** 원본 add_logo: 높이 0.4in, 폭은 비율대로 최대 2.0in, 오른쪽 아래(여백 0.7·아래 0.35) */
function logo(ctx: { next: () => number }, placed: PlacedImage | null): StoryboardShape | null {
  if (!placed) return null;
  const { width: iw, height: ih } = placed.image;
  const w = Math.min((0.4 * iw) / ih, 2.0);
  const h = (w * ih) / iw;
  return pictureShape({ placed, id: ctx.next(), box: box(W - MARGIN - w, H - 0.35 - h, w, h), fit: "contain" });
}

/** 요약 장 제목: 한 장이면 원본 「SUMMARY」, 나뉘면 「SUMMARY 1/2」(part·parts 는 컨셉마다 1부터) */
export const summaryTitle = (s: { part: number; parts: number }): string => (s.parts > 1 ? `SUMMARY ${s.part}/${s.parts}` : "SUMMARY");

/** 원본 grid_layout: n칸을 영역 안에 가장 크게 놓는 열 수를 고르고 격자 전체를 가운데 정렬 */
export function gridLayout(n: number, ax: number, ay: number, aw: number, ah: number, gap: number, aspect: number): Array<[number, number, number, number]> {
  let best: [number, number, number, number, number] | null = null;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    let w = (aw - gap * (cols - 1)) / cols;
    let h = w / aspect;
    if (rows * h + gap * (rows - 1) > ah) {
      h = (ah - gap * (rows - 1)) / rows;
      w = h * aspect;
    }
    if (best === null || w * h > best[0]) best = [w * h, cols, rows, w, h];
  }
  if (!best) return [];
  const [, cols, rows, w, h] = best;
  const ox = ax + (aw - (cols * w + gap * (cols - 1))) / 2;
  const oy = ay + (ah - (rows * h + gap * (rows - 1))) / 2;
  return Array.from({ length: n }, (_, i) => [ox + (i % cols) * (w + gap), oy + Math.floor(i / cols) * (h + gap), w, h]);
}
/** 원본 median_aspect: 가로/세로 중앙값(정렬 뒤 n//2), 9:16~16:9 로 제한, 그림 없으면 기본값 */
export function medianAspect(images: ReadonlyArray<{ width: number; height: number } | null>, fallback: number): number {
  const vals = images.flatMap((x) => (x ? [x.width / x.height] : [])).sort((a, b) => a - b);
  if (!vals.length) return fallback;
  return Math.max(9 / 16, Math.min(16 / 9, vals[Math.floor(vals.length / 2)]));
}

export interface LaidOutSlide {
  background: string;
  shapes: StoryboardShape[];
}

/**
 * 한 장 배치(원본 10종). media 는 buildStoryboardMedia 결과의 같은 장.
 * 배경 색은 storyboardBackgrounds 와 같은 규칙: 어두우면 primary, 밝으면 paper.
 */
export function layoutStoryboardSlide(
  slide: StoryboardSlide,
  index: number,
  theme: StoryboardTheme,
  media: StoryboardMedia["slides"][number],
  warnings: LayoutWarning[],
): LaidOutSlide {
  let id = 1;
  const ctx = { next: () => ++id, warn: (message: string) => warnings.push({ slide: index + 1, message }), font: theme.font };
  const T = theme;
  const full = W - 2 * MARGIN;
  const dark = DARK.has(slide.kind);
  const background = dark ? T.primary : T.paper;
  const shapes: Array<StoryboardShape | null> = [];
  const head = "conceptId" in slide ? `${slide.conceptId}. ${slide.conceptTitleEn}` : "";
  // 원본 eyebrow: 대문자, 11pt 굵게, 자간 150, 밝은 장 accent·어두운 장 on_dark(accent)
  const eyebrow = (x: number, y: number, t: string) => text(ctx, x, y, 6, 0.3, t.toUpperCase(), { size: 11, color: dark ? onDark(T.accent) : T.accent, bold: true, tracking: 150 });
  // 원본 footer: 고객사 · 프로젝트, 10pt
  const footer = () => text(ctx, MARGIN, H - 0.45, 8, 0.25, `${T.client}  ·  ${T.project}`, { size: 10, color: dark ? mix(T.primary, "#ffffff", 0.55) : mix(T.paper, T.ink, 0.5) });
  const placedAt = (k: number) => {
    const p = media.images[k];
    if (!p) throw new Error(`${index + 1}번째 장: ${k + 1}번째 그림이 없습니다`);
    return p;
  };
  const grid = (gap: number, fallback: number) => {
    const imgs = media.images.map((_, k) => placedAt(k));
    const cells = gridLayout(imgs.length, 4.5, 0.6, W - 4.5 - MARGIN, H - 1.7, gap, medianAspect(imgs.map((p) => p.image), fallback));
    imgs.forEach((p, k) => shapes.push(pictureShape({ placed: p, id: ctx.next(), box: box(...cells[k]), fit: "cover" })));
  };
  switch (slide.kind) {
    case "brief": {
      shapes.push(eyebrow(MARGIN, 0.6, "Brief"));
      shapes.push(text(ctx, MARGIN, 0.95, full, 0.9, `${T.project} 프로젝트 브리프`, { size: 28, color: T.ink, bold: true }));
      const rows: Array<[string, string[]]> = [
        ["Background", slide.brief.background],
        ["Objectives", slide.brief.objectives],
        ["Target", slide.brief.target],
        ["Key Point", slide.brief.keyPoints],
      ];
      const top = 2.2;
      const rowH = 1.12;
      rows.forEach(([label, items], i) => {
        const y = top + i * rowH;
        shapes.push(rectShape({ id: ctx.next(), box: box(MARGIN, y, full, 0.012), color: T.line }));
        shapes.push(text(ctx, MARGIN, y + 0.18, 2.2, 0.4, label, { size: 14, color: T.ink, bold: true }));
        shapes.push(text(ctx, MARGIN + 2.5, y + 0.18, full - 2.5, rowH - 0.25, items.map((t) => `•  ${t}`), { size: 14, color: T.ink, spacing: 1.25, fit: [10.5, `브리프 ${label}`] }));
      });
      shapes.push(footer(), logo(ctx, media.logo));
      break;
    }
    case "projectBrief": {
      const pb = slide.projectBrief;
      shapes.push(eyebrow(MARGIN, 0.6, head));
      shapes.push(text(ctx, MARGIN, 0.95, 4, 1.0, ["PROJECT", "BRIEF"], { size: 28, color: T.ink, bold: true, spacing: 1.05 }));
      if (pb.intro) shapes.push(text(ctx, MARGIN, 2.3, 3.6, 2.2, pb.intro, { size: 14, color: T.muted, spacing: 1.3, fit: [10.5, `${slide.conceptId} 프로젝트 브리프 소개`] }));
      pb.palette.slice(0, 6).forEach((c, i) => shapes.push(rectShape({ id: ctx.next(), box: box(MARGIN + i * 0.62, 4.6, 0.52, 0.52), color: hex2(c), line: T.line })));
      const kps = pb.keyPoints;
      const x0 = 4.8;
      const y0 = 0.6;
      const cw = W - x0 - MARGIN;
      const gap = 0.18;
      const ch = Math.min(2.0, (H - 1.7 - gap * (kps.length - 1)) / kps.length);
      kps.forEach((kp, i) => {
        const y = y0 + i * (ch + gap);
        shapes.push(rectShape({ id: ctx.next(), box: box(x0, y, cw, ch), color: mix(T.paper, T.ink, 0.04), rounded: true }));
        shapes.push(text(ctx, x0 + 0.3, y + 0.2, 0.7, 0.4, String(i + 1).padStart(2, "0"), { size: 13, color: T.accent, bold: true }));
        shapes.push(text(ctx, x0 + 1.0, y + 0.2, cw - 1.3, 0.4, kp.title, { size: 15, color: T.ink, bold: true, fit: [11, `${slide.conceptId} 프로젝트 브리프 ${i + 1}번 제목`] }));
        shapes.push(text(ctx, x0 + 1.0, y + 0.62, cw - 1.3, ch - 0.7, kp.body, { size: 14, color: T.muted, spacing: 1.25, fit: [10.5, `${slide.conceptId} 프로젝트 브리프 ${i + 1}번 본문`] }));
      });
      shapes.push(footer(), logo(ctx, media.logo));
      break;
    }
    case "moodboard":
      shapes.push(eyebrow(MARGIN, 0.6, head));
      shapes.push(text(ctx, MARGIN, 0.95, 3.5, 1.0, ["MOOD", "BOARD"], { size: 28, color: T.ink, bold: true, spacing: 1.05 }));
      if (slide.caption) shapes.push(text(ctx, MARGIN, 2.3, 3.2, 2.5, slide.caption, { size: 14, color: T.muted, spacing: 1.3, fit: [10.5, `${slide.conceptId} 무드보드 설명`] }));
      grid(0.14, 1.5);
      shapes.push(footer(), logo(ctx, media.logo));
      break;
    case "keyConcept": {
      shapes.push(eyebrow(MARGIN, 0.6, head));
      shapes.push(text(ctx, MARGIN, 0.95, 6, 0.9, "KEY CONCEPT", { size: 28, color: "FFFFFF", bold: true }));
      const kcs = slide.keyConcepts;
      const gap = 0.25;
      const cw = (full - gap * (kcs.length - 1)) / kcs.length;
      const y = 2.3;
      const ch = 4.0;
      const card = mix(T.primary, "#ffffff", 0.08);
      kcs.forEach((kc, i) => {
        const x = MARGIN + i * (cw + gap);
        shapes.push(rectShape({ id: ctx.next(), box: box(x, y, cw, ch), color: card, rounded: true }));
        shapes.push(text(ctx, x + 0.35, y + 0.35, cw - 0.7, 0.4, String(i + 1).padStart(2, "0"), { size: 13, color: onDark(T.accent), bold: true }));
        shapes.push(text(ctx, x + 0.35, y + 0.85, cw - 0.7, 0.9, kc.name, { size: 19, color: "FFFFFF", bold: true, spacing: 1.1, fit: [13, `${slide.conceptId} 키 컨셉 ${i + 1}번 이름`] }));
        shapes.push(text(ctx, x + 0.35, y + 1.85, cw - 0.7, ch - 2.1, kc.body, { size: 14, color: mix(T.primary, "#ffffff", 0.75), spacing: 1.3, fit: [10.5, `${slide.conceptId} 키 컨셉 ${i + 1}번 본문`] }));
      });
      shapes.push(footer(), logo(ctx, media.logo));
      break;
    }
    case "storyline": {
      const steps = slide.steps;
      shapes.push(eyebrow(MARGIN, 0.6, head));
      shapes.push(text(ctx, MARGIN, 0.95, 6, 0.9, "STORY LINE", { size: 28, color: T.ink, bold: true }));
      const gap = 0.2;
      const cw = (full - gap * (steps.length - 1)) / steps.length;
      const hasImg = steps.some((st) => st.image);
      const imgH = hasImg ? 3.1 : 0;
      steps.forEach((st, i) => {
        const x = MARGIN + i * (cw + gap);
        const y = 2.2;
        // 그림 없는 단계는 자리를 비워 둔다(원본과 같이 글 위치는 그대로)
        if (st.image) shapes.push(pictureShape({ placed: placedAt(i), id: ctx.next(), box: box(x, y, cw, imgH), fit: "cover" }));
        const ty = y + imgH + (hasImg ? 0.25 : 0);
        shapes.push(text(ctx, x, ty, cw, 0.35, st.label ?? String(i + 1).padStart(2, "0"), { size: 13, color: T.accent, bold: true }));
        shapes.push(text(ctx, x, ty + 0.4, cw, Math.max(0.6, H - 0.8 - (ty + 0.4)), st.text, { size: 14, color: T.ink, spacing: 1.3, fit: [10.5, `${slide.conceptId} 스토리라인 ${i + 1}단계`] }));
      });
      shapes.push(footer(), logo(ctx, media.logo));
      break;
    }
    case "summary": {
      shapes.push(eyebrow(MARGIN, 0.6, head));
      // 한 장이면 원본 그대로 「SUMMARY」, 나뉘면 컨셉 안 순서(part/parts)를 붙인다
      shapes.push(text(ctx, MARGIN, 0.95, 3.6, 0.9, summaryTitle(slide), { size: 28, color: T.ink, bold: true }));
      const kr = T.titleKrById.get(slide.conceptId);
      if (kr) shapes.push(text(ctx, MARGIN, 1.9, 3.4, 1.0, kr, { size: 14, color: T.muted, fit: [10.5, `${slide.conceptId} 요약 국문 제목`] }));
      grid(0.12, 16 / 9);
      shapes.push(footer(), logo(ctx, media.logo));
      break;
    }
    case "cover":
      shapes.push(
        text(ctx, MARGIN, 2.3, full, 1.4, slide.client, { size: 48, color: "FFFFFF", bold: true, anchor: "b", fit: [28, "표지 고객사명"] }),
        text(ctx, MARGIN, 3.85, full, 0.8, slide.project, { size: 28, color: mix(T.primary, "#ffffff", 0.85), fit: [16, "표지 프로젝트명"] }),
        text(ctx, MARGIN, 4.75, full, 0.4, slide.subtitle ?? "AI VIDEO KEY VISUAL", { size: 14, color: onDark(T.accent), bold: true, tracking: 200 }),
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
      // eyebrow: 대문자, accent, 11pt 굵게, 자간 150
      shapes.push(text(ctx, MARGIN, 0.2, 6, 0.3, `${slide.conceptId}. ${slide.conceptTitleEn}`.toUpperCase(), { size: 11, color: T.accent, bold: true, tracking: 150 }));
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
    default: {
      const never: never = slide;
      throw new Error(`알 수 없는 장 종류: ${(never as { kind: string }).kind}`);
    }
  }
  return { background, shapes: shapes.filter((s): s is StoryboardShape => s !== null) };
}
