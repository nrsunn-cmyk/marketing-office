import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { validateStoryboardManifest, type StoryboardImageRef } from "@/features/agency-video/storyboard-manifest";
import { buildStoryboardSlides, type StoryboardSlide } from "@/features/agency-video/storyboard-slides";
import type { PptxImage } from "./pptx";
import { buildStoryboardMedia, type SlideBackground } from "./storyboard-media";
import { zip } from "./zip";

vi.mock("server-only", () => ({}));
const { collectStoryboardImages } = await import("@/features/agency-video/storyboard-images");

/** AGENCY-P3-STORYBOARD-MEDIA-01: 검사기 → 슬라이드 변환 → 실제 수집기(sharp 실제 파일) → media 연결 → 기존 zip */
const C = { confirmedBy: "11111111-2222-4333-8444-555555555555", confirmedAt: "2026-12-18T10:00:00+09:00" };
const u = (s: string) => ({ origin: "user" as const, text: s, original: s });
const id = (n: number) => `aaaaaaaa-bbbb-4ccc-8ddd-${String(n).padStart(12, "0")}`;
const ref = (n: number, versionNo = 1) => ({ assetId: id(n), versionNo, confirmation: C });

type ConceptSpec = { id: string; scenes: Array<[number, number]>; moodboard?: Array<[number, number?]>; storyline?: Array<[number, number?] | null> };
function deck(concepts: ConceptSpec[], logo?: { light?: number; dark?: number }) {
  const r = validateStoryboardManifest({
    meta: { client: u("나다움"), project: u("봄"), date: u("2026-12-18") },
    brand: { primary: "#000000", accent: "#FFFFFF", logo: logo?.light ? ref(logo.light) : null, logo_on_dark: logo?.dark ? ref(logo.dark) : null },
    brief: { background: [u("배경")], objectives: [u("목표")], target: [u("대상")], key_points: [u("지킬 것")] },
    concepts: concepts.map((c) => ({
      id: c.id,
      plannedSceneNos: c.scenes.map(([no]) => no),
      images: c.scenes.map(([no, n]) => ({ ...ref(n), sceneNo: no })),
      captions: c.scenes.map(([no]) => ({ sceneNo: no, title: u(`씬 ${no}`), caption: u(`캡션 ${no}`) })),
      title_en: u(`Concept ${c.id}`),
      project_brief: { key_points: [{ title: u("포인트"), body: u("본문") }] },
      key_concepts: [{ name: u("이름"), body: u("본문") }],
      moodboard: c.moodboard ? { images: c.moodboard.map(([n, v]) => ref(n, v)) } : null,
      storyline: c.storyline?.map((x, i) => ({ text: u(`단계 ${i + 1}`), image: x ? ref(...x) : null })),
    })),
  });
  expect(r.errors).toEqual([]);
  return buildStoryboardSlides(r);
}

const cache = new Map<string, Uint8Array>();
async function load(r: StoryboardImageRef) {
  const key = `${r.assetId}@${r.versionNo}`;
  if (!cache.has(key)) {
    const seed = Number(r.assetId.slice(-4)) * 7 + r.versionNo;
    cache.set(key, new Uint8Array(await sharp({ create: { width: 1200, height: 800, channels: 3, background: { r: seed % 256, g: (seed * 3) % 256, b: 90 } } }).png().toBuffer()));
  }
  return { fileName: "a.png", bytes: cache.get(key)! };
}

const DARK = new Set<StoryboardSlide["kind"]>(["cover", "section", "keyConcept", "closing"]);
const bgOf = (d: ReturnType<typeof deck>): SlideBackground[] => d.slides.map((s) => (DARK.has(s.kind) ? "dark" : "light"));

async function collected(d: ReturnType<typeof deck>) {
  const r = await collectStoryboardImages(d, load, { maxTotalBytes: 1_000_000_000 });
  if (!r.ok) throw new Error(r.message);
  return r;
}

/** 중앙 디렉터리에서 이름·방식만 읽는다 */
function zipNames(buf: Uint8Array): Array<[string, number]> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const eocd = buf.length - 22;
  let p = dv.getUint32(eocd + 16, true);
  const out: Array<[string, number]> = [];
  for (let i = 0; i < dv.getUint16(eocd + 10, true); i++) {
    const nlen = dv.getUint16(p + 28, true);
    out.push([new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nlen)), dv.getUint16(p + 10, true)]);
    p += 46 + nlen;
  }
  return out;
}
const relsXml = (rels: Array<[string, string, string]>) =>
  `<Relationships>${rels.map(([i, t, target]) => `<Relationship Id="${i}" Type="${t}" Target="${target}"/>`).join("")}</Relationships>`;
