import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { validateStoryboardManifest, type StoryboardImageRef } from "./storyboard-manifest";
import { buildStoryboardSlides } from "./storyboard-slides";

vi.mock("server-only", () => ({}));
const { collectStoryboardImages } = await import("./storyboard-images");

/** AGENCY-P3-STORYBOARD-IMAGES-01: 검사기·슬라이드 변환을 실제로 거친 덱, sharp 로 만든 실제 파일, 주입 로더 */
const C = { confirmedBy: "11111111-2222-4333-8444-555555555555", confirmedAt: "2026-12-18T10:00:00+09:00" };
const u = (s: string) => ({ origin: "user" as const, text: s, original: s });
const id = (n: number) => `aaaaaaaa-bbbb-4ccc-8ddd-${String(n).padStart(12, "0")}`;
const ref = (n: number, versionNo = 1) => ({ assetId: id(n), versionNo, confirmation: C });

function deck(o: { scenes: Array<[number, number, number?]>; moodboard?: Array<[number, number?]>; storyline?: Array<[number, number?] | null>; logo?: [number, number?]; logoDark?: [number, number?] }) {
  const r = validateStoryboardManifest({
    meta: { client: u("나다움"), project: u("봄"), date: u("2026-12-18") },
    brand: { primary: "#000000", accent: "#FFFFFF", logo: o.logo ? ref(...o.logo) : null, logo_on_dark: o.logoDark ? ref(...o.logoDark) : null },
    brief: { background: [u("배경")], objectives: [u("목표")], target: [u("대상")], key_points: [u("지킬 것")] },
    concepts: [
      {
        id: "A",
        plannedSceneNos: o.scenes.map(([no]) => no),
        images: o.scenes.map(([no, n, v]) => ({ ...ref(n, v), sceneNo: no })),
        captions: o.scenes.map(([no]) => ({ sceneNo: no, title: u(`씬 ${no}`), caption: u(`캡션 ${no}`) })),
        title_en: u("Concept A"),
        project_brief: { key_points: [{ title: u("포인트"), body: u("본문") }] },
        key_concepts: [{ name: u("이름"), body: u("본문") }],
        moodboard: o.moodboard ? { images: o.moodboard.map(([n, v]) => ref(n, v)) } : null,
        storyline: o.storyline?.map((x, i) => ({ text: u(`단계 ${i + 1}`), image: x ? ref(...x) : null })),
      },
    ],
  });
  expect(r.errors).toEqual([]);
  return buildStoryboardSlides(r);
}

const png = async (w: number, h: number, seed: number) => new Uint8Array(await sharp({ create: { width: w, height: h, channels: 3, background: { r: seed % 256, g: 40, b: 90 } } }).png().toBuffer());

/** 자산 판별 파일과 호출 기록. 동시 실행 수도 잰다 */
function loader(files: Record<string, { fileName: string; bytes: Uint8Array } | Error>) {
  const calls: string[] = [];
  let active = 0;
  let maxActive = 0;
  const load = async (r: StoryboardImageRef) => {
    const key = `${r.assetId.slice(-2)}v${r.versionNo}`;
    calls.push(key);
    active++;
    maxActive = Math.max(maxActive, active);
    await new Promise((res) => setTimeout(res, 3));
    active--;
    const f = files[key];
    if (!f || f instanceof Error) throw f ?? new Error(`없는 파일 ${key}`);
    return f;
  };
  return { load, calls, maxActive: () => maxActive };
}
const BIG = 1_000_000_000;
const kindsAt = (d: ReturnType<typeof deck>, kind: string) => d.slides.flatMap((s, i) => (s.kind === kind ? [i] : []));

