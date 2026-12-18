import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import type { PptxImage } from "./pptx";
import type { PlacedImage } from "./storyboard-media";
import { storyboardPicture, type EmuBox } from "./storyboard-picture";

vi.mock("server-only", () => ({}));

/** AGENCY-P3-STORYBOARD-PICTURE-01 */
const placed = (width: number, height: number, rId = "rId3"): PlacedImage => ({
  rId,
  target: "../media/image1.png",
  image: { mime: "image/png", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), width, height } satisfies PptxImage,
});
const BOX: EmuBox = { x: 685800, y: 1234440, w: 10820400, h: 4876800 }; // 넓은 칸(약 2.22:1)
const SQ: EmuBox = { x: 100, y: 200, w: 3000000, h: 3000000 };
const crop = (xml: string) => {
  const m = /<a:srcRect( l="(\d+)" r="(\d+)")?( t="(\d+)" b="(\d+)")?\/>/.exec(xml);
  return m ? { l: +(m[2] ?? 0), r: +(m[3] ?? 0), t: +(m[5] ?? 0), b: +(m[6] ?? 0) } : null;
};
const xfrm = (xml: string) => {
  const m = /<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(xml)!;
  return { x: +m[1], y: +m[2], w: +m[3], h: +m[4] };
};

describe("storyboardPicture", () => {
  it("contain: 가로·세로·정방형 그림이 비율 유지로 상자 안에 가장 크게, 가운데", () => {
    for (const [w, h] of [[1920, 1080], [1080, 1920], [1000, 1000], [3000, 1000]]) {
      const { xml, box } = storyboardPicture({ placed: placed(w, h), id: 5, box: BOX, fit: "contain" });
      expect(xfrm(xml)).toEqual(box);
      expect(crop(xml)).toBeNull();
      expect(box.w <= BOX.w && box.h <= BOX.h).toBe(true);
      expect(box.w === BOX.w || box.h === BOX.h).toBe(true);
      expect(Math.abs(box.w / box.h - w / h)).toBeLessThan(1e-5 * (w / h));
      // 가운데: 양쪽 여백 차이가 1 EMU 이하
      expect(Math.abs(box.x - BOX.x - (BOX.x + BOX.w - box.x - box.w))).toBeLessThanOrEqual(1);
      expect(Math.abs(box.y - BOX.y - (BOX.y + BOX.h - box.y - box.h))).toBeLessThanOrEqual(1);
    }
  });

  it("cover: 상자를 꽉 채우고 넘치는 쪽만 가운데 기준으로 같은 양 자름, 보이는 비율 = 상자 비율", () => {
    const cases: Array<[number, number, EmuBox, "lr" | "tb" | null]> = [
      [1920, 1080, SQ, "lr"],
      [1080, 1920, SQ, "tb"],
      [1080, 1920, BOX, "tb"],
      [1000, 1000, SQ, null],
      [2130, 960, BOX, null], // 상자와 같은 비율(10820400:4876800 = 71:32)
    ];
    for (const [w, h, b, side] of cases) {
      const { xml, box } = storyboardPicture({ placed: placed(w, h), id: 2, box: b, fit: "cover" });
      expect(box).toEqual(b);
      expect(xfrm(xml)).toEqual(b);
      const c = crop(xml);
      if (side === null) {
        expect(c).toBeNull();
        continue;
      }
      expect(c).not.toBeNull();
      if (side === "lr") expect([c!.l, c!.t, c!.b]).toEqual([c!.r, 0, 0]);
      else expect([c!.t, c!.l, c!.r]).toEqual([c!.b, 0, 0]);
      const visW = w * (1 - (c!.l + c!.r) / 100000);
      const visH = h * (1 - (c!.t + c!.b) / 100000);
      expect(Math.abs(visW / visH - b.w / b.h) / (b.w / b.h)).toBeLessThan(1e-4);
    }
  });

  it("자르기 경계: 극단 비율은 한쪽 49999(합 100% 미만), 아주 작은 차이는 자르지 않음", () => {
    const wide = crop(storyboardPicture({ placed: placed(65535, 1), id: 2, box: SQ, fit: "cover" }).xml)!;
    expect([wide.l, wide.r]).toEqual([49999, 49999]);
    const tall = crop(storyboardPicture({ placed: placed(1, 65535), id: 2, box: SQ, fit: "cover" }).xml)!;
    expect([tall.t, tall.b]).toEqual([49999, 49999]);
    expect(crop(storyboardPicture({ placed: placed(1000001, 1000000), id: 2, box: SQ, fit: "cover" }).xml)).toBeNull();
    // contain 극단: 1 EMU 미만으로 줄지 않음
    const thin = storyboardPicture({ placed: placed(65535, 1), id: 2, box: { x: 0, y: 0, w: 10, h: 10 }, fit: "contain" }).box;
    expect(thin.h).toBe(1);
  });

  it("EXIF 6 사진은 디코딩 뒤 세로(800x1200) 비율로 배치", async () => {
    const { decodeDeckImage } = await import("@/features/agency-video/deck-image-decode");
    const raw = await sharp({ create: { width: 1200, height: 800, channels: 3, background: { r: 1, g: 2, b: 3 } } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const d = await decodeDeckImage("a.jpg", raw);
    if (!d.ok) throw new Error(d.message);
    const p: PlacedImage = { rId: "rId4", target: "../media/image2.jpeg", image: d };
    const contain = storyboardPicture({ placed: p, id: 9, box: BOX, fit: "contain" }).box;
    expect(contain.h).toBe(BOX.h);
    expect(Math.abs(contain.w / contain.h - 800 / 1200)).toBeLessThan(1e-5);
    const cover = storyboardPicture({ placed: p, id: 9, box: BOX, fit: "cover" }).xml;
    expect(crop(cover)!.t).toBeGreaterThan(0);
    expect(cover).toContain('r:embed="rId4"');
  });

  it("도형 XML: 받은 관계 그대로, 고정 이름, 요소 순서(blip→srcRect→stretch), 태그 짝", () => {
    const { xml } = storyboardPicture({ placed: placed(1920, 1080, "rId12"), id: 42, box: SQ, fit: "cover" });
    expect(xml).toMatch(/^<p:pic><p:nvPicPr><p:cNvPr id="42" name="Picture 42"\/>/);
    expect(xml).toContain('<a:blip r:embed="rId12"/><a:srcRect l="');
    expect(xml.indexOf("<a:srcRect")).toBeLessThan(xml.indexOf("<a:stretch>"));
    const opens = [...xml.matchAll(/<([a-z]+:[A-Za-z]+)[ >]/g)].map((m) => m[1]);
    const closes = [...xml.matchAll(/<\/([a-z]+:[A-Za-z]+)>/g)].map((m) => m[1]);
    const selfClosed = [...xml.matchAll(/<([a-z]+:[A-Za-z]+)[^>]*\/>/g)].map((m) => m[1]);
    const count = (xs: string[]) => xs.reduce<Record<string, number>>((o, k) => ({ ...o, [k]: (o[k] ?? 0) + 1 }), {});
    const o = count(opens);
    for (const [k, n] of Object.entries(count(selfClosed))) o[k] -= n;
    expect(Object.fromEntries(Object.entries(o).filter(([, n]) => n))).toEqual(count(closes));
  });

  it("잘못된 입력은 거절(도형 id·상자·관계·그림 크기·배치 방식)", () => {
    const ok = { placed: placed(100, 100), id: 2, box: SQ, fit: "contain" as const };
    const bad: Array<[string, Parameters<typeof storyboardPicture>[0]]> = [
      ["id 1", { ...ok, id: 1 }],
      ["id 0", { ...ok, id: 0 }],
      ["id 소수", { ...ok, id: 2.5 }],
      ["id 너무 큼", { ...ok, id: 2 ** 32 }],
      ["폭 0", { ...ok, box: { ...SQ, w: 0 } }],
      ["음수 x", { ...ok, box: { ...SQ, x: -1 } }],
      ["소수 y", { ...ok, box: { ...SQ, y: 0.5 } }],
      ["NaN 높이", { ...ok, box: { ...SQ, h: Number.NaN } }],
      ["상한 초과", { ...ok, box: { ...SQ, w: 27273042316901 } }],
      ["칸 없음", { ...ok, box: { x: 0, y: 0, w: 10 } as EmuBox }],
      ["rId 이상", { ...ok, placed: { ...placed(100, 100), rId: 'rId3" x="1' } }],
      ["rId0", { ...ok, placed: { ...placed(100, 100), rId: "rId0" } }],
      ["대상 경로", { ...ok, placed: { ...placed(100, 100), target: "../../x.png" } }],
      ["그림 폭 0", { ...ok, placed: placed(0, 100) }],
      ["그림 소수", { ...ok, placed: placed(100.5, 100) }],
      ["배치 방식", { ...ok, fit: "fill" as "cover" }],
    ];
    for (const [label, input] of bad) expect(() => storyboardPicture(input), label).toThrow();
  });
});
