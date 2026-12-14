import { crc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import { orientationTiff, readOrientation, tiffOrientation } from "./orientation";
import { stripImageMetadata } from "./strip-metadata";

/** IMAGE-ANALYSIS-ORIENT-01: 방향 값(1~8)만 남고 다른 EXIF 정보는 나가지 않는지. 합성 바이트만 쓴다 */
const enc = (s: string) => new TextEncoder().encode(s);
const cat = (...p: (number[] | Uint8Array)[]) => Uint8Array.from(p.flatMap((x) => [...x]));
const has = (b: Uint8Array | null, s: string) => !!b && Buffer.from(b).includes(Buffer.from(s, "latin1"));
const EXIF_HEAD = [0x45, 0x78, 0x69, 0x66, 0, 0]; // "Exif\0\0"

/** 방향 + 제조사(ASCII, 값은 IFD 뒤) + GPS IFD 포인터 + GPS 위도 기준 글자를 담은 TIFF(작은 끝 또는 큰 끝) */
function richTiff(orient: number, bigEndian = false) {
  const u16 = (v: number) => (bigEndian ? [(v >> 8) & 255, v & 255] : [v & 255, (v >> 8) & 255]);
  const u32 = (v: number) => (bigEndian ? [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255] : [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]);
  const make = enc("MAKE-SECRET\0");
  const ifd0 = 8; // 항목 3개: 2 + 36 + 4 = 42
  const makeAt = ifd0 + 42;
  const gpsAt = makeAt + make.length;
  const entry = (tag: number, type: number, count: number, val: number[]) => [...u16(tag), ...u16(type), ...u32(count), ...val];
  const ifd = [
    ...u16(3),
    ...entry(0x010f, 2, make.length, u32(makeAt)), // Make
    ...entry(0x0112, 3, 1, [...u16(orient), 0, 0]), // Orientation
    ...entry(0x8825, 4, 1, u32(gpsAt)), // GPS IFD
    ...u32(0),
  ];
  const gps = [...u16(1), ...entry(0x0001, 2, 2, [0x4e, 0, 0, 0]), ...u32(0), ...enc("GPS-SECRET")]; // GPSLatitudeRef "N" + 꼬리 표지
  return cat(bigEndian ? [0x4d, 0x4d, 0, 42, 0, 0, 0, 8] : [0x49, 0x49, 42, 0, 8, 0, 0, 0], ifd, make, gps);
}

const seg = (m: number, p: Uint8Array | number[]) => cat([0xff, m, (p.length + 2) >> 8, (p.length + 2) & 255], p);
const app0 = seg(0xe0, enc("JFIF\0\x01\x01\0\0\x01\0\x01\0\0"));
const dqt = seg(0xdb, [0, ...Array(64).fill(1)]);
const sos = seg(0xda, [1, 1, 0, 0, 0x3f, 0]);
const jpegWith = (tiff: Uint8Array) => cat([0xff, 0xd8], app0, seg(0xe1, cat(EXIF_HEAD, tiff)), dqt, sos, [0x12, 0x34], [0xff, 0xd9]);

const pngChunk = (type: string, d: Uint8Array) => {
  const body = cat(enc(type), d);
  const c = crc32(body);
  return cat([(d.length >>> 24) & 255, (d.length >>> 16) & 255, (d.length >>> 8) & 255, d.length & 255], body, [(c >>> 24) & 255, (c >>> 16) & 255, (c >>> 8) & 255, c & 255]);
};
const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const pngWith = (tiff: Uint8Array) => cat(SIG, pngChunk("IHDR", new Uint8Array(13)), pngChunk("eXIf", tiff), pngChunk("IDAT", enc("PIXELS")), pngChunk("IEND", new Uint8Array(0)));

const le = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const riffChunk = (cc: string, d: Uint8Array) => cat(enc(cc), le(d.length), d, d.length & 1 ? [0] : []);
const webpWith = (exifData: Uint8Array) => {
  const body = cat(riffChunk("VP8X", Uint8Array.from([0x08, 0, 0, 0, 0, 0, 0, 0, 0, 0])), riffChunk("VP8L", enc("PIXELS!")), riffChunk("EXIF", exifData));
  return cat(enc("RIFF"), le(4 + body.length), enc("WEBP"), body);
};

/** 결과 안 EXIF 본체(TIFF)를 찾아 돌려준다 */
function exifOf(mime: string, out: Uint8Array): Uint8Array | null {
  const buf = Buffer.from(out);
  if (mime === "image/jpeg") {
    const at = buf.indexOf(Buffer.from([0xff, 0xe1]));
    if (at < 0) return null;
    const len = (out[at + 2] << 8) | out[at + 3];
    return out.subarray(at + 10, at + 2 + len);
  }
  if (mime === "image/png") {
    const at = buf.indexOf("eXIf");
    if (at < 0) return null;
    const len = (out[at - 4] << 24) | (out[at - 3] << 16) | (out[at - 2] << 8) | out[at - 1];
    const crc = ((out[at + 4 + len] << 24) | (out[at + 5 + len] << 16) | (out[at + 6 + len] << 8) | out[at + 7 + len]) >>> 0;
    expect(crc).toBe(crc32(out.subarray(at, at + 4 + len))); // CRC 가 맞아야 PNG 해석기가 받는다
    return out.subarray(at + 4, at + 4 + len);
  }
  const at = buf.indexOf("EXIF", 12);
  if (at < 0) return null;
  const size = out[at + 4] | (out[at + 5] << 8) | (out[at + 6] << 16) | (out[at + 7] << 24);
  return out.subarray(at + 8, at + 8 + size);
}

describe("방향 값만 보존", () => {
  const cases: Array<[string, "image/jpeg" | "image/png" | "image/webp", (t: Uint8Array) => Uint8Array]> = [
    ["JPEG", "image/jpeg", jpegWith],
    ["PNG", "image/png", pngWith],
    ["WebP", "image/webp", (t) => webpWith(t)],
    ["WebP(Exif 머리 붙은 부호기)", "image/webp", (t) => webpWith(cat(EXIF_HEAD, t))],
  ];
  for (const [label, mime, make] of cases)
    for (const big of [false, true])
      it(`${label}${big ? "·큰 끝" : ""}: 방향 1~8 → 2~8은 같은 값 하나만, 1은 넣지 않음, 제조사·GPS 는 없음`, () => {
        for (let v = 1; v <= 8; v++) {
          const src = make(richTiff(v, big));
          expect(readOrientation(mime, src)).toBe(v);
          const out = stripImageMetadata(mime, src)!;
          expect(out, `${label} ${v}`).not.toBeNull();
          expect(has(out, "MAKE-SECRET") || has(out, "GPS-SECRET")).toBe(false);
          const exif = exifOf(mime, out);
          if (v === 1) {
            expect(exif).toBeNull();
            expect(readOrientation(mime, out)).toBeNull();
          } else {
            expect(Buffer.from(exif!).equals(Buffer.from(orientationTiff(v)))).toBe(true); // 26바이트, 항목 1개(방향)뿐
            expect(readOrientation(mime, out)).toBe(v);
          }
          if (mime === "image/webp") {
            expect(out[4] | (out[5] << 8) | (out[6] << 16) | (out[7] << 24)).toBe(out.length - 8);
            expect(out[20] & 0x08).toBe(v === 1 ? 0 : 0x08);
          }
        }
      });

  it("최소 TIFF 는 26바이트, 첫 IFD 항목 1개(0x0112 SHORT 1개), 다음 IFD 없음", () => {
    const t = orientationTiff(6);
    expect(t.length).toBe(26);
    expect(tiffOrientation(t, 0, t.length)).toBe(6);
    expect([...t.subarray(8, 10)]).toEqual([1, 0]);
    expect([...t.subarray(22, 26)]).toEqual([0, 0, 0, 0]);
  });

  it("이상한 EXIF(방향 형식 틀림·범위 밖 값·IFD 위치 넘침·0 값)는 방향 없음으로 보고 메타데이터만 지운다(거절 아님)", () => {
    const bad = [
      cat([0x49, 0x49, 42, 0, 8, 0, 0, 0], [1, 0, 0x12, 0x01, 4, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0]), // LONG 형식
      cat([0x49, 0x49, 42, 0, 8, 0, 0, 0], [1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 9, 0, 0, 0, 0, 0, 0, 0]), // 값 9
      cat([0x49, 0x49, 42, 0, 8, 0, 0, 0], [1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), // 값 0
      cat([0x49, 0x49, 42, 0, 0xff, 0xff, 0, 0], enc("GPS-SECRET")), // IFD 위치 넘침
      cat([0x49, 0x49, 42, 0, 8, 0, 0, 0], [0xff, 0x7f], enc("GPS-SECRET")), // 항목 수 넘침
    ];
    for (const t of bad) {
      const src = jpegWith(t);
      expect(readOrientation("image/jpeg", src)).toBeNull();
      const out = stripImageMetadata("image/jpeg", src)!;
      expect(out).not.toBeNull();
      expect(exifOf("image/jpeg", out)).toBeNull();
      expect(has(out, "GPS-SECRET")).toBe(false);
    }
  });

  describe("O1 PNG eXIf 위치(PNG 제3판 §11.3.4.5: IHDR~IEND 어디든, IDAT 사이는 안 됨, 하나만)", () => {
    const ihdr = pngChunk("IHDR", new Uint8Array(13));
    const idat = (s: string) => pngChunk("IDAT", enc(s));
    const iend = pngChunk("IEND", new Uint8Array(0));
    const exif = (v: number) => pngChunk("eXIf", richTiff(v));
    const check = (src: Uint8Array, want: number | null) => {
      expect(readOrientation("image/png", src)).toBe(want);
      const out = stripImageMetadata("image/png", src)!;
      expect(out).not.toBeNull();
      expect(has(out, "MAKE-SECRET") || has(out, "GPS-SECRET")).toBe(false);
      expect(readOrientation("image/png", out)).toBe(want);
      const e = exifOf("image/png", out);
      if (want === null) expect(e).toBeNull();
      else expect(Buffer.from(e!).equals(Buffer.from(orientationTiff(want)))).toBe(true);
      return out;
    };
    it("IDAT 앞(기존)·IDAT 뒤 IEND 앞(이번 수정) 모두 방향 보존, 결과는 IHDR 바로 뒤로", () => {
      check(cat(SIG, ihdr, exif(6), idat("P1"), iend), 6);
      const out = check(cat(SIG, ihdr, idat("P1"), idat("P2"), exif(8), iend), 8);
      expect(Buffer.from(out).indexOf("eXIf")).toBeLessThan(Buffer.from(out).indexOf("IDAT"));
    });
    it("IDAT 사이 eXIf·eXIf 두 개·CRC 불일치는 방향 없음(정보 제거는 그대로)", () => {
      check(cat(SIG, ihdr, idat("P1"), exif(6), idat("P2"), iend), null);
      check(cat(SIG, ihdr, exif(6), idat("P1"), exif(3), iend), null);
      const bad = exif(6);
      bad[bad.length - 1] ^= 0xff; // CRC 한 바이트 바꿈
      check(cat(SIG, ihdr, idat("P1"), bad, iend), null);
    });
    it("조각 길이가 파일보다 길면(경계 이상) 방향도 결과도 null", () => {
      const broken = cat(SIG, ihdr, idat("P1"), [0, 0, 0xff, 0xff], enc("eXIf"), richTiff(6));
      expect(readOrientation("image/png", broken)).toBeNull();
      expect(stripImageMetadata("image/png", broken)).toBeNull();
    });
  });

  it("VP8X 없는 WebP 는 방향을 넣을 자리가 없어 그대로(방향만 잃음, 다른 정보 없음)", () => {
    const body = cat(riffChunk("VP8L", enc("PIXELS!")), riffChunk("EXIF", richTiff(6)));
    const out = stripImageMetadata("image/webp", cat(enc("RIFF"), le(4 + body.length), enc("WEBP"), body))!;
    expect(has(out, "EXIF") || has(out, "MAKE-SECRET")).toBe(false);
    expect(has(out, "PIXELS!")).toBe(true);
  });
});