describe("collectStoryboardImages", () => {
  it.each(["light", "dark"] as const)("씬 외 배경이 %s이면 필요한 로고만 읽고 합산한다", async (bg) => {
    const d = deck({ scenes: [[1, 1]], logo: [2], logoDark: [3] });
    const other = bg === "light" ? "dark" : "light";
    const backgrounds = d.slides.map((s) => s.kind === "scene" ? other : bg);
    const key = bg === "light" ? "02v1" : "03v1";
    const l = loader({
      "01v1": { fileName: "scene.png", bytes: await png(1200, 800, 1) },
      [key]: { fileName: "logo.png", bytes: await png(160, 80, 2) },
    });
    await expect(collectStoryboardImages(d, l.load, { maxTotalBytes: BIG, backgrounds: [] })).rejects.toThrow(/장 수/);
    const r = await collectStoryboardImages(d, l.load, { maxTotalBytes: BIG, backgrounds });
    if (!r.ok) throw new Error(r.message);
    expect(l.calls).toEqual(["01v1", key]);
    expect(r.logo[other]).toBeNull();
    expect(r.totalBytes).toBe(r.slideImages[kindsAt(d, "scene")[0]][0]!.bytes.length + r.logo[bg]!.bytes.length);
  });

  it("자산 판마다 한 번만 로드·디코딩(요약의 씬 재사용·로고 대체), 바이트도 한 번만 합산, 슬라이드 순서대로 하나씩", async () => {
    const d = deck({ scenes: [[1, 1], [2, 2]], moodboard: [[3], [1]], logo: [9] });
    const files = { "01v1": { fileName: "a.png", bytes: await png(1200, 800, 1) }, "02v1": { fileName: "b.png", bytes: await png(1200, 800, 2) }, "03v1": { fileName: "c.png", bytes: await png(1200, 800, 3) }, "09v1": { fileName: "logo.png", bytes: await png(1200, 400, 9) } };
    const l = loader(files);
    const r = await collectStoryboardImages(d, l.load, { maxTotalBytes: BIG });
    if (!r.ok) throw new Error(r.message);
    // 무드보드(5번째 장)가 씬보다 앞이라 3·1 순서, 그다음 씬 2, 로고
    expect(l.calls).toEqual(["03v1", "01v1", "02v1", "09v1"]);
    expect(l.maxActive()).toBe(1);
    expect(r.slideImages).toHaveLength(d.slides.length);
    const [scene1, scene2] = kindsAt(d, "scene").map((i) => r.slideImages[i][0]!);
    const summary = r.slideImages[kindsAt(d, "summary")[0]];
    expect(summary[0]).toBe(scene1);
    expect(summary[1]).toBe(scene2);
    expect(r.slideImages[kindsAt(d, "moodboard")[0]][1]).toBe(scene1);
    expect(r.logo.dark).toBe(r.logo.light);
    expect(r.totalBytes).toBe([scene1, scene2, r.slideImages[kindsAt(d, "moodboard")[0]][0]!, r.logo.light!].reduce((n, x) => n + x.bytes.length, 0));
    expect(r.slideImages[0]).toEqual([]);
  });

  it("같은 자산의 다른 판은 따로, 그림 없는 스토리라인 단계는 null 자리 유지", async () => {
    const d = deck({ scenes: [[1, 1, 1]], storyline: [[1, 2], null, [5]] });
    const l = loader({ "01v1": { fileName: "a.png", bytes: await png(1200, 800, 1) }, "01v2": { fileName: "a2.png", bytes: await png(1000, 1000, 2) }, "05v1": { fileName: "e.png", bytes: await png(1200, 800, 5) } });
    const r = await collectStoryboardImages(d, l.load, { maxTotalBytes: BIG });
    if (!r.ok) throw new Error(r.message);
    expect(l.calls).toEqual(["01v2", "05v1", "01v1"]);
    const story = r.slideImages[kindsAt(d, "storyline")[0]];
    expect(story.map((x) => (x ? `${x.width}x${x.height}` : null))).toEqual(["1000x1000", null, "1200x800"]);
    expect(story[0]).not.toBe(r.slideImages[kindsAt(d, "scene")[0]][0]);
  });

  it("저해상도: 로고로만 쓰면 경고 없음, 본문과 같이 쓰면 본문 자리마다 경고(요약 재사용 포함)", async () => {
    const small = await png(400, 300, 7);
    const shared = deck({ scenes: [[1, 7]], logo: [7] });
    const a = await collectStoryboardImages(shared, loader({ "07v1": { fileName: "s.png", bytes: small } }).load, { maxTotalBytes: BIG });
    if (!a.ok) throw new Error(a.message);
    expect(a.warnings.map((w) => w.slide)).toEqual([kindsAt(shared, "scene")[0] + 1, kindsAt(shared, "summary")[0] + 1]);
    expect(a.logo.light).toBe(a.slideImages[kindsAt(shared, "scene")[0]][0]);

    const logoOnly = deck({ scenes: [[1, 1]], logo: [7], logoDark: [8] });
    const b = await collectStoryboardImages(logoOnly, loader({ "01v1": { fileName: "a.png", bytes: await png(1200, 800, 1) }, "07v1": { fileName: "l.png", bytes: small }, "08v1": { fileName: "d.png", bytes: small } }).load, { maxTotalBytes: BIG });
    expect(b.ok && b.warnings).toEqual([]);
  });

  it("누적 한도: 서로 다른 판 합과 같으면 통과, 1바이트 적으면 넘는 자리에서 멈추고 뒤 로더 미호출, 부분 결과 없음", async () => {
    const d = deck({ scenes: [[1, 1], [2, 2], [3, 3]] });
    const files = { "01v1": { fileName: "a.png", bytes: await png(1200, 800, 1) }, "02v1": { fileName: "b.png", bytes: await png(1200, 800, 2) }, "03v1": { fileName: "c.png", bytes: await png(1200, 800, 3) } };
    const probe = await collectStoryboardImages(d, loader(files).load, { maxTotalBytes: BIG });
    if (!probe.ok) throw new Error(probe.message);
    const exact = await collectStoryboardImages(d, loader(files).load, { maxTotalBytes: probe.totalBytes });
    expect(exact.ok).toBe(true);
    const last = probe.slideImages[kindsAt(d, "scene")[2]][0]!.bytes.length;
    const l = loader(files);
    const over = await collectStoryboardImages(d, l.load, { maxTotalBytes: probe.totalBytes - last - 1 });
    expect(over).toMatchObject({ ok: false, code: "TOTAL_TOO_LARGE", place: { slide: kindsAt(d, "scene")[1] + 1 } });
    expect(over).not.toHaveProperty("slideImages");
    expect(l.calls).toEqual(["01v1", "02v1"]);
  });

  it("손상·로더 실패는 그 자리에서 멈춤, 내부 오류 문구 숨김, 로고 자리 표시, 한도 값 오류는 예외", async () => {
    const d = deck({ scenes: [[1, 1], [2, 2]], logo: [9] });
    const good = await png(1200, 800, 1);
    const broken = loader({ "01v1": { fileName: "a.png", bytes: good.subarray(0, 60) }, "02v1": { fileName: "b.png", bytes: good } });
    expect(await collectStoryboardImages(d, broken.load, { maxTotalBytes: BIG })).toMatchObject({ ok: false, code: "DECODE_FAILED", place: { slide: kindsAt(d, "scene")[0] + 1 } });
    expect(broken.calls).toEqual(["01v1"]);

    const failing = loader({ "01v1": { fileName: "a.png", bytes: good }, "02v1": { fileName: "b.png", bytes: good }, "09v1": new Error("secret-bucket/logo 403") });
    const r = await collectStoryboardImages(d, failing.load, { maxTotalBytes: BIG });
    expect(r).toMatchObject({ ok: false, code: "LOAD_FAILED", place: { logo: "light" } });
    expect(!r.ok && r.message).not.toMatch(/secret|403/);
    expect(!r.ok && r.message).toMatch(/^로고를 불러오지/);

    const dark = deck({ scenes: [[1, 1]], logoDark: [9] });
    const darkError = await collectStoryboardImages(dark, failing.load, { maxTotalBytes: BIG });
    expect(darkError).toMatchObject({ code: "LOAD_FAILED", message: expect.stringMatching(/^어두운 배경용 로고를 불러오지/) });
    const slideError = await collectStoryboardImages(d, loader({ "01v1": new Error() }).load, { maxTotalBytes: BIG });
    expect(slideError).toMatchObject({ code: "LOAD_FAILED", message: expect.stringMatching(/슬라이드 그림을 불러오지/) });

    const wrongName = loader({ "01v1": { fileName: "a.jpg", bytes: good } });
    expect(await collectStoryboardImages(d, wrongName.load, { maxTotalBytes: BIG })).toMatchObject({ ok: false, code: "TYPE_MISMATCH" });

    for (const bad of [0, -1, 1.5, Number.NaN, 2 ** 53]) {
      await expect(collectStoryboardImages(d, failing.load, { maxTotalBytes: bad })).rejects.toThrow(/maxTotalBytes/);
    }
  });
});

