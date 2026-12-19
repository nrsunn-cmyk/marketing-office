import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import type { StoredSlide } from "@/domain/ppt-decks";
import { buildPptx } from "@/server/export/pptx";

vi.mock("server-only", () => ({}));
const { collectDeckImages } = await import("./deck-images");

/** AGENCY-P3-DECK-IMAGES-01: sharp 로 만든 실제 파일, 외부 호출 없음 */
const png = async (w: number, h: number) => new Uint8Array(await sharp({ create: { width: w, height: h, channels: 3, background: { r: 9, g: 99, b: 199 } } }).png().toBuffer());
const jpg = async (w: number, h: number) => new Uint8Array(await sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 50, b: 10 } } }).jpeg().toBuffer());

/** 호출 순서·동시 실행 수를 기록하는 로더 묶음 */
function tracker() {
  const log: string[] = [];
  let active = 0;
  let maxActive = 0;
  const slot = (name: string, bytes: Uint8Array | (() => never), extra: { allowSmall?: boolean } = {}) => ({
    fileName: name,
    ...extra,
    load: async () => {
      active++;
      maxActive = Math.max(maxActive, active);
      log.push(`시작 ${name}`);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      log.push(`끝 ${name}`);
      return typeof bytes === "function" ? bytes() : bytes;
    },
  });
  return { slot, log, maxActive: () => maxActive };
}

const BIG = 1_000_000_000;

