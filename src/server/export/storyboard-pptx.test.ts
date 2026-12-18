import { inflateRawSync } from "node:zlib";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { validateStoryboardManifest, type StoryboardImageRef } from "@/features/agency-video/storyboard-manifest";
import { buildStoryboardSlides, type StoryboardSlide } from "@/features/agency-video/storyboard-slides";
import { buildStoryboardMedia, type SlideBackground } from "./storyboard-media";
import { buildStoryboardPptx, pictureShape, rectShape, textShape, type StoryboardShape } from "./storyboard-pptx";

vi.mock("server-only", () => ({}));
const { collectStoryboardImages } = await import("@/features/agency-video/storyboard-images");

/** AGENCY-P3-STORYBOARD-PPTX-01: 검사기 → 슬라이드 → 실제 수집기(sharp) → media 연결 → 도형 → 전용 조립 → 다시 풀어 확인 */
const C = { confirmedBy: "11111111-2222-4333-8444-555555555555", confirmedAt: "2026-12-18T10:00:00+09:00" };
const u = (s: string) => ({ origin: "user" as const, text: s, original: s });
const id = (n: number) => `aaaaaaaa-bbbb-4ccc-8ddd-${String(n).padStart(12, "0")}`;
const ref = (n: number, versionNo = 1) => ({ assetId: id(n), versionNo, confirmation: C });

type ConceptSpec = { id: string; scenes: Array<[number, number]>; moodboard?: Array<[number, number?]>; storyline?: Array<[number, number?] | null> };
function deck(concepts: ConceptSpec[], logo?: { light?: number; dark?: number }) {
  const r = validateStoryboardManifest({
    meta: { client: u("나다움 <고객> & 회사"), project: u("봄"), date: u("2026-12-18") },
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
    const img = sharp({ create: { width: 1200 + (seed % 5) * 100, height: 800, channels: 3, background: { r: seed % 256, g: (seed * 3) % 256, b: 90 } } });
    cache.set(key, new Uint8Array(await (seed % 2 ? img.png() : img.jpeg()).toBuffer()));
  }
  const bytes = cache.get(key)!;
  return { fileName: bytes[0] === 0x89 ? "a.png" : "a.jpg", bytes };
}

const DARK = new Set<StoryboardSlide["kind"]>(["cover", "section", "keyConcept", "closing"]);
type Deck = ReturnType<typeof deck>;
const bgOf = (d: Deck): SlideBackground[] => d.slides.map((s) => (DARK.has(s.kind) ? "dark" : "light"));

/** 전용 생성기 흉내: 제목 글 + 그림 자리마다 cover 그림 + 로고(contain). 실제 디자인은 다음 단계 */
async function build(d: Deck, notes?: (i: number) => string | null) {
  const backgrounds = bgOf(d);
  const images = await collectStoryboardImages(d, load, { maxTotalBytes: 1_000_000_000, backgrounds });
  if (!images.ok) throw new Error(images.message);
  const media = buildStoryboardMedia({ deck: d, images, backgrounds });
  const slides = d.slides.map((s, i) => {
    const m = media.slides[i];
    const shapes: StoryboardShape[] = [rectShape({ id: 2, box: { x: 0, y: 0, w: 12192000, h: 228600 }, color: "2563EB" })];
    shapes.push(textShape({ id: 3, box: { x: 685800, y: 457200, w: 10820400, h: 914400 }, paras: [{ text: `${s.kind} <&> ${i + 1}`, sz: 2400, color: backgrounds[i] === "dark" ? "FFFFFF" : "111111", bold: true }] }));
    let next = 10;
    for (const [k, p] of m.images.entries()) {
      if (p) shapes.push(pictureShape({ placed: p, id: next++, box: { x: 685800 + k * 2000000, y: 1600000, w: 1900000, h: 1900000 }, fit: "cover" }));
    }
    if (m.logo) shapes.push(pictureShape({ placed: m.logo, id: next++, box: { x: 10500000, y: 6100000, w: 1200000, h: 500000 }, fit: "contain" }));
    return { background: backgrounds[i] === "dark" ? "111111" : "FFFFFF", shapes, notes: notes?.(i) ?? null };
  });
  return { media, slides, bytes: buildStoryboardPptx({ title: "봄 <제안서> & 시안", exportedAt: new Date("2026-12-18T03:04:05Z"), media, slides }) };
}

/** 중앙 디렉터리 기준으로 풀기(method 0/8) */
function unzip(buf: Uint8Array) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const e = buf.length - 22;
  let p = dv.getUint32(e + 16, true);
  const out = new Map<string, { bytes: Uint8Array; text: string; method: number }>();
  const names: string[] = [];
  for (let i = 0; i < dv.getUint16(e + 10, true); i++) {
    const method = dv.getUint16(p + 10, true);
    const cs = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true);
    const off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nl));
    const ln = dv.getUint16(off + 26, true);
    const raw = buf.subarray(off + 30 + ln, off + 30 + ln + cs);
    const bytes = method ? new Uint8Array(inflateRawSync(raw)) : raw;
    out.set(name, { bytes, text: name.startsWith("ppt/media/") ? "" : new TextDecoder("utf-8", { fatal: true }).decode(bytes), method });
    names.push(name);
    p += 46 + nl;
  }
  return { files: out, names };
}

