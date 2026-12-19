import { describe, expect, it } from "vitest";
import { DECK_IMAGE_MIN_LONG_SIDE, checkDeckImage } from "./deck-image";

/** AGENCY-P3-DECK-IMAGE-01: 합성 바이트로만 시험(실제 그림 파일·외부 호출 없음) */
const cat = (...p: (Uint8Array | number[])[]) => Uint8Array.from(p.flatMap((x) => [...x]));
const enc = (s: string) => [...s].map((c) => c.charCodeAt(0));
const be32 = (v: number) => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
const be16 = (v: number) => [(v >>> 8) & 0xff, v & 0xff];
const le16 = (v: number) => [v & 0xff, (v >>> 8) & 0xff];
const le24 = (v: number) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff];
const le32 = (v: number) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (w: number, h: number, o: { len?: number; type?: string } = {}) =>
  cat(PNG_SIG, be32(o.len ?? 13), enc(o.type ?? "IHDR"), be32(w), be32(h), [8, 6, 0, 0, 0], [0, 0, 0, 0], be32(0), enc("IEND"), [0, 0, 0, 0]);

const seg = (marker: number, body: number[]) => [0xff, marker, ...be16(body.length + 2), ...body];
const sof = (w: number, h: number, marker = 0xc0) => seg(marker, [8, ...be16(h), ...be16(w), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
const jpeg = (...parts: number[][]) => cat([0xff, 0xd8], ...parts, [0xff, 0xd9]);
const APP0 = seg(0xe0, [...enc("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const DQT = seg(0xdb, Array(65).fill(1));

const riff = (kind: string, data: number[], o: { chunkSize?: number; riffSize?: number } = {}) => {
  const chunk = [...enc(kind), ...le32(o.chunkSize ?? data.length), ...data];
  return cat(enc("RIFF"), le32(o.riffSize ?? 4 + chunk.length), enc("WEBP"), chunk);
};
const vp8 = (w: number, h: number, start = [0x9d, 0x01, 0x2a]) => riff("VP8 ", [0x10, 0x02, 0x00, ...start, ...le16(w), ...le16(h), 0, 0]);
const vp8l = (w: number, h: number) => riff("VP8L", [0x2f, ...le32((w - 1) | ((h - 1) << 14)), 0, 0, 0]);
const vp8x = (w: number, h: number) => riff("VP8X", [0x10, 0, 0, 0, ...le24(w - 1), ...le24(h - 1)]);

const okSize = (name: string, b: Uint8Array) => {
  const r = checkDeckImage(name, b);
  expect(r.ok, `${name}: ${JSON.stringify(r)}`).toBe(true);
  return r.ok ? [r.mime, r.width, r.height] : null;
};
const rejected = (name: string, b: Uint8Array) => {
  let r: ReturnType<typeof checkDeckImage> | undefined;
  expect(() => (r = checkDeckImage(name, b))).not.toThrow();
  expect(r!.ok).toBe(false);
  return r!.ok ? null : r!.code;
};

describe("PNG·JPEG·WebP 실제 형식과 가로세로", () => {
  it("PNG IHDR", () => {
    expect(okSize("a.png", png(1920, 1080))).toEqual(["image/png", 1920, 1080]);
    expect(okSize("a.png", png(1, 0x7fffffff))).toEqual(["image/png", 1, 0x7fffffff]);
  });

  it("JPEG: APP0·DQT 를 건너 첫 SOF, 기준(C0)·진행형(C2), 채움 바이트·RST 표식", () => {
    expect(okSize("a.jpg", jpeg(APP0, DQT, sof(1280, 720)))).toEqual(["image/jpeg", 1280, 720]);
    expect(okSize("a.jpeg", jpeg(APP0, sof(800, 1200, 0xc2)))).toEqual(["image/jpeg", 800, 1200]);
    expect(okSize("a.jpg", jpeg([0xff, 0xff], APP0, [0xff, 0xd0], sof(65535, 65535)))).toEqual(["image/jpeg", 65535, 65535]);
  });

  it("JPEG: DHT(C4)·DAC(CC) 는 SOF 가 아니므로 건너뜀", () => {
    expect(okSize("a.jpg", jpeg(seg(0xc4, [0, ...Array(16).fill(0)]), seg(0xcc, [0, 0]), sof(1500, 1000)))).toEqual(["image/jpeg", 1500, 1000]);
  });

  it("WebP: VP8(손실)·VP8L(무손실)·VP8X(확장)", () => {
    expect(okSize("a.webp", vp8(1024, 768))).toEqual(["image/webp", 1024, 768]);
    expect(okSize("a.webp", vp8l(16384, 1))).toEqual(["image/webp", 16384, 1]);
    expect(okSize("a.webp", vp8x(3000, 2000))).toEqual(["image/webp", 3000, 2000]);
  });
});

describe("잘린 헤더·손상 크기·형식 불일치는 예외 없이 거절", () => {
  it("형식·크기·이름 불일치는 기존 업로드 검사 코드 그대로", () => {
    expect(rejected("a.png", new Uint8Array(0))).toBe("EMPTY");
    expect(rejected("a.png", jpeg(sof(10, 10)))).toBe("TYPE_MISMATCH");
    expect(rejected("a.jpg", png(10, 10))).toBe("TYPE_MISMATCH");
    expect(rejected("a.webp", png(10, 10))).toBe("TYPE_MISMATCH");
    expect(rejected("a.bmp", png(10, 10))).toBe("UNSUPPORTED_TYPE");
    expect(rejected("a.png", new Uint8Array(50 * 1024 * 1024 + 1))).toBe("TOO_LARGE");
  });

  it("업로드는 되지만 덱에 못 넣는 형식(GIF·PDF)", () => {
    expect(rejected("a.gif", cat(enc("GIF89a"), le16(100), le16(100)))).toBe("NOT_DECK_IMAGE");
    expect(rejected("a.pdf", cat(enc("%PDF-1.7"), [0x0a]))).toBe("NOT_DECK_IMAGE");
  });

  it("잘린 헤더: 서명만 있거나 크기 칸 앞에서 끊김", () => {
    const p = png(100, 100);
    for (const n of [8, 16, 23]) expect(rejected("a.png", p.subarray(0, n)), `png ${n}`).toBe("HEADER_TRUNCATED");
    const j = jpeg(APP0, sof(100, 100));
    expect(rejected("a.jpg", j.subarray(0, 3))).toBe("HEADER_TRUNCATED");
    expect(rejected("a.jpg", j.subarray(0, 2 + APP0.length + 6))).toBe("HEADER_TRUNCATED");
    expect(rejected("a.jpg", cat([0xff, 0xd8, 0xff], seg(0xe0, Array(300).fill(0)).slice(0, 10)))).toBe("HEADER_TRUNCATED");
    for (const [b, n] of [[vp8(10, 10), 25], [vp8l(10, 10), 22], [vp8x(10, 10), 27], [vp8(10, 10), 19]] as const) {
      expect(rejected("a.webp", b.subarray(0, n)), `webp ${n}`).toBe(n < 12 ? "EMPTY" : "HEADER_TRUNCATED");
    }
  });

  it("손상 크기: 0·규격 밖·첫 덩어리 아님·길이 칸 오류", () => {
    expect(rejected("a.png", png(0, 100))).toBe("SIZE_INVALID");
    expect(rejected("a.png", png(100, 0))).toBe("SIZE_INVALID");
    expect(rejected("a.png", png(0x80000000, 1))).toBe("SIZE_INVALID");
    expect(rejected("a.png", png(10, 10, { type: "IDAT" }))).toBe("SIZE_INVALID");
    expect(rejected("a.png", png(10, 10, { len: 12 }))).toBe("SIZE_INVALID");
    expect(rejected("a.jpg", jpeg(sof(0, 100)))).toBe("SIZE_INVALID");
    expect(rejected("a.jpg", jpeg(sof(100, 0)))).toBe("SIZE_INVALID");
    expect(rejected("a.jpg", jpeg([0xff, 0xc0, 0, 5, 8, 0, 1]))).toBe("SIZE_INVALID");
    expect(rejected("a.jpg", jpeg([0xff, 0xe0, 0, 1]))).toBe("SIZE_INVALID");
    expect(rejected("a.jpg", jpeg(APP0, [0x00, 0x11]))).toBe("SIZE_INVALID");
    expect(rejected("a.jpg", cat([0xff, 0xd8], APP0, [0xff, 0xda, 0, 2], [0xff, 0xd9]))).toBe("SIZE_INVALID");
    expect(rejected("a.jpg", cat([0xff, 0xd8], APP0, [0xff, 0xd9]))).toBe("SIZE_INVALID");
    expect(rejected("a.webp", vp8(0, 10))).toBe("SIZE_INVALID");
    expect(rejected("a.webp", vp8(10, 10, [0, 0, 0]))).toBe("SIZE_INVALID");
    expect(rejected("a.webp", riff("VP8L", [0x00, 0, 0, 0, 0, 0]))).toBe("SIZE_INVALID");
    expect(rejected("a.webp", riff("ALPH", Array(10).fill(0)))).toBe("SIZE_INVALID");
    expect(rejected("a.webp", vp8x(0x1000000, 0x1000000))).toBe("SIZE_INVALID");
    expect(rejected("a.webp", riff("VP8 ", Array(10).fill(0), { chunkSize: 4 }))).toBe("SIZE_INVALID");
    expect(rejected("a.webp", riff("VP8X", Array(10).fill(0), { riffSize: 8 }))).toBe("SIZE_INVALID");
  });
});

describe("저해상도 경고(명세: 긴 변 1000px 미만, 로고 제외)", () => {
  it("긴 변 999 경고, 1000 통과, 세로 이미지는 긴 변 기준", () => {
    expect(DECK_IMAGE_MIN_LONG_SIDE).toBe(1000);
    const low = checkDeckImage("a.png", png(999, 500));
    expect(low.ok && low.warnings.map((w) => w.code)).toEqual(["LOW_RESOLUTION"]);
    expect(low.ok && low.warnings[0].message).toContain("999x500");
    const edge = checkDeckImage("a.jpg", jpeg(sof(1000, 10)));
    expect(edge.ok && edge.warnings).toEqual([]);
    const tall = checkDeckImage("a.webp", vp8x(600, 1600));
    expect(tall.ok && tall.warnings).toEqual([]);
  });

  it("로고(allowSmall)는 작아도 경고 없음, 거절 기준은 그대로", () => {
    const logo = checkDeckImage("logo.png", png(120, 40), { allowSmall: true });
    expect(logo.ok && logo.warnings).toEqual([]);
    expect(checkDeckImage("logo.png", png(0, 40), { allowSmall: true }).ok).toBe(false);
  });
});