describe("collectDeckImages", () => {
  it("자리 순서대로 하나씩만 로드, 빈 자리 유지, 경고는 슬라이드 번호와 함께, 로고는 경고 없음", async () => {
    const t = tracker();
    const r = await collectDeckImages([null, t.slot("a.png", await png(1200, 800)), undefined, t.slot("b.jpg", await jpg(400, 300)), t.slot("logo.png", await png(200, 100), { allowSmall: true }), null], { maxTotalBytes: BIG });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(t.maxActive()).toBe(1);
    expect(t.log).toEqual(["시작 a.png", "끝 a.png", "시작 b.jpg", "끝 b.jpg", "시작 logo.png", "끝 logo.png"]);
    expect(r.images.map((x) => (x ? `${x.mime} ${x.width}x${x.height}` : null))).toEqual([null, "image/png 1200x800", null, "image/jpeg 400x300", "image/png 200x100", null]);
    expect(r.warnings.map((w) => [w.slide, w.code])).toEqual([[4, "LOW_RESOLUTION"]]);
    expect(r.totalBytes).toBe(r.images.reduce((n, x) => n + (x?.bytes.length ?? 0), 0));
  });

  it("누적 한도: 합계와 정확히 같으면 통과, 1바이트 적으면 넘는 자리에서 멈추고 뒤 로더는 부르지 않음", async () => {
    const a = await png(1200, 800);
    const b = await jpg(1200, 900);
    const probe = await collectDeckImages([null, { fileName: "a.png", load: async () => a }, { fileName: "b.jpg", load: async () => b }], { maxTotalBytes: BIG });
    if (!probe.ok) throw new Error(probe.message);
    const total = probe.totalBytes;

    const exact = await collectDeckImages([null, { fileName: "a.png", load: async () => a }, { fileName: "b.jpg", load: async () => b }], { maxTotalBytes: total });
    expect(exact.ok && exact.totalBytes).toBe(total);

    const t = tracker();
    const over = await collectDeckImages([null, t.slot("a.png", a), t.slot("b.jpg", b), t.slot("c.png", a)], { maxTotalBytes: total - 1 });
    expect(over).toMatchObject({ ok: false, slide: 3, code: "TOTAL_TOO_LARGE" });
    expect(over).not.toHaveProperty("images");
    expect(t.log.some((x) => x.includes("c.png"))).toBe(false);
  });

  it("손상 파일은 그 자리에서 디코딩 오류로 멈추고 뒤 로더는 부르지 않음, 부분 결과 없음", async () => {
    const good = await png(1200, 800);
    const broken = (await jpg(1200, 900)).subarray(0, 600);
    const t = tracker();
    const r = await collectDeckImages([null, t.slot("a.png", good), t.slot("b.jpg", broken), t.slot("c.png", good)], { maxTotalBytes: BIG });
    expect(r).toMatchObject({ ok: false, slide: 3, code: "DECODE_FAILED" });
    expect(r).not.toHaveProperty("images");
    expect(t.log).toEqual(["시작 a.png", "끝 a.png", "시작 b.jpg", "끝 b.jpg"]);
  });

  it("로더 실패(예외·바이트 아님)는 LOAD_FAILED, 내부 오류 문구는 숨기고 뒤 로더는 부르지 않음", async () => {
    const t = tracker();
    const r = await collectDeckImages([null, t.slot("a.png", () => { throw new Error("secret-bucket/key 403"); }), t.slot("b.png", await png(1200, 800))], { maxTotalBytes: BIG });
    expect(r).toMatchObject({ ok: false, slide: 2, code: "LOAD_FAILED" });
    if (r.ok) return;
    expect(r.message).not.toMatch(/secret|403|bucket/);
    expect(t.log.some((x) => x.includes("b.png"))).toBe(false);
    const notBytes = await collectDeckImages([null, { fileName: "a.png", load: async () => "abc" as unknown as Uint8Array }], { maxTotalBytes: BIG });
    expect(notBytes).toMatchObject({ ok: false, slide: 2, code: "LOAD_FAILED" });
  });

  it("표지 자리에 그림이 있으면 로더를 부르기 전에 거절, 한도 값이 양의 안전 정수가 아니면 예외", async () => {
    const t = tracker();
    expect(await collectDeckImages([t.slot("a.png", await png(1200, 800))], { maxTotalBytes: BIG })).toMatchObject({ ok: false, slide: 1, code: "COVER_IMAGE" });
    expect(t.log).toEqual([]);
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
      await expect(collectDeckImages([null], { maxTotalBytes: bad }), String(bad)).rejects.toThrow(/maxTotalBytes/);
    }
  });

  it("decodeDeckImage 결과를 그대로 씀: EXIF 6 은 회전 뒤 800x1200, WebP 는 변환 뒤 실제 치수와 같음", async () => {
    const { decodeDeckImage } = await import("./deck-image-decode");
    const exif6 = new Uint8Array(await sharp({ create: { width: 1200, height: 800, channels: 3, background: { r: 1, g: 2, b: 3 } } }).withMetadata({ orientation: 6 }).jpeg().toBuffer());
    const webpAlpha = new Uint8Array(await sharp({ create: { width: 1600, height: 900, channels: 4, background: { r: 200, g: 30, b: 30, alpha: 0.5 } } }).webp().toBuffer());
    const webpPlain = new Uint8Array(await sharp({ create: { width: 1280, height: 720, channels: 3, background: { r: 20, g: 30, b: 40 } } }).webp().toBuffer());
    const files: Array<[string, Uint8Array]> = [["a.jpg", exif6], ["b.webp", webpAlpha], ["c.webp", webpPlain]];
    const r = await collectDeckImages([null, ...files.map(([fileName, b]) => ({ fileName, load: async () => b }))], { maxTotalBytes: BIG });
    if (!r.ok) throw new Error(r.message);
    const want = [["image/jpeg", 800, 1200], ["image/png", 1600, 900], ["image/jpeg", 1280, 720]];
    for (const [k, [fileName, b]] of files.entries()) {
      const img = r.images[k + 1]!;
      const direct = await decodeDeckImage(fileName, b);
      if (!direct.ok) throw new Error(direct.message);
      expect([img.mime, img.width, img.height], fileName).toEqual(want[k]);
      expect([img.mime, img.width, img.height], fileName).toEqual([direct.mime, direct.width, direct.height]);
      expect(img.bytes.length, fileName).toBe(direct.bytes.length);
      const meta = await sharp(img.bytes).metadata();
      expect([`image/${meta.format}`, meta.width, meta.height, meta.orientation], fileName).toEqual([img.mime, img.width, img.height, undefined]);
    }
  });

  it("결과 images 를 buildPptx 에 그대로 넘기면 그림이 들어감", async () => {
    const r = await collectDeckImages([null, { fileName: "a.png", load: async () => png(1200, 800) }, null, { fileName: "b.jpg", load: async () => jpg(800, 1200) }], { maxTotalBytes: BIG });
    if (!r.ok) throw new Error(r.message);
    const slide = (title: string): StoredSlide => ({ id: "x", title, bullets: "요점", notes: null, assets: [] });
    const bytes = buildPptx({ title: "제안서", templateKey: "royal_grid", status: "reviewed", versionNo: 1, slides: [slide("표지"), slide("둘"), slide("셋"), slide("넷")], assetNames: new Map(), exportedAt: new Date("2026-12-18T00:00:00Z"), images: r.images });
    const names = Buffer.from(bytes).toString("latin1");
    expect(names).toContain("ppt/media/image1.png");
    expect(names).toContain("ppt/media/image2.jpeg");
    expect(names).not.toContain("ppt/media/image3");
  });
});