/** shortcut: export.test.ts 의 엄격 검사보다 약한 태그 짝·맨 & 검사, 그쪽 도우미를 공용으로 빼면 그것으로 */
function wellFormed(name: string, xml: string) {
  const body = xml.replace(/^<\?xml[^?]*\?>\s*/, "");
  const stack: string[] = [];
  for (const m of body.matchAll(/<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>|([^<]+)/g)) {
    if (m[5] !== undefined) {
      expect(/&(?!(?:amp|lt|gt|quot|apos|#\d+);)/.test(m[5]), `${name} 맨 &`).toBe(false);
      continue;
    }
    if (m[1]) expect(stack.pop(), `${name} ${m[2]}`).toBe(m[2]);
    else if (!m[4]) stack.push(m[2]);
  }
  expect(stack, name).toEqual([]);
}

/** 패키지 전체 점검: 장 수 셋이 같음, 모든 관계 대상 존재, 콘텐츠 형식, 그림은 무압축·모두 쓰임 */
function inspect(bytes: Uint8Array, n: number) {
  const { files, names } = unzip(bytes);
  expect(names[0]).toBe("[Content_Types].xml");
  for (const [name, f] of files) if (/\.(xml|rels)$/.test(name)) wellFormed(name, f.text);
  const ct = files.get("[Content_Types].xml")!.text;
  const pres = files.get("ppt/presentation.xml")!.text;
  expect([...pres.matchAll(/<p:sldId /g)].length).toBe(n);
  expect(files.get("docProps/app.xml")!.text).toContain(`<Slides>${n}</Slides>`);
  expect(names.filter((x) => /^ppt\/slides\/slide\d+\.xml$/.test(x))).toHaveLength(n);
  for (let i = 1; i <= n; i++) expect(ct).toContain(`<Override PartName="/ppt/slides/slide${i}.xml" `);
  // 모든 관계 대상이 실제 항목
  const used = new Set<string>();
  for (const [name, f] of files) {
    if (!name.endsWith(".rels")) continue;
    const dir = name.replace(/(^|\/)_rels\/[^/]*\.rels$/, "$1");
    for (const [, target] of f.text.matchAll(/Target="([^"]+)"/g)) {
      const parts = (dir + target).split("/");
      const abs: string[] = [];
      for (const x of parts) {
        if (x === "..") abs.pop();
        else abs.push(x);
      }
      const full = abs.join("/");
      expect(files.has(full), `${name} → ${full}`).toBe(true);
      used.add(full);
    }
  }
  const media = names.filter((x) => x.startsWith("ppt/media/"));
  for (const m of media) {
    expect(files.get(m)!.method, m).toBe(0);
    expect(used.has(m), `${m} 안 쓰임`).toBe(true);
  }
  // 쓰인 확장자만 Default, 각 장 도형의 r:embed 는 그 장 관계에 있음
  for (const ext of ["png", "jpeg"]) expect(ct.includes(`<Default Extension="${ext}"`), ext).toBe(media.some((m) => m.endsWith(`.${ext}`)));
  for (let i = 1; i <= n; i++) {
    const xml = files.get(`ppt/slides/slide${i}.xml`)!.text;
    const relIds = new Set([...files.get(`ppt/slides/_rels/slide${i}.xml.rels`)!.text.matchAll(/Id="(rId\d+)"/g)].map((m) => m[1]));
    for (const [, rId] of xml.matchAll(/r:embed="(rId\d+)"/g)) expect(relIds.has(rId), `slide${i} ${rId}`).toBe(true);
    const ids = [...xml.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size, `slide${i} 도형 id 중복`).toBe(ids.length);
  }
  return { files, names, media };
}

describe("buildStoryboardPptx", () => {
  it("실제 수집부터 조립까지: 장 수·관계·콘텐츠 형식·그림 1번씩·사용자 글 이스케이프·메모·결정성", async () => {
    const d = deck([{ id: "A", scenes: [[1, 1], [2, 2]], moodboard: [[3], [1]], storyline: [[1, 2], null, [5]] }], { light: 9, dark: 8 });
    const { media, bytes } = await build(d, (i) => (i === 1 ? "발표 메모 <&>" : i === 2 ? "   " : null));
    const { files, media: names } = inspect(bytes, d.slideCount);
    expect(names).toEqual(media.media.map((m) => m.name).sort((a, b) => a.localeCompare(b, "en", { numeric: true })));
    expect(names.length).toBe(media.media.length);
    // 그림 파일은 처음 쓰는 장 바로 뒤, 바이트 그대로
    for (const m of media.media) expect(Buffer.from(files.get(m.name)!.bytes).equals(Buffer.from(m.data as Uint8Array))).toBe(true);
    // 씬에는 로고 없음: 씬 장 관계는 그림 하나
    const scene = d.slides.findIndex((s) => s.kind === "scene") + 1;
    expect([...files.get(`ppt/slides/_rels/slide${scene}.xml.rels`)!.text.matchAll(/\/image"/g)]).toHaveLength(1);
    // 글·메모는 이스케이프, 메모는 비어 있지 않은 장만
    expect(files.get("ppt/slides/slide1.xml")!.text).toContain("cover &lt;&amp;&gt; 1");
    expect(files.get("docProps/core.xml")!.text).toContain("봄 &lt;제안서&gt; &amp; 시안");
    expect([...files.keys()].filter((x) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(x))).toEqual(["ppt/notesSlides/notesSlide2.xml"]);
    expect(files.get("ppt/notesSlides/notesSlide2.xml")!.text).toContain("발표 메모 &lt;&amp;&gt;");
    expect(files.get("ppt/slides/_rels/slide1.xml.rels")!.text).toContain("slideLayout1.xml");
    expect(files.get("ppt/slides/_rels/slide2.xml.rels")!.text).toContain("slideLayout2.xml");
    // 결정성
    const again = await build(d, (i) => (i === 1 ? "발표 메모 <&>" : i === 2 ? "   " : null));
    expect(Buffer.from(again.bytes).equals(Buffer.from(bytes))).toBe(true);
  });

  it("40장 초과(51장)도 조립, 관계·장 수 일치", async () => {
    const concepts = ["A", "B", "C"].map((cid, c) => ({ id: cid, scenes: Array.from({ length: 10 }, (_, i) => [i + 1, 100 + c * 10 + i] as [number, number]), moodboard: [[300 + c]] as Array<[number]>, storyline: [[400 + c]] as Array<[number]> }));
    const d = deck(concepts, { light: 9 });
    expect(d.slideCount).toBe(51);
    const { bytes, media } = await build(d);
    const { media: names } = inspect(bytes, 51);
    expect(names).toHaveLength(media.media.length);
    expect(names).toHaveLength(37);
  });

  it("사용자 XML 경로 없음·불일치 거절", async () => {
    const d = deck([{ id: "A", scenes: [[1, 1]], storyline: [[5], null] }], { light: 9 });
    const { media, slides } = await build(d);
    const base = { title: "t", exportedAt: new Date(0), media };
    const at = d.slides.findIndex((s) => s.kind === "scene");
    const withShapes = (k: number, shapes: StoryboardShape[]) => slides.map((s, i) => (i === k ? { ...s, shapes } : s));
    const forged = { id: 99, xml: '<p:sp><evil/></p:sp>', picture: null } as StoryboardShape;
    const copied = { ...slides[0].shapes[0] };
    const cases: Array<[string, () => unknown, RegExp]> = [
      ["직접 만든 도형", () => buildStoryboardPptx({ ...base, slides: withShapes(0, [forged]) }), /도형 함수/],
      ["복사한 도형", () => buildStoryboardPptx({ ...base, slides: withShapes(0, [copied as StoryboardShape]) }), /도형 함수/],
      ["id 중복", () => buildStoryboardPptx({ ...base, slides: withShapes(0, [slides[0].shapes[0], rectShape({ id: 2, box: { x: 0, y: 0, w: 1, h: 1 }, color: "000000" })]) }), /겹칩니다/],
      ["그림 관계만 있고 도형 없음", () => buildStoryboardPptx({ ...base, slides: withShapes(at, slides[at].shapes.filter((s) => !s.picture)) }), /맞지 않습니다/],
      ["다른 장 그림 도형", () => buildStoryboardPptx({ ...base, slides: withShapes(0, [...slides[0].shapes, ...slides[at].shapes.filter((s) => s.picture)]) }), /맞지 않습니다|겹칩니다/],
      ["장 수", () => buildStoryboardPptx({ ...base, slides: slides.slice(1) }), /장 수/],
      ["빈 덱", () => buildStoryboardPptx({ ...base, slides: [] }), /범위/],
      ["배경 색", () => buildStoryboardPptx({ ...base, slides: slides.map((s, i) => (i ? s : { ...s, background: 'FFF" x="1' })) }), /색 값/],
      ["시각", () => buildStoryboardPptx({ ...base, exportedAt: new Date(Number.NaN), slides }), /시각/],
      ["글 색", () => textShape({ id: 2, box: { x: 0, y: 0, w: 1, h: 1 }, paras: [{ text: "a", sz: 1200, color: "red" }] }), /색 값/],
      ["글자 크기", () => textShape({ id: 2, box: { x: 0, y: 0, w: 1, h: 1 }, paras: [{ text: "a", sz: 12.5, color: "000000" }] }), /글자 크기/],
      ["정렬", () => textShape({ id: 2, box: { x: 0, y: 0, w: 1, h: 1 }, paras: [], anchor: 'b" x="' as "b" }), /정렬/],
      ["상자", () => rectShape({ id: 2, box: { x: -1, y: 0, w: 1, h: 1 }, color: "000000" }), /상자/],
      ["도형 id", () => rectShape({ id: 1, box: { x: 0, y: 0, w: 1, h: 1 }, color: "000000" }), /id/],
      ...(['A" x="1', "A<b>", "A&B", "", "   ", "\u0001", "x".repeat(65)] as const).map((n): [string, () => unknown, RegExp] => [
        `글꼴 이름 ${JSON.stringify(n)}`,
        () => textShape({ id: 2, box: { x: 0, y: 0, w: 1, h: 1 }, paras: [{ text: "a", sz: 1200, color: "000000", font: { latin: "Pretendard", ea: n } }] }),
        /글꼴 이름/,
      ]),
      ["자간 소수", () => textShape({ id: 2, box: { x: 0, y: 0, w: 1, h: 1 }, paras: [{ text: "a", sz: 1200, color: "000000", spc: 1.5 }] }), /자간/],
      ["자동 크기 값", () => textShape({ id: 2, box: { x: 0, y: 0, w: 1, h: 1 }, paras: [], autofit: "no" as unknown as boolean }), /자동 크기/],
    ];
    for (const [label, fn, re] of cases) expect(fn, label).toThrow(re);

    // 같은 rId 가 다른 그림을 가리키는 도형(관계 덮어쓰기)
    const scenePic = slides[at].shapes.find((s) => s.picture)!;
    const placed = media.slides[at].images[0]!;
    const other = media.media.find((m) => `../${m.name.slice(4)}` !== placed.target)!;
    const clash = pictureShape({ placed: { ...placed, target: `../${other.name.slice(4)}` }, id: 50, box: { x: 0, y: 0, w: 10, h: 10 }, fit: "cover" });
    expect(() => buildStoryboardPptx({ ...base, slides: withShapes(at, [...slides[at].shapes, clash]) }), "rId 대상 충돌").toThrow(/서로 다른 그림/);
    expect(() => buildStoryboardPptx({ ...base, slides: withShapes(at, [clash, ...slides[at].shapes]) }), "rId 대상 충돌(순서 반대)").toThrow(/서로 다른 그림/);

    // 관계 목록의 중복 rId 가 빠진 관계를 가리던 경우: 도형 {rId3, rId4} · 관계 [rId3, rId3]
    const m0 = media.slides[at];
    const extra = pictureShape({ placed: { ...placed, rId: "rId4" }, id: 51, box: { x: 0, y: 0, w: 10, h: 10 }, fit: "cover" });
    const dupMedia = { ...media, slides: media.slides.map((s, i) => (i === at ? { ...s, rels: [m0.rels[0], m0.rels[0]] } : s)) };
    expect(() => buildStoryboardPptx({ ...base, media: dupMedia, slides: withShapes(at, [...slides[at].shapes, extra]) }), "중복 관계 번호").toThrow(/관계 번호가 겹칩니다/);
    expect(scenePic.picture!.rId).toBe("rId3");
  });

  it("같은 장에 같은 그림을 두 번 놓으면 허용, 관계는 하나", async () => {
    const d = deck([{ id: "A", scenes: [[1, 1]] }]);
    const { media, slides } = await build(d);
    const at = d.slides.findIndex((s) => s.kind === "scene");
    const placed = media.slides[at].images[0]!;
    const twice = [...slides[at].shapes, pictureShape({ placed, id: 60, box: { x: 0, y: 0, w: 100, h: 100 }, fit: "contain" })];
    const bytes = buildStoryboardPptx({ title: "t", exportedAt: new Date(0), media, slides: slides.map((s, i) => (i === at ? { ...s, shapes: twice } : s)) });
    const { files } = inspect(bytes, d.slideCount);
    expect([...files.get(`ppt/slides/slide${at + 1}.xml`)!.text.matchAll(/r:embed="rId3"/g)]).toHaveLength(2);
    expect([...files.get(`ppt/slides/_rels/slide${at + 1}.xml.rels`)!.text.matchAll(/Id="rId3"/g)]).toHaveLength(1);
    // 글꼴·자간·자동 크기 끔은 선택: 넣으면 그대로, 안 넣으면 예전 서식
    const styled = textShape({ id: 2, box: { x: 0, y: 0, w: 1, h: 1 }, paras: [{ text: "가", sz: 1200, color: "000000", font: { latin: "Noto Sans", ea: "Noto Sans KR" }, spc: 150 }], autofit: false }).xml;
    expect(styled).toContain(' spc="150" dirty="0">');
    expect(styled).toContain('<a:latin typeface="Noto Sans"/><a:ea typeface="Noto Sans KR"/><a:cs typeface="Noto Sans KR"/>');
    expect(styled).toContain("<a:noAutofit/>");
    const plain = textShape({ id: 2, box: { x: 0, y: 0, w: 1, h: 1 }, paras: [{ text: "가", sz: 1200, color: "000000" }] }).xml;
    expect(plain).toContain('<a:latin typeface="Arial"/><a:ea typeface="맑은 고딕"/>');
    expect(plain).toContain("<a:normAutofit/>");
    expect(plain).not.toContain("spc=");
    // 색 상자 선택: 둥근 모서리(adj 0.06)·0.75pt 테두리, 둘 다 없으면 공용 rect 그대로
    const round = rectShape({ id: 2, box: { x: 0, y: 0, w: 1, h: 1 }, color: "F5F5F5", rounded: true }).xml;
    expect(round).toContain('<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 6000"/></a:avLst></a:prstGeom><a:solidFill><a:srgbClr val="F5F5F5"/></a:solidFill><a:ln><a:noFill/></a:ln>');
    const lined = rectShape({ id: 2, box: { x: 0, y: 0, w: 1, h: 1 }, color: "112233", line: "DDDDDD" }).xml;
    expect(lined).toContain('<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="112233"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="DDDDDD"/></a:solidFill></a:ln>');
    expect(rectShape({ id: 2, box: { x: 0, y: 0, w: 1, h: 1 }, color: "112233", rounded: false }).xml).toBe(rectShape({ id: 2, box: { x: 0, y: 0, w: 1, h: 1 }, color: "112233" }).xml);
    expect(() => rectShape({ id: 2, box: { x: 0, y: 0, w: 1, h: 1 }, color: "112233", line: 'D" x="1' })).toThrow(/색 값/);
    expect(() => rectShape({ id: 2, box: { x: 0, y: 0, w: 1, h: 1 }, color: "112233", rounded: "yes" as unknown as boolean })).toThrow(/둥근/);
    // 만든 도형은 고칠 수 없다
    expect(() => {
      (slides[0].shapes[0] as { xml: string }).xml = "<evil/>";
    }).toThrow();
  });
});
