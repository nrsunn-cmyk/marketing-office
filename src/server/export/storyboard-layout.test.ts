import { inflateRawSync } from "node:zlib";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { validateStoryboardManifest, type StoryboardImageRef } from "@/features/agency-video/storyboard-manifest";
import { buildStoryboardSlides, type StoryboardSlides } from "@/features/agency-video/storyboard-slides";
import { charW, estLines, gridLayout, summaryTitle, layoutStoryboardSlide, medianAspect, mix, onDark, storyboardBackgrounds, storyboardTheme, STORYBOARD_LAYOUT_LIMITS, type LayoutWarning } from "./storyboard-layout";
import { buildStoryboardMedia } from "./storyboard-media";
import { buildStoryboardPptx } from "./storyboard-pptx";

vi.mock("server-only", () => ({}));
const { collectStoryboardImages } = await import("@/features/agency-video/storyboard-images");

/** AGENCY-P3-STORYBOARD-LAYOUT-01: 기대값은 원본 build_deck.py 함수로 직접 계산한 값(scratchpad orig_calc.py) */
const C = { confirmedBy: "11111111-2222-4333-8444-555555555555", confirmedAt: "2026-12-18T10:00:00+09:00" };
const u = (s: string) => ({ origin: "user" as const, text: s, original: s });
const id = (n: number) => `aaaaaaaa-bbbb-4ccc-8ddd-${String(n).padStart(12, "0")}`;
const ref = (n: number) => ({ assetId: id(n), versionNo: 1, confirmation: C });
const LONG = "아주 긴 캡션 ".repeat(30);

function manifest(o: { sceneFit?: "contain" | "cover"; subtitle?: string; tagline?: string; titleKr?: string; closing?: { headline?: string; body?: string }; logo?: boolean } = {}) {
  const r = validateStoryboardManifest({
    meta: { client: u("나다움 <브랜드> & 리뉴얼"), project: u("Spring Campaign 2026 — 봄"), date: u("2026. 12. 18"), subtitle: o.subtitle ? u(o.subtitle) : null },
    brand: { primary: "#0B3D91", accent: "#E4572E", scene_fit: o.sceneFit ?? null, logo: o.logo === false ? null : ref(9), logo_on_dark: o.logo === false ? null : ref(8) },
    brief: { background: [u("배경")], objectives: [u("목표")], target: [u("대상")], key_points: [u("지킬 것")] },
    concepts: [
      {
        id: "A",
        plannedSceneNos: [1, 12],
        images: [{ ...ref(1), sceneNo: 1 }, { ...ref(2), sceneNo: 12 }],
        captions: [
          { sceneNo: 1, title: u("첫 장면 <열기>"), caption: u("캡션 & 설명") },
          { sceneNo: 12, title: null, caption: u(LONG) },
        ],
        title_en: u("Bloom"),
        title_kr: o.titleKr ? u(o.titleKr) : null,
        tagline: o.tagline ? u(o.tagline) : null,
        project_brief: { key_points: [{ title: u("포인트"), body: u("본문") }] },
        key_concepts: [{ name: u("이름"), body: u("본문") }],
      },
    ],
    closing: o.closing ? { headline: o.closing.headline ? u(o.closing.headline) : null, body: o.closing.body ? u(o.closing.body) : null } : null,
  });
  expect(r.errors).toEqual([]);
  return r;
}

/** 자산 번호별 그림 크기: 1 가로, 2 세로, 8·9 로고(4:1), 10 이상은 네 가지 비율을 돌아가며 */
const sizeOf = (n: number): [number, number] =>
  n === 1 ? [1920, 1080] : n === 2 ? [1080, 1920] : n === 8 || n === 9 ? [400, 100] : ([[1600, 900], [900, 1600], [1200, 1200], [1500, 1000]] as const)[n % 4].slice() as [number, number];
async function load(r: StoryboardImageRef) {
  const n = Number(r.assetId.slice(-2));
  // 씬 1: 가로 1920x1080, 씬 12: 세로 1080x1920, 로고: 400x100(4:1) PNG
  const [w, h] = sizeOf(n);
  const img = sharp({ create: { width: w, height: h, channels: 3, background: { r: n * 20, g: 40, b: 90 } } });
  return { fileName: n >= 8 ? "logo.png" : "a.jpg", bytes: new Uint8Array(await (n >= 8 ? img.png() : img.jpeg()).toBuffer()) };
}

