import { describe, expect, it } from "vitest";
import { IMAGE_ANALYSIS_LIMITS, IMAGE_ANALYSIS_SEND_NOTICE } from ".";
import { stripImageMetadata } from "./strip-metadata";

/** 합성 바이트로 사진 부가 정보 제거를 확인한다(실제 사진·외부 도구 없음) */
const enc = (s: string) => new TextEncoder().encode(s);
const cat = (...p: (number[] | Uint8Array)[]) => Uint8Array.from(p.flatMap((x) => [...x]));
const has = (b: Uint8Array | null, s: string) => !!b && Buffer.from(b).includes(Buffer.from(s, "latin1"));
const seg = (marker: number, payload: Uint8Array | number[]) => {
  const len = payload.length + 2;
  return cat([0xff, marker, len >> 8, len & 0xff], payload);
};

describe("JPEG", () => {
  const app0 = seg(0xe0, enc("JFIF\0\x01\x01\0\0\x01\0\x01\0\0"));
  const exif = seg(0xe1, enc("Exif\0\0GPS-SECRET-37.5665N"));
  const xmp = seg(0xe1, enc("http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>AUTHOR-SECRET</x:xmpmeta>"));
  const icc = seg(0xe2, enc("ICC_PROFILE\0\x01\x01KEEP-ICC"));
  const mpf = seg(0xe2, enc("MPF\0MPF-SECRET"));
  const iptc = seg(0xed, enc("Photoshop 3.0\0IPTC-SECRET"));
  const com = seg(0xfe, enc("COMMENT-SECRET"));
  const dqt = seg(0xdb, [0, ...Array(64).fill(1)]);
  const sos = seg(0xda, [1, 1, 0, 0, 0x3f, 0]);
  const data = [0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]; // 채움(FF00)·재시작 표지(FFD0) 포함
  const trailer = enc("TRAILING-THUMB-Exif-GPS-SECRET");
  const jpeg = cat([0xff, 0xd8], app0, exif, xmp, icc, mpf, iptc, com, dqt, sos, data, [0xff, 0xd9], trailer);

  it("EXIF·XMP·IPTC·주석·MPF·EOI 뒤 내장 사진을 빼고, JFIF·ICC·양자화표·그림 데이터는 그대로", () => {
    const out = stripImageMetadata("image/jpeg", jpeg)!;
    for (const s of ["GPS-SECRET", "AUTHOR-SECRET", "IPTC-SECRET", "COMMENT-SECRET", "MPF-SECRET", "TRAILING"]) expect(has(out, s), s).toBe(false);
    expect(has(out, "JFIF")).toBe(true);
    expect(has(out, "KEEP-ICC")).toBe(true);
    expect(Buffer.from(out).equals(Buffer.from(cat([0xff, 0xd8], app0, icc, dqt, sos, data, [0xff, 0xd9])))).toBe(true);
    expect([...out.subarray(-2)]).toEqual([0xff, 0xd9]);
  });

  it("부가 정보가 없으면 그대로, 구조가 깨지면 null(원본을 보내지 않음)", () => {
    const plain = cat([0xff, 0xd8], app0, dqt, sos, data, [0xff, 0xd9]);
    expect(Buffer.from(stripImageMetadata("image/jpeg", plain)!).equals(Buffer.from(plain))).toBe(true);
    expect(stripImageMetadata("image/jpeg", cat([0xff, 0xd8], [0xff, 0xe1, 0xff, 0xff], enc("짧음")))).toBeNull(); // 길이가 파일보다 김
    expect(stripImageMetadata("image/jpeg", cat([0xff, 0xd8], app0, sos, data))).toBeNull(); // EOI 없음
    expect(stripImageMetadata("image/jpeg", enc("not-a-jpeg"))).toBeNull();
  });
});

describe("PNG", () => {
  const chunk = (type: string, data: Uint8Array) => cat([0, 0, data.length >> 8, data.length & 0xff], enc(type), data, [1, 2, 3, 4]);
  const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const png = cat(SIG, chunk("IHDR", new Uint8Array(13)), chunk("eXIf", enc("GPS-SECRET")), chunk("tEXt", enc("Author\0AUTHOR-SECRET")), chunk("iTXt", enc("XML:com.adobe.xmp\0XMP-SECRET")), chunk("tIME", new Uint8Array(7)), chunk("IDAT", enc("PIXELS")), chunk("IEND", new Uint8Array(0)), enc("TRAILING-SECRET"));
  it("eXIf·tEXt·iTXt·tIME·IEND 뒤 덧붙임을 빼고 IHDR·IDAT·IEND 는 그대로", () => {
    const out = stripImageMetadata("image/png", png)!;
    for (const s of ["GPS-SECRET", "AUTHOR-SECRET", "XMP-SECRET", "TRAILING-SECRET", "tIME"]) expect(has(out, s), s).toBe(false);
    for (const s of ["IHDR", "IDAT", "PIXELS", "IEND"]) expect(has(out, s), s).toBe(true);
  });
  it("IEND 없거나 길이가 넘치면 null", () => {
    expect(stripImageMetadata("image/png", cat(SIG, chunk("IHDR", new Uint8Array(13))))).toBeNull();
    expect(stripImageMetadata("image/png", cat(SIG, [0, 0, 0xff, 0xff], enc("IDAT")))).toBeNull();
  });
});

describe("WebP", () => {
  const le = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
  const chunk = (cc: string, data: Uint8Array) => cat(enc(cc), le(data.length), data, data.length & 1 ? [0] : []);
  const body = cat(chunk("VP8X", Uint8Array.from([0x08 | 0x04 | 0x10, 0, 0, 0, 0, 0, 0, 0, 0, 0])), chunk("VP8L", enc("PIXELS!")), chunk("EXIF", enc("GPS-SECRET")), chunk("XMP ", enc("XMP-SECRET1")));
  const webp = cat(enc("RIFF"), le(4 + body.length), enc("WEBP"), body);
  it("EXIF·XMP 조각을 빼고 VP8X 표시 비트를 끄고 RIFF 크기를 다시 쓴다(알파 표시는 유지)", () => {
    const out = stripImageMetadata("image/webp", webp)!;
    expect(has(out, "GPS-SECRET") || has(out, "XMP-SECRET")).toBe(false);
    expect(has(out, "PIXELS!")).toBe(true);
    const size = out[4] | (out[5] << 8) | (out[6] << 16) | (out[7] << 24);
    expect(size).toBe(out.length - 8);
    expect(out[20] & 0x0c).toBe(0); // VP8X 데이터 첫 바이트(12+8): EXIF·XMP 꺼짐
    expect(out[20] & 0x10).toBe(0x10); // 알파 표시는 그대로
  });
  it("RIFF 크기가 파일보다 크면 null", () => {
    expect(stripImageMetadata("image/webp", cat(enc("RIFF"), le(9999), enc("WEBP"), body))).toBeNull();
  });
});

describe("안내 문구의 숫자와 실제 한도", () => {
  it("「하루 20회」는 서버·DB 한도(IMAGE_ANALYSIS_LIMITS.dailyRuns, DB 시험이 app.image_analysis_limits 와 대조)와 같다", () => {
    expect(IMAGE_ANALYSIS_LIMITS.dailyRuns).toBe(20);
    expect(IMAGE_ANALYSIS_SEND_NOTICE).toContain(`하루 ${IMAGE_ANALYSIS_LIMITS.dailyRuns}회`);
    expect(IMAGE_ANALYSIS_SEND_NOTICE).toContain("월간 AI 비용 상한");
    expect(IMAGE_ANALYSIS_SEND_NOTICE).toContain("최대 2,000자");
  });
});