const packageOf = (m: ReturnType<typeof buildStoryboardMedia>) =>
  zip([...m.slides.map((s, i) => ({ name: `ppt/slides/_rels/slide${i + 1}.xml.rels`, data: relsXml(s.rels) })), ...m.media]);
const at = (d: ReturnType<typeof deck>, kind: string, n = 0) => d.slides.map((s, i) => (s.kind === kind ? i : -1)).filter((i) => i >= 0)[n];

describe("buildStoryboardMedia", () => {
  it("실제 수집 결과: 쓴 그림만 한 번씩 등록, 장마다 rId3부터, 씬엔 로고 없음, 빈 자리 유지, 기존 zip 과 연결", async () => {
    const d = deck([{ id: "A", scenes: [[1, 1], [2, 2]], moodboard: [[3], [1]], storyline: [[1, 2], null, [5]] }], { light: 9, dark: 8 });
    const m = buildStoryboardMedia({ deck: d, images: await collected(d), backgrounds: bgOf(d) });

    // 처음 쓴 순서: 표지 로고(어두움 8) → 브리프 로고(밝음 9) → 무드보드 3·1 → 스토리라인 1v2·5 → 씬 2
    expect(m.media.map((x) => x.name)).toEqual(["ppt/media/image1.png", "ppt/media/image2.png", "ppt/media/image3.png", "ppt/media/image4.png", "ppt/media/image5.png", "ppt/media/image6.png", "ppt/media/image7.png"]);
    expect(m.contentTypes).toEqual([{ extension: "png", contentType: "image/png" }]);

    const scene1 = m.slides[at(d, "scene", 0)];
    expect(scene1.logo).toBeNull();
    expect(scene1.rels).toEqual([["rId3", "image", "../media/image4.png"]]);
    const mood = m.slides[at(d, "moodboard")];
    expect(mood.images.map((x) => x!.rId)).toEqual(["rId3", "rId4"]);
    expect(mood.images[1]!.target).toBe(scene1.images[0]!.target);
    expect(mood.logo).toMatchObject({ rId: "rId5", target: "../media/image2.png" });
    const story = m.slides[at(d, "storyline")];
    expect(story.images.map((x) => x?.rId ?? null)).toEqual(["rId3", null, "rId4"]);
    expect(story.images[0]!.target).not.toBe(scene1.images[0]!.target); // 같은 자산 다른 판
    expect(m.slides[0]).toMatchObject({ images: [], logo: { rId: "rId3", target: "../media/image1.png" }, rels: [["rId3", "image", "../media/image1.png"]] });
    // 요약은 씬 그림 재사용 → 같은 파일
    expect(m.slides[at(d, "summary")].images.map((x) => x!.target)).toEqual([scene1.images[0]!.target, m.slides[at(d, "scene", 1)].images[0]!.target]);

    // 기존 zip: 이름 허용·그림은 저장 방식, 모든 관계 대상이 실제 항목, 등록한 그림은 모두 어딘가에서 쓰임
    const pkg = packageOf(m);
    const entries = new Map(zipNames(pkg));
    for (const x of m.media) expect(entries.get(x.name), x.name).toBe(0);
    const targets = new Set(m.slides.flatMap((s) => s.rels.map(([, , t]) => `ppt/${t.slice(3)}`)));
    for (const t of targets) expect(entries.has(t), t).toBe(true);
    expect([...targets].sort()).toEqual(m.media.map((x) => x.name).sort());
    // 장 안 관계 id 중복 없음, 이미지·로고의 rId 는 모두 rels 에 있음
    for (const s of m.slides) {
      expect(new Set(s.rels.map(([r]) => r)).size).toBe(s.rels.length);
      for (const p of [...s.images, s.logo]) if (p) expect(s.rels).toContainEqual([p.rId, "image", p.target]);
    }

    // 결정성: 같은 입력이면 같은 zip 바이트
    const again = buildStoryboardMedia({ deck: d, images: await collected(d), backgrounds: bgOf(d) });
    expect(Buffer.from(packageOf(again)).equals(Buffer.from(pkg))).toBe(true);
  });

  it("로고: 고른 배경 판이 없으면 생략, 안 쓴 판은 등록 안 함", async () => {
    const d = deck([{ id: "A", scenes: [[1, 1]] }], { light: 9, dark: 8 });
    const images = await collected(d);
    const allLight = buildStoryboardMedia({ deck: d, images, backgrounds: d.slides.map(() => "light") });
    expect(allLight.media.map((x) => x.data)).not.toContain(images.logo.dark!.bytes);
    expect(allLight.media).toHaveLength(2);

    const noDark = buildStoryboardMedia({ deck: d, images: { ...images, logo: { light: images.logo.light, dark: null } }, backgrounds: bgOf(d) });
    expect(noDark.slides[0].logo).toBeNull();
    expect(noDark.slides[0].rels).toEqual([]);
    expect(noDark.slides[1].logo).not.toBeNull();

    const none = deck([{ id: "A", scenes: [[1, 1]] }]);
    const m = buildStoryboardMedia({ deck: none, images: await collected(none), backgrounds: bgOf(none) });
    expect(m.slides.every((s) => s.logo === null)).toBe(true);
    expect(m.media).toHaveLength(1);
  });

  it("장 수·자리 수·빈 자리 위치·배경 값이 맞지 않으면 거절", async () => {
    const d = deck([{ id: "A", scenes: [[1, 1]], storyline: [[5], null] }], { light: 9 });
    const images = await collected(d);
    const bg = bgOf(d);
    const s = at(d, "storyline");
    const img = images.slideImages[at(d, "scene")][0]!;
    const withSlide = (k: number, v: Array<PptxImage | null>) => images.slideImages.map((x, i) => (i === k ? v : x));
    const cases: Array<[string, Parameters<typeof buildStoryboardMedia>[0], RegExp]> = [
      ["장 수", { deck: d, images: { ...images, slideImages: images.slideImages.slice(1) }, backgrounds: bg }, /장 수/],
      ["배경 장 수", { deck: d, images, backgrounds: bg.slice(1) }, /배경 목록/],
      ["배경 값", { deck: d, images, backgrounds: bg.map((x, i) => (i === 1 ? ("grey" as SlideBackground) : x)) }, /배경 값/],
      ["자리 수", { deck: d, images: { ...images, slideImages: withSlide(s, [img]) }, backgrounds: bg }, /그림 수/],
      ["빈 자리에 그림", { deck: d, images: { ...images, slideImages: withSlide(s, [img, img]) }, backgrounds: bg }, /비어 있음/],
      ["그림 자리가 빔", { deck: d, images: { ...images, slideImages: withSlide(s, [null, null]) }, backgrounds: bg }, /비어 있음/],
      ["그림 없는 장에 그림", { deck: d, images: { ...images, slideImages: withSlide(0, [img]) }, backgrounds: bg }, /그림 수/],
      ["형식", { deck: d, images: { ...images, slideImages: withSlide(at(d, "scene"), [{ ...img, mime: "image/gif" as "image/png" }]) }, backgrounds: bg }, /형식/],
    ];
    for (const [label, input, re] of cases) expect(() => buildStoryboardMedia(input), label).toThrow(re);
  });

  it("51장(컨셉 3 × 씬 10 + 무드보드·스토리라인)도 장 수 제한 없이 연결", async () => {
    const concepts = ["A", "B", "C"].map((cid, c) => ({ id: cid, scenes: Array.from({ length: 10 }, (_, i) => [i + 1, 100 + c * 10 + i] as [number, number]), moodboard: [[300 + c]] as Array<[number]>, storyline: [[400 + c]] as Array<[number]> }));
    const d = deck(concepts, { light: 9 });
    expect(d.slideCount).toBe(51);
    const m = buildStoryboardMedia({ deck: d, images: await collected(d), backgrounds: bgOf(d) });
    expect(m.slides).toHaveLength(51);
    expect(m.media).toHaveLength(30 + 3 + 3 + 1);
    expect(m.slides.filter((s, i) => d.slides[i].kind === "scene").every((s) => s.logo === null && s.rels.length === 1)).toBe(true);
    const entries = new Map(zipNames(packageOf(m)));
    for (const s of m.slides) for (const [, , t] of s.rels) expect(entries.has(`ppt/${t.slice(3)}`)).toBe(true);
  });
});