const FOUR = new Set(["cover", "section", "scene", "closing"]);
/** 1차 지원 4종만 남긴 덱(수집·연결·배치·조립을 실제로 다 거친다) */
async function assemble(m: ReturnType<typeof manifest>) {
  const all = buildStoryboardSlides(m);
  const deck: StoryboardSlides = { ...all, slides: all.slides.filter((s) => FOUR.has(s.kind)), slideCount: all.slides.filter((s) => FOUR.has(s.kind)).length };
  const backgrounds = storyboardBackgrounds(deck);
  const images = await collectStoryboardImages(deck, load, { maxTotalBytes: 1e9, backgrounds });
  if (!images.ok) throw new Error(images.message);
  const media = buildStoryboardMedia({ deck, images, backgrounds });
  const theme = storyboardTheme(m.manifest!);
  const warnings: LayoutWarning[] = [];
  const slides = deck.slides.map((s, i) => layoutStoryboardSlide(s, i, theme, media.slides[i], warnings)!);
  const bytes = buildStoryboardPptx({ title: "제안서", exportedAt: new Date("2026-12-18T00:00:00Z"), media, slides });
  return { deck, all, backgrounds, media, slides, warnings, bytes, files: unzip(bytes) };
}

function unzip(buf: Uint8Array) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const end = buf.length - 22;
  let p = dv.getUint32(end + 16, true);
  const out = new Map<string, string>();
  for (let i = 0; i < dv.getUint16(end + 10, true); i++) {
    const method = dv.getUint16(p + 10, true);
    const cs = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true);
    const off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nl));
    const ln = dv.getUint16(off + 26, true);
    const raw = buf.subarray(off + 30 + ln, off + 30 + ln + cs);
    if (!name.startsWith("ppt/media/")) out.set(name, new TextDecoder().decode(method ? inflateRawSync(raw) : raw));
    p += 46 + nl;
  }
  return out;
}
/** 슬라이드 XML 의 도형을 순서대로: 이름·상자·글·색·크기·정렬 */
function shapesOf(xml: string) {
  return [...xml.matchAll(/<p:(sp|pic)>(.*?)<\/p:\1>/g)].map(([, kind, body]) => {
    const n = /<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(body)!;
    return {
      kind,
      box: [+n[1], +n[2], +n[3], +n[4]],
      text: [...body.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((x) => x[1]).join("\n"),
      color: /<a:rPr[^>]*>(?:<a:solidFill>)?<a:srgbClr val="([0-9A-F]{6})"/.exec(body)?.[1] ?? /<a:solidFill><a:srgbClr val="([0-9A-F]{6})"/.exec(body)?.[1] ?? null,
      sz: /<a:rPr[^>]* sz="(\d+)"/.exec(body)?.[1] ?? null,
      bold: /<a:rPr[^>]* b="1"/.test(body),
      anchor: /anchor="(\w+)"/.exec(body)?.[1] ?? null,
      crop: /<a:srcRect[^>]*\/>/.exec(body)?.[0] ?? null,
    };
  });
}
const E = (inch: number) => Math.round(inch * 914400);
const bgOf = (xml: string) => /<p:bg><p:bgPr><a:solidFill><a:srgbClr val="([0-9A-F]{6})"/.exec(xml)![1];

describe("원본 계산 이식(build_deck.py 와 같은 값)", () => {
  it("mix·on_dark: 원본 to_hex(int 버림) 결과와 같음", () => {
    expect(mix("#0B3D91", "#ffffff", 0.85)).toBe("DAE1EE");
    expect(mix("#0B3D91", "#ffffff", 0.6)).toBe("9DB1D3");
    expect(mix("#0B3D91", "#ffffff", 0.55)).toBe("91A7CD");
    expect(mix("#0B3D91", "#ffffff", 0.8)).toBe("CED8E9");
    expect(mix("#1C1C1E", "#FFFFFF", 0.55)).toBe("989899");
    expect([onDark("#E4572E"), onDark("#0B3D91"), onDark("#FFD400")]).toEqual(["F0A28C", "7894C2", "FFD400"]);
  });
  it("est_lines: 한글·영문·긴 글 줄 수가 원본과 같음", () => {
    expect(estLines("나다움 브랜드 리뉴얼 캠페인", 48, 11.933)).toBe(1);
    expect(estLines("Spring Campaign 2026 — 봄", 28, 11.933)).toBe(1);
    expect(estLines(LONG, 13, 5.833)).toBe(6);
    expect(estLines("ABCdef 123 !!", 12, 2.0)).toBe(1);
  });
  it("est_lines 회귀: 원본 실행 시료(QA v41-estlines-cases) 분류마다 1건 — 이모지·원 숫자·위 첨자·로마 숫자·자모·전각 포함", () => {
    const cases: Array<[string, string, number, number, number]> = [
    ["한글 13pt 1.0in", "\uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00 \uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00", 13, 1.0, 16],
    ["자모 13pt 1.0in", "\u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131 \u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131\u3131", 13, 1.0, 16],
    ["대문자 13pt 1.0in", "A A A A A A A A A A A A A A A A A A A A A A A A A A A A A A AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", 13, 1.0, 10],
    ["소문자 13pt 1.0in", "a a a a a a a a a a a a a a a a a a a a a a a a a a a a a a aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", 13, 1.0, 10],
    ["숫자 13pt 1.0in", "7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7777777777777777777777777777777777777777", 13, 1.0, 10],
    ["구두점 13pt 1.0in", ". . . . . . . . . . . . . . . . . . . . . . . . . . . . . . ........................................", 13, 1.0, 8],
    ["가운뎃점 13pt 1.0in", "\u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7 \u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7", 13, 1.0, 8],
    ["긴 줄표 13pt 1.0in", "\u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014 \u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014", 13, 1.0, 8],
    ["말줄임 13pt 1.0in", "\u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026 \u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026\u2026", 13, 1.0, 8],
    ["전각 느낌표 13pt 1.0in", "\uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01 \uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01\uff01", 13, 1.0, 16],
    ["반각 가나 13pt 1.0in", "\uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71 \uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71\uff71", 13, 1.0, 10],
    ["히라가나 13pt 1.0in", "\u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042 \u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042\u3042", 13, 1.0, 16],
    ["한자 13pt 1.0in", "\u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22 \u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22\u6f22", 13, 1.0, 16],
    ["전각 공백 13pt 1.0in", "\u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000 \u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000\u3000", 13, 1.0, 1],
    ["원 숫자 13pt 1.0in", "\u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460 \u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460\u2460", 13, 1.0, 10],
    ["위 첨자 2 13pt 1.0in", "\u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2 \u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2\u00b2", 13, 1.0, 10],
    ["이모지 1F600 13pt 1.0in", "\ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00 \ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00", 13, 1.0, 16],
    ["이모지 1F680 13pt 1.0in", "\ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80 \ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80\ud83d\ude80", 13, 1.0, 16],
    ["이모지 2705 13pt 1.0in", "\u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705 \u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705\u2705", 13, 1.0, 16],
    ["이모지 2B50 13pt 1.0in", "\u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50 \u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50\u2b50", 13, 1.0, 16],
    ["하트 2764 13pt 1.0in", "\u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764 \u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764\u2764", 13, 1.0, 8],
    ["이모지 1F44D 13pt 1.0in", "\ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d \ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d\ud83d\udc4d", 13, 1.0, 16],
    ["이모지 1F3AC 13pt 1.0in", "\ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac \ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac\ud83c\udfac", 13, 1.0, 16],
    ["저작권 13pt 1.0in", "\u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9 \u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9\u00a9", 13, 1.0, 8],
    ["유로 13pt 1.0in", "\u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac \u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac\u20ac", 13, 1.0, 8],
    ["로마 숫자 13pt 1.0in", "\u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b \u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b\u216b", 13, 1.0, 10],
    ["악센트 13pt 1.0in", "\u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9 \u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9\u00e9", 13, 1.0, 10],
    ["에스체트 13pt 1.0in", "\u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df \u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df\u00df", 13, 1.0, 10],
    ["혼합 '스토리보드 제안서의' 13pt 5.833in", "\uc2a4\ud1a0\ub9ac\ubcf4\ub4dc \uc81c\uc548\uc11c\uc758 \uae34 \ubb38\uc7a5 \uc608\uc2dc\uc785\ub2c8\ub2e4 \uc2a4\ud1a0\ub9ac\ubcf4\ub4dc \uc81c\uc548\uc11c\uc758 \uae34 \ubb38\uc7a5 \uc608\uc2dc\uc785\ub2c8\ub2e4 \uc2a4\ud1a0\ub9ac\ubcf4\ub4dc \uc81c\uc548\uc11c\uc758 \uae34 \ubb38\uc7a5 \uc608\uc2dc\uc785\ub2c8\ub2e4 \uc2a4\ud1a0\ub9ac\ubcf4\ub4dc \uc81c\uc548\uc11c\uc758 \uae34 \ubb38\uc7a5 \uc608\uc2dc\uc785\ub2c8\ub2e4 ", 13, 5.833, 3],
    ["혼합 'AI VIDEO K' 13pt 5.833in", "AI VIDEO KEY VISUAL \u2014 \ubd04 \ucea0\ud398\uc778 2026 \u00b7 \ub098\ub2e4\uc6c0", 13, 5.833, 1],
    ["혼합 '줄1\\n줄2\\n\\n줄4' 13pt 5.833in", "\uc9041\n\uc9042\n\n\uc9044", 13, 5.833, 4],
    ["혼합 '가가가가가가가가가가' 13pt 5.833in", "\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00\uac00", 13, 5.833, 7],
    ["혼합 'Supercalif' 13pt 5.833in", "Supercalifragilisticexpialidocious Supercalifragilisticexpialidocious Supercalifragilisticexpialidocious Supercalifragilisticexpialidocious Supercalifragilisticexpialidocious Supercalifragilisticexpialidocious ", 13, 5.833, 6],
    ["혼합 '\\t탭\\t과 공백  두' 13pt 5.833in", "\t\ud0ed\t\uacfc \uacf5\ubc31  \ub450 \uce78", 13, 5.833, 1],
    ["혼합 '🎬 씬 #01 — ' 13pt 5.833in", "\ud83c\udfac \uc52c #01 \u2014 \uc0c8\ubcbd \ubc14\ub2e4 \ud83c\udf0a \uc704\ub85c \ud574\uac00 \ub5a0\uc624\ub978\ub2e4 \u2728", 13, 5.833, 1],
    ];
    for (const [name, text, pt, bw, lines] of cases) expect(estLines(text, pt, bw), name).toBe(lines);
  });
  it("글자 폭: 원본 _char_w 판정(넓은 글자·isdigit·isupper·isalpha·공백)", () => {
    const w = (s: string) => charW(s);
    expect([w(" "), w("가"), w("ㄱ"), w("✅"), w("⭐"), w("🚀"), w("Ａ")]).toEqual([0.3, 1, 1, 1, 1, 1, 1]);
    expect([w("7"), w("①"), w("²"), w("Ⅻ"), w("A"), w("Ⓐ")]).toEqual([0.6, 0.6, 0.6, 0.6, 0.6, 0.6]);
    expect([w("a"), w("é"), w("ǅ"), w("!"), w("\u00A0"), w("\t")]).toEqual([0.55, 0.55, 0.55, 0.4, 0.4, 0.4]);
    // 공백 판정은 str.isspace: NBSP·전각 공백도 어절을 끊는다
    expect(estLines("가\u00A0가", 72, 1.5)).toBe(estLines("가 가", 72, 1.5));
    // 파이썬 isspace 와 JS \s 가 다른 글자(원본 계산값): U+0085·U+001C 는 끊고, U+FEFF 는 안 끊는다
    for (const [sep, lines] of [["\u0085", 3], ["\u001C", 3], ["\uFEFF", 2], [" ", 3]] as const) expect(estLines(`가${sep}가${sep}가`, 72, 2.2 / 0.96), JSON.stringify(sep)).toBe(lines);
  });
  it("배경: 원본 new_slide(dark) 와 같게 표지·섹션·키 컨셉·마무리만 어두움", () => {
    const all = buildStoryboardSlides(manifest());
    expect(all.slides.map((s, i) => `${s.kind}:${storyboardBackgrounds(all)[i]}`)).toEqual([
      "cover:dark", "brief:light", "section:dark", "projectBrief:light", "keyConcept:dark", "scene:light", "scene:light", "summary:light", "closing:dark",
    ]);
  });
});

describe("표지·섹션·씬·마무리 배치(원본 좌표·색·문구·로고)", () => {
  it("실제 조립: 좌표·색·크기·굵기·정렬·배경·로고·원문 그대로, 씬에는 로고 없음", async () => {
    const m = manifest({ titleKr: "피어나는 봄", tagline: "봄을 여는 한 장면", closing: { body: "다음 단계 안내" } });
    const { deck, files, warnings } = await assemble(m);
    expect(deck.slides.map((s) => s.kind)).toEqual(["cover", "section", "scene", "scene", "closing"]);
    const xml = (i: number) => files.get(`ppt/slides/slide${i + 1}.xml`)!;

    // 표지(s_cover)
    expect(bgOf(xml(0))).toBe("0B3D91");
    const cover = shapesOf(xml(0));
    expect(cover.map((s) => [s.text, s.box, s.color, s.sz, s.bold, s.anchor])).toEqual([
      ["나다움 &lt;브랜드&gt; &amp; 리뉴얼", [E(0.7), E(2.3), E(11.933), E(1.4)], "FFFFFF", "4800", true, "b"],
      ["Spring Campaign 2026 — 봄", [E(0.7), E(3.85), E(11.933), E(0.8)], "DAE1EE", "2800", false, "t"],
      ["AI VIDEO KEY VISUAL", [E(0.7), E(4.75), E(11.933), E(0.4)], "F0A28C", "1400", true, "t"],
      ["2026. 12. 18", [E(0.7), E(6.6), E(11.933), E(0.4)], "9DB1D3", "1200", false, "t"],
      ["", [E(13.333 - 0.7 - 1.6), E(7.5 - 0.35 - 0.4), E(1.6), E(0.4)], null, null, false, null],
    ]);
    expect(cover[4].kind).toBe("pic");

    // 원본 set_run_font·tracking·MSO_AUTO_SIZE.NONE: 모든 글 상자에 브랜드 글꼴(기본 Pretendard)·자동 크기 끔, 부제 자간 200
    for (let i = 0; i < 5; i++) {
      const x = xml(i);
      expect(x.match(/<a:latin typeface="([^"]+)"\/>/g)!.every((f) => f === '<a:latin typeface="Pretendard"/>'), `slide${i + 1} 글꼴`).toBe(true);
      expect(x).not.toContain("맑은 고딕");
      expect(x).not.toContain("normAutofit");
    }
    expect(xml(0)).toMatch(/spc="200" dirty="0">.*?<a:t>AI VIDEO KEY VISUAL<\/a:t>/);
    expect(xml(2)).toMatch(/spc="150" dirty="0">.*?<a:t>A\. BLOOM<\/a:t>/);
    expect([...xml(0).matchAll(/spc="/g)]).toHaveLength(1);

    // 섹션(s_section)
    expect(bgOf(xml(1))).toBe("0B3D91");
    expect(shapesOf(xml(1)).map((s) => [s.text, s.box[1], s.color, s.sz])).toEqual([
      ["A. Bloom", E(4.1), "FFFFFF", "4400"],
      ["피어나는 봄", E(5.4), "CED8E9", "2000"],
      ["봄을 여는 한 장면", E(6.6), "91A7CD", "1200"],
      ["", E(6.75), null, null],
    ]);

    // 씬(s_scene): eyebrow 대문자 accent, SCENE #01, 제목 muted, 캡션 가운데, ink 바탕 + contain 그림, 로고 없음
    expect(bgOf(xml(2))).toBe("FFFFFF");
    const s1 = shapesOf(xml(2));
    expect(s1.map((s) => [s.kind, s.text, s.color, s.sz])).toEqual([
      ["sp", "A. BLOOM", "E4572E", "1100"],
      ["sp", "SCENE #01", "1C1C1E", "2400"],
      ["sp", "첫 장면 &lt;열기&gt;", "989899", "1200"],
      ["sp", "캡션 &amp; 설명", "1C1C1E", "1300"],
      ["sp", "", "1C1C1E", null],
      ["pic", "", null, null],
    ]);
    expect(s1[3].box).toEqual([E(6.8), E(0.22), E(13.333 - 6.8 - 0.7), E(1.05)]);
    expect(s1[3].anchor).toBe("ctr");
    expect(s1[4].box).toEqual([0, E(1.35), E(13.333), E(7.5 - 1.35)]);
    expect(s1[5].crop).toBeNull(); // 기본 scene_fit contain
    const ratio = s1[5].box[2] / s1[5].box[3];
    expect(Math.abs(ratio - 16 / 9)).toBeLessThan(1e-4);
    expect(files.get("ppt/slides/_rels/slide3.xml.rels")!.match(/\/image"/g)).toHaveLength(1);

    // 씬 12: 번호 두 자리, 제목 없음, 긴 캡션은 12pt 까지만 줄이고 경고
    const s12 = shapesOf(xml(3));
    expect(s12[1].text).toBe("SCENE #12");
    expect(s12.length).toBe(5);
    expect(s12[2].sz).toBe("1200");
    // 긴 글은 줄여 쓰지 않고 확정 원문 그대로(잘림 없음)
    const cap = (deck.slides[3] as { caption: string }).caption;
    expect(cap.length).toBeGreaterThanOrEqual(LONG.trim().length);
    expect(s12[2].text).toBe(cap);
    expect(warnings).toEqual([{ slide: 4, message: "A 씬 12 캡션: 글자 크기를 12pt까지 줄여도 박스를 넘칠 수 있습니다 — 문구를 줄이거나 항목을 나눠 주세요" }]);

    // 마무리(s_closing): 기본 제목 Next Step, 본문, 날짜, 어두운 판 로고
    expect(bgOf(xml(4))).toBe("0B3D91");
    expect(shapesOf(xml(4)).map((s) => [s.kind, s.text, s.box[1], s.color, s.sz])).toEqual([
      ["sp", "Next Step", E(2.8), "FFFFFF", "4000"],
      ["sp", "다음 단계 안내", E(4.2), "CED8E9", "1600"],
      ["sp", "2026. 12. 18", E(6.6), "91A7CD", "1200"],
      ["pic", "", E(6.75), null, null],
    ]);
    // 어두운 장 로고는 logo_on_dark(자산 8) 파일
    const darkLogo = files.get("ppt/slides/_rels/slide1.xml.rels")!.match(/media\/image\d+\.png/)![0];
    expect(files.get("ppt/slides/_rels/slide5.xml.rels")).toContain(darkLogo);
  });

  it("scene_fit cover 는 가운데 자르기, 부제·제목 값은 원문 그대로, 로고 없으면 생략", async () => {
    const { files } = await assemble(manifest({ sceneFit: "cover", subtitle: "KEY VISUAL <v2>", closing: { headline: "함께 만들어요" }, logo: false }));
    const pic = shapesOf(files.get("ppt/slides/slide3.xml")!).find((s) => s.kind === "pic")!;
    expect(pic.box).toEqual([0, E(1.35), E(13.333), E(6.15)]);
    expect(pic.crop).toMatch(/^<a:srcRect t="\d+" b="\d+"\/>$/);
    const portrait = shapesOf(files.get("ppt/slides/slide4.xml")!).find((s) => s.kind === "pic")!;
    expect(portrait.crop).toMatch(/^<a:srcRect t="\d+" b="\d+"\/>$/);
    expect(shapesOf(files.get("ppt/slides/slide1.xml")!).map((s) => s.text)).toContain("KEY VISUAL &lt;v2&gt;");
    expect(shapesOf(files.get("ppt/slides/slide5.xml")!)[0].text).toBe("함께 만들어요");
    for (const i of [1, 2, 5]) expect(files.get(`ppt/slides/slide${i}.xml`)).not.toContain("<p:pic>");
  });

  it("그림 없는 media 로 그림 장을 배치하면 거절, 원본과 다르게 한 점은 목록으로 알림, 같은 입력이면 같은 바이트", async () => {
    const m = manifest();
    const all = buildStoryboardSlides(m);
    const theme = storyboardTheme(m.manifest!);
    const empty = { images: [], logo: null, rels: [] };
    expect(() => layoutStoryboardSlide(all.slides.find((s) => s.kind === "scene")!, 5, theme, empty, [])).toThrow(/씬 그림이 없습니다/);
    // 사진 방향(EXIF)과 칸 채우기 잘림 안내가 쉬운 말로 들어 있다
    expect(STORYBOARD_LAYOUT_LIMITS.some((t) => t.includes("방향 정보(EXIF)") && t.includes("바로 세워서"))).toBe(true);
    expect(STORYBOARD_LAYOUT_LIMITS.some((t) => t.includes("칸 채우기(cover)") && t.includes("가장자리가 잘린다"))).toBe(true);
    const a = await assemble(m);
    const b = await assemble(m);
    expect(Buffer.from(a.bytes).equals(Buffer.from(b.bytes))).toBe(true);
  });
});

describe("브랜드 글꼴", () => {
  it("font_kr 만 있으면 영문도 같은 글꼴, font_en 이 있으면 영문만 그 글꼴", () => {
    const base = manifest().manifest!;
    expect(storyboardTheme(base).font).toEqual({ latin: "Pretendard", ea: "Pretendard" });
    expect(storyboardTheme({ ...base, brand: { ...base.brand, fontKr: "Noto Sans KR" } }).font).toEqual({ latin: "Noto Sans KR", ea: "Noto Sans KR" });
    expect(storyboardTheme({ ...base, brand: { ...base.brand, fontKr: "Noto Sans KR", fontEn: "Inter" } }).font).toEqual({ latin: "Inter", ea: "Noto Sans KR" });
  });
});

/** 10종 전체: 프로젝트 브리프(소개·색 견본)·무드보드·키 컨셉 3개·스토리라인(그림 없는 단계)·씬 N·요약 */
/** scenes: 컨셉별 씬 수(숫자 하나면 컨셉 A 하나). 컨셉 k 의 씬 그림은 자산 20+100k+번호 */
function fullManifest(scenes: number | number[]) {
  const counts = typeof scenes === "number" ? [scenes] : scenes;
  const r = validateStoryboardManifest({
    meta: { client: u("나다움"), project: u("봄 캠페인"), date: u("2026. 12. 18") },
    brand: { primary: "#0B3D91", accent: "#E4572E", logo: ref(9), logo_on_dark: ref(8) },
    brief: { background: [u("시장 배경"), u("경쟁 상황")], objectives: [u("인지도")], target: [u("20대")], key_points: [u("밝은 톤"), u("짧은 컷")] },
    concepts: counts.map((n, k) => {
      const nos = Array.from({ length: n }, (_, i) => i + 1);
      return {
        id: "ABCDEF"[k],
        plannedSceneNos: nos,
        images: nos.map((no) => ({ ...ref(20 + 100 * k + no), sceneNo: no })),
        captions: nos.map((no) => ({ sceneNo: no, title: u(`장면 ${no}`), caption: u(`캡션 ${no}`) })),
        title_en: u("Bloom"),
        title_kr: u("피어나는 봄"),
        project_brief: { intro: u("봄의 시작을 알리는 캠페인"), palette: ["#FF0000", "#00AA00", "#0000FF"], key_points: [{ title: u("하나"), body: u("본문 하나") }, { title: u("둘"), body: u("본문 둘") }, { title: u("셋"), body: u("본문 셋") }] },
        key_concepts: [{ name: u("빛"), body: u("밝은 빛") }, { name: u("바람"), body: u(LONG) }, { name: u("꽃"), body: u("꽃잎") }],
        moodboard: { caption: u("봄의 색"), images: [ref(10), ref(11), ref(12)] },
        storyline: [{ label: u("도입"), text: u("시작"), image: ref(13) }, { text: u("전개"), image: null }, { text: u("마무리"), image: ref(14) }],
      };
    }),
    closing: { headline: u("감사합니다"), body: u("다음 단계") },
  });
  expect(r.errors).toEqual([]);
  return r;
}
async function assembleAll(m: ReturnType<typeof fullManifest>) {
  const deck = buildStoryboardSlides(m);
  const backgrounds = storyboardBackgrounds(deck);
  const images = await collectStoryboardImages(deck, load, { maxTotalBytes: 1e9, backgrounds });
  if (!images.ok) throw new Error(images.message);
  const media = buildStoryboardMedia({ deck, images, backgrounds });
  const theme = storyboardTheme(m.manifest!);
  const warnings: LayoutWarning[] = [];
  const slides = deck.slides.map((s, i) => layoutStoryboardSlide(s, i, theme, media.slides[i], warnings));
  const bytes = buildStoryboardPptx({ title: "제안서", exportedAt: new Date("2026-12-18T00:00:00Z"), media, slides });
  return { deck, media, warnings, bytes, files: unzip(bytes) };
}

describe("원본 10종 전체 조립", () => {
  it("장 순서·푸터 6종·키 컨셉 어두운 로고·빈 스토리라인 단계·요약 12장씩 나눈 장별 격자·긴 글 경고", async () => {
    const { deck, media, warnings, files } = await assembleAll(fullManifest(13));
    const kinds = deck.slides.map((s) => s.kind);
    expect(kinds).toEqual(["cover", "brief", "section", "projectBrief", "moodboard", "keyConcept", "storyline", ...Array(13).fill("scene"), "summary", "summary", "closing"]);
    const xml = (i: number) => files.get(`ppt/slides/slide${i + 1}.xml`)!;
    const at = (k: string, n = 0) => kinds.map((x, i) => (x === k ? i : -1)).filter((i) => i >= 0)[n];

    // 푸터: 브리프·프로젝트 브리프·무드보드·키 컨셉·스토리라인·요약에만(원본 footer 호출 장)
    const FOOT = "나다움  ·  봄 캠페인";
    kinds.forEach((k, i) => expect(xml(i).includes(FOOT), `${i + 1} ${k}`).toBe(["brief", "projectBrief", "moodboard", "keyConcept", "storyline", "summary"].includes(k)));
    const foot = shapesOf(xml(at("brief"))).find((s) => s.text === FOOT)!;
    expect([foot.box, foot.color, foot.sz]).toEqual([[E(0.7), E(7.05), E(8), E(0.25)], mix("#FFFFFF", "#1C1C1E", 0.5), "1000"]);
    expect(shapesOf(xml(at("keyConcept"))).find((s) => s.text === FOOT)!.color).toBe(mix("#0B3D91", "#ffffff", 0.55));

    // 로고: 씬 외 모든 장, 키 컨셉은 어두운 판(표지와 같은 파일), 브리프는 밝은 판
    const logoFile = (i: number) => files.get(`ppt/slides/_rels/slide${i + 1}.xml.rels`)!.match(/media\/image\d+\.png/g) ?? [];
    expect(logoFile(at("keyConcept"))).toEqual(logoFile(0));
    expect(logoFile(at("brief"))).not.toEqual(logoFile(0));
    for (let n = 0; n < 13; n++) expect(media.slides[at("scene", n)].logo, `씬 ${n + 1}`).toBeNull();

    // 브리프: 4줄 구분선(line 색)·라벨·• 항목
    const brief = shapesOf(xml(at("brief")));
    expect(brief.filter((s) => s.kind === "sp" && s.text === "" && s.color === mix("#1C1C1E", "#FFFFFF", 0.82)).map((s) => s.box[1])).toEqual([2.2, 3.32, 4.44, 5.56].map(E));
    expect(brief.map((s) => s.text)).toEqual(expect.arrayContaining(["BRIEF", "봄 캠페인 프로젝트 브리프", "Background", "Key Point", "•  시장 배경\n•  경쟁 상황"]));

    // 프로젝트 브리프: 색 견본 3개(테두리), 둥근 카드 3개
    const pbXml = xml(at("projectBrief"));
    expect(pbXml.match(/<a:ln w="9525">/g)).toHaveLength(3);
    expect(pbXml.match(/prst="roundRect"/g)).toHaveLength(3);
    expect(shapesOf(pbXml).map((s) => s.text)).toEqual(expect.arrayContaining(["A. BLOOM", "PROJECT\nBRIEF", "봄의 시작을 알리는 캠페인", "01", "02", "03", "하나", "본문 셋"]));

    // 스토리라인: 그림 2장(빈 단계 건너뜀), 라벨 기본값 02·03, 글 위치는 단계마다 그대로
    const st = shapesOf(xml(at("storyline")));
    expect(st.filter((s) => s.kind === "pic")).toHaveLength(2 + 1); // 그림 2 + 로고
    expect(st.filter((s) => ["도입", "02", "03"].includes(s.text)).map((s) => s.box[1])).toEqual([E(5.55), E(5.55), E(5.55)]);
    expect(media.slides[at("storyline")].images.map((p) => p !== null)).toEqual([true, false, true]);

    // 요약: 13씬 → 12 + 1, 장마다 격자를 다시 계산, 칸은 영역 안
    const pics = (i: number) => shapesOf(xml(i)).filter((s) => s.kind === "pic" && s.box[3] > E(0.5));
    expect([pics(at("summary", 0)).length, pics(at("summary", 1)).length]).toEqual([12, 1]);
    for (const n of [0, 1]) {
      for (const p of pics(at("summary", n))) {
        expect(p.box[0]).toBeGreaterThanOrEqual(E(4.5) - 2);
        expect(p.box[0] + p.box[2]).toBeLessThanOrEqual(E(13.333 - 0.7) + 2);
        expect(p.box[1] + p.box[3]).toBeLessThanOrEqual(E(0.6 + 7.5 - 1.7) + 2);
        expect(p.crop === null || /srcRect/.test(p.crop)).toBe(true);
      }
      expect(shapesOf(xml(at("summary", n))).map((s) => s.text)).toEqual(expect.arrayContaining([`SUMMARY ${n + 1}/2`, "피어나는 봄"]));
    }

    // 긴 글 경고(키 컨셉 2번 본문), 글은 그대로
    expect(warnings.map((w) => w.message)).toContain("A 키 컨셉 2번 본문: 글자 크기를 12pt까지 줄여도 박스를 넘칠 수 있습니다 — 문구를 줄이거나 항목을 나눠 주세요");
    expect(xml(at("keyConcept"))).toContain(LONG.trim().slice(0, 20));
  });

  it("격자: 원본 grid_layout·median_aspect 와 같은 계산", () => {
    // 원본 grid_layout 실행값(소수 9자리 반올림)
    const g = (n: number, gap: number, asp: number) => gridLayout(n, 4.5, 0.6, 13.333 - 4.5 - 0.7, 7.5 - 1.7, gap, asp).map((c) => c.map((v) => Math.round(v * 1e9) / 1e9));
    expect(g(3, 0.14, 1.5)).toEqual([[4.5, 0.765666667, 3.9965, 2.664333333], [8.6365, 0.765666667, 3.9965, 2.664333333], [4.5, 3.57, 3.9965, 2.664333333]]);
    expect(g(1, 0.12, 16 / 9)).toEqual([[4.5, 1.21259375, 8.133, 4.5748125]]);
    expect(g(5, 0.12, 1)).toEqual([[4.5, 0.809, 2.631, 2.631], [7.251, 0.809, 2.631, 2.631], [10.002, 0.809, 2.631, 2.631], [4.5, 3.56, 2.631, 2.631], [7.251, 3.56, 2.631, 2.631]]);
    const twelve = g(12, 0.12, 16 / 9);
    expect([twelve[0], twelve[11]]).toEqual([[4.819833333, 0.6, 2.417777778, 1.36], [9.895388889, 5.04, 2.417777778, 1.36]]);
    expect(medianAspect([{ width: 1600, height: 900 }, { width: 900, height: 1600 }, { width: 1200, height: 1200 }], 1.5)).toBe(1);
    expect(medianAspect([{ width: 4000, height: 1000 }], 1.5)).toBe(16 / 9);
    expect(medianAspect([null], 1.5)).toBe(1.5);
  });

  it("같은 입력이면 같은 바이트", async () => {
    const a = await assembleAll(fullManifest(3));
    const b = await assembleAll(fullManifest(3));
    expect(Buffer.from(a.bytes).equals(Buffer.from(b.bytes))).toBe(true);
  });
});

describe("나뉜 요약 장 순서 표시", () => {
  const titles = async (scenes: number | number[]) => {
    const { deck, files } = await assembleAll(fullManifest(scenes));
    return deck.slides.flatMap((s, i) => (s.kind === "summary" ? [`${s.conceptId}:${shapesOf(files.get(`ppt/slides/slide${i + 1}.xml`)!)[1].text}`] : []));
  };
  it("12장은 원본 그대로 SUMMARY, 13장은 1/2·2/2, 25장은 1/3~3/3", async () => {
    expect(await titles(12)).toEqual(["A:SUMMARY"]);
    expect(await titles(13)).toEqual(["A:SUMMARY 1/2", "A:SUMMARY 2/2"]);
    expect(await titles(25)).toEqual(["A:SUMMARY 1/3", "A:SUMMARY 2/3", "A:SUMMARY 3/3"]);
  });
  it("컨셉마다 1부터 다시 센다, 한 장뿐인 컨셉은 SUMMARY", async () => {
    expect(await titles([13, 3, 25])).toEqual(["A:SUMMARY 1/2", "A:SUMMARY 2/2", "B:SUMMARY", "C:SUMMARY 1/3", "C:SUMMARY 2/3", "C:SUMMARY 3/3"]);
  });
  it("제목 상자 겹침 없음: 가장 긴 두 자리 표시도 한 줄, 상자 아래(1.85in)가 국문 제목(1.9in)보다 위", async () => {
    // 장 수 상한 200 → 요약은 최대 두 자리
    expect(estLines(summaryTitle({ part: 99, parts: 99 }), 28, 3.6)).toBe(1);
    expect((28 * 1.2) / 72).toBeLessThanOrEqual(0.9); // 한 줄 높이(원본 est_height)가 상자 높이 안
    const { deck, files } = await assembleAll(fullManifest(25));
    const i = deck.slides.findIndex((s) => s.kind === "summary");
    const [title, kr] = shapesOf(files.get(`ppt/slides/slide${i + 1}.xml`)!).slice(1, 3);
    expect([title.text, kr.text]).toEqual(["SUMMARY 1/3", "피어나는 봄"]);
    expect(title.box[1] + title.box[3]).toBeLessThanOrEqual(kr.box[1]);
    expect(title.sz).toBe("2800");
  });
});