describe("제안서 그림 크기: 긴 변 2400px·JPEG 90, 합산은 줄인 뒤 바이트", () => {
  const jpg = async (w: number, h: number, seed: number, orientation?: number) => {
    let s = sharp({ create: { width: w, height: h, channels: 3, background: { r: seed % 256, g: 40, b: 90 } } });
    if (orientation) s = s.withMetadata({ orientation });
    return new Uint8Array(await s.jpeg({ quality: 98 }).toBuffer());
  };
  it("큰 씬·세로 회전 사진은 줄이고 로고·작은 그림은 그대로, 합산은 결과 바이트, 안 쓰는 로고는 읽지 않음", async () => {
    const { STORYBOARD_IMAGE_MAX_EDGE, STORYBOARD_JPEG_QUALITY } = await import("./storyboard-images");
    expect([STORYBOARD_IMAGE_MAX_EDGE, STORYBOARD_JPEG_QUALITY]).toEqual([2400, 90]);
    const d = deck({ scenes: [[1, 1], [2, 2], [3, 3]], logo: [7], logoDark: [8] });
    const files = {
      "01v1": { fileName: "big.jpg", bytes: await jpg(4800, 2700, 1) },
      "02v1": { fileName: "rot.jpg", bytes: await jpg(3000, 2000, 2, 6) },
      "03v1": { fileName: "small.png", bytes: await png(1200, 800, 3) },
      "07v1": { fileName: "logo.png", bytes: await png(160, 80, 7) },
      "08v1": { fileName: "logo-dark.png", bytes: await png(160, 80, 8) },
    };
    const l = loader(files);
    const r = await collectStoryboardImages(d, l.load, { maxTotalBytes: BIG, backgrounds: d.slides.map(() => "light") });
    if (!r.ok) throw new Error(r.message);
    expect(l.calls).toEqual(["01v1", "02v1", "03v1", "07v1"]);
    const [a, b, c] = kindsAt(d, "scene").map((i) => r.slideImages[i][0]!);
    expect([a.mime, a.width, a.height]).toEqual(["image/jpeg", 2400, 1350]);
    expect([b.mime, b.width, b.height]).toEqual(["image/jpeg", 1600, 2400]);
    expect([c.mime, c.width, c.height]).toEqual(["image/png", 1200, 800]);
    expect([r.logo.light!.width, r.logo.light!.height, r.logo.dark]).toEqual([160, 80, null]);
    expect(a.bytes.length).toBeLessThan(files["01v1"].bytes.length);
    expect(r.totalBytes).toBe(a.bytes.length + b.bytes.length + c.bytes.length + r.logo.light!.bytes.length);
    // 한도는 줄인 뒤 바이트로 잰다: 결과 합과 같으면 통과
    const again = await collectStoryboardImages(d, loader(files).load, { maxTotalBytes: r.totalBytes, backgrounds: d.slides.map(() => "light") });
    expect(again.ok).toBe(true);
  });
  it("일반 덱 수집(collectDeckImages)은 예전 그대로: 줄이지 않음", async () => {
    const { collectDeckImages } = await import("./deck-images");
    const big = await jpg(4800, 2700, 1);
    const r = await collectDeckImages([null, { fileName: "big.jpg", load: async () => big }], { maxTotalBytes: BIG });
    if (!r.ok) throw new Error(r.message);
    expect([r.images[1]!.width, r.images[1]!.height]).toEqual([4800, 2700]);
  });
});
