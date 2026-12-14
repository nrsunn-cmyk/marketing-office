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

  it("progressive·multi-scan: 스캔 사이의 APP1·APP13·COM 도 빼고, 스캔 사이 DHT·두 번째 SOS·데이터는 그대로", () => {
    const dht = seg(0xc4, [0x00, 1, ...Array(15).fill(0), 0x05]); // 길이 1 부호 1개(값 5)
    const sos2 = seg(0xda, [1, 1, 0x10, 1, 0x3f, 0]);
    const data2 = [0x78, 0xff, 0x00, 0x9a, 0xff, 0xd7, 0xbc];
    const between = cat(seg(0xe1, enc("Exif\0\0BETWEEN-GPS-SECRET")), seg(0xed, enc("Photoshop 3.0\0BETWEEN-IPTC-SECRET")), seg(0xfe, enc("BETWEEN-COMMENT-SECRET")));
    const prog = cat([0xff, 0xd8], app0, exif, dqt, sos, data, between, dht, [0xff, 0xff], sos2, data2, [0xff, 0xd9], trailer);
    const out = stripImageMetadata("image/jpeg", prog)!;
    for (const s of ["GPS-SECRET", "IPTC-SECRET", "COMMENT-SECRET", "TRAILING"]) expect(has(out, s), s).toBe(false);
    // 블록 사이 채움 바이트(FFFF)는 버리고, 그림 데이터·표는 바이트 그대로
    expect(Buffer.from(out).equals(Buffer.from(cat([0xff, 0xd8], app0, dqt, sos, data, dht, sos2, data2, [0xff, 0xd9])))).toBe(true);
    expect(has(out, String.fromCharCode(0xff, 0xc4))).toBe(true);
    expect([...out.subarray(-2)]).toEqual([0xff, 0xd9]);
  });

  it("QA D2: APP0 은 JFIF 만(JFXX 작은 그림은 뺌), APP14 는 Adobe 만 남긴다", () => {
    const jfxx = seg(0xe0, enc("JFXX\0\x13THUMB-SECRET"));
    const adobe = seg(0xee, enc("Adobe\0\x64\0\0\0\0\x01"));
    const fake14 = seg(0xee, enc("NotAdobe-SECRET"));
    const out = stripImageMetadata("image/jpeg", cat([0xff, 0xd8], app0, jfxx, adobe, fake14, dqt, sos, data, [0xff, 0xd9]))!;
    expect(has(out, "THUMB-SECRET") || has(out, "NotAdobe-SECRET")).toBe(false);
    expect(Buffer.from(out).equals(Buffer.from(cat([0xff, 0xd8], app0, adobe, dqt, sos, data, [0xff, 0xd9])))).toBe(true);
  });

  it("남기는 구조 블록도 규격 검사: DRI·DNL·EXP 길이, SOF 성분 수, DHT·DQT 표 길이가 틀리면 null", () => {
    const base = (extra: Uint8Array) => cat([0xff, 0xd8], app0, extra, dqt, sos, data, [0xff, 0xd9]);
    expect(stripImageMetadata("image/jpeg", base(seg(0xdd, [0, 4])))).not.toBeNull(); // DRI 정상(2바이트)
    expect(stripImageMetadata("image/jpeg", base(seg(0xdd, [0, 4, 9])))).toBeNull(); // DRI 3바이트
    expect(stripImageMetadata("image/jpeg", base(seg(0xdf, [0, 0])))).toBeNull(); // EXP 2바이트
    expect(stripImageMetadata("image/jpeg", base(seg(0xc0, [8, 0, 1, 0, 1, 1, 1, 0x11, 0])))).not.toBeNull(); // SOF 성분 1
    expect(stripImageMetadata("image/jpeg", base(seg(0xc0, [8, 0, 1, 0, 1, 2, 1, 0x11, 0])))).toBeNull(); // 성분 2인데 1개 분량만
    expect(stripImageMetadata("image/jpeg", base(seg(0xc4, [0, 1, ...Array(15).fill(0)])))).toBeNull(); // DHT 값 모자람
    expect(stripImageMetadata("image/jpeg", base(seg(0xdb, [0, ...Array(10).fill(1)])))).toBeNull(); // DQT 표 모자람
    expect(stripImageMetadata("image/jpeg", base(seg(0xee, enc("Adobe\0\x64"))))).toBeNull(); // Adobe 길이 다름
  });

  it("JFIF 안 미리보기 화소(썸네일)는 크기를 0으로 다시 써서 뺀다", () => {
    const thumb = seg(0xe0, [...enc("JFIF\0\x01\x01\0\0\x01\0\x01"), 1, 1, ...enc("THM")]); // 1x1 미리보기 화소 3바이트
    const out = stripImageMetadata("image/jpeg", cat([0xff, 0xd8], thumb, dqt, sos, data, [0xff, 0xd9]))!;
    expect(has(out, "THM")).toBe(false);
    expect([...out.subarray(2, 20)]).toEqual([0xff, 0xe0, 0x00, 0x10, ...enc("JFIF\0\x01\x01\0\0\x01\0\x01"), 0, 0]);
  });

  it("허용 목록 밖 표지(APP5·확장 F0)는 모르는 정보로 보고 뺀다", () => {
    const odd = cat([0xff, 0xd8], app0, seg(0xe5, enc("APP5-SECRET")), seg(0xf0, enc("EXT-SECRET")), dqt, sos, data, [0xff, 0xd9]);
    const out = stripImageMetadata("image/jpeg", odd)!;
    expect(has(out, "APP5-SECRET") || has(out, "EXT-SECRET")).toBe(false);
    expect(Buffer.from(out).equals(Buffer.from(cat([0xff, 0xd8], app0, dqt, sos, data, [0xff, 0xd9])))).toBe(true);
  });

  it("스캔 사이 블록 길이가 넘치거나 데이터 밖에 재시작 표지만 있으면 null", () => {
    expect(stripImageMetadata("image/jpeg", cat([0xff, 0xd8], app0, sos, data, [0xff, 0xe1, 0x7f, 0xff], enc("짧음")))).toBeNull();
    expect(stripImageMetadata("image/jpeg", cat([0xff, 0xd8], app0, [0xff, 0xd0], sos, data, [0xff, 0xd9]))).toBeNull();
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
  it("허용 목록 밖 조각(사설 prVt)은 빼고, 색 정보(sRGB·pHYs)는 남긴다", () => {
    const out = stripImageMetadata("image/png", cat(SIG, chunk("IHDR", new Uint8Array(13)), chunk("sRGB", new Uint8Array(1)), chunk("prVt", enc("PRIVATE-SECRET")), chunk("pHYs", new Uint8Array(9)), chunk("IDAT", enc("PIXELS")), chunk("IEND", new Uint8Array(0))))!;
    expect(has(out, "PRIVATE-SECRET")).toBe(false);
    for (const s of ["sRGB", "pHYs", "PIXELS"]) expect(has(out, s), s).toBe(true);
  });

  it("QA D3: IHDR·IDAT 가 없으면(그림 없음) null", () => {
    expect(stripImageMetadata("image/png", cat(SIG, chunk("IHDR", new Uint8Array(13)), chunk("IEND", new Uint8Array(0))))).toBeNull();
    expect(stripImageMetadata("image/png", cat(SIG, chunk("IDAT", enc("P")), chunk("IEND", new Uint8Array(0))))).toBeNull();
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
  it("허용 목록 밖 조각(모르는 ABCD)도 빼고 RIFF 크기를 맞춘다", () => {
    const b2 = cat(chunk("VP8L", enc("PIXELS!")), chunk("ABCD", enc("UNKNOWN-SECRET")));
    const out = stripImageMetadata("image/webp", cat(enc("RIFF"), le(4 + b2.length), enc("WEBP"), b2))!;
    expect(has(out, "UNKNOWN-SECRET")).toBe(false);
    expect(has(out, "PIXELS!")).toBe(true);
    expect(out[4] | (out[5] << 8) | (out[6] << 16) | (out[7] << 24)).toBe(out.length - 8);
  });

  it("QA D1: 조각 크기가 0x80000000 이상(부호 뒤집힘)이어도 바로 null(무한 반복 없음), RIFF 0xFFFFFFF0 도 null", () => {
    const t0 = Date.now();
    const repro = cat(enc("RIFF"), [0x0c, 0, 0, 0], enc("WEBP"), enc("EXIF"), [0xf8, 0xff, 0xff, 0xff]);
    expect(repro.length).toBe(20);
    expect(stripImageMetadata("image/webp", repro)).toBeNull();
    expect(stripImageMetadata("image/webp", cat(enc("RIFF"), [0xf0, 0xff, 0xff, 0xff], enc("WEBP")))).toBeNull();
    expect(stripImageMetadata("image/webp", cat(enc("RIFF"), le(4 + 8 + 2), enc("WEBP"), enc("VP8L"), [0, 0, 0, 0x80], [1, 2]))).toBeNull();
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it("QA D2: ANMF 안쪽의 EXIF·XMP·모르는 조각을 빼고 ANMF·RIFF 크기를 다시 쓴다", () => {
    const frameHead = new Uint8Array(16);
    const inner = cat(chunk("ALPH", enc("A1")), chunk("VP8L", enc("FRAME-PIXELS")), chunk("EXIF", enc("INNER-GPS-SECRET")), chunk("XMP ", enc("INNER-XMP-SECRET")), chunk("QQQQ", enc("INNER-UNKNOWN")));
    const anim = cat(chunk("VP8X", Uint8Array.from([0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0])), chunk("ANIM", new Uint8Array(6)), chunk("ANMF", cat(frameHead, inner)));
    const out = stripImageMetadata("image/webp", cat(enc("RIFF"), le(4 + anim.length), enc("WEBP"), anim))!;
    for (const s of ["INNER-GPS-SECRET", "INNER-XMP-SECRET", "INNER-UNKNOWN"]) expect(has(out, s), s).toBe(false);
    expect(has(out, "FRAME-PIXELS")).toBe(true);
    expect(has(out, "A1")).toBe(true);
    const at = Buffer.from(out).indexOf("ANMF");
    const anmfSize = out[at + 4] | (out[at + 5] << 8) | (out[at + 6] << 16) | (out[at + 7] << 24);
    expect(at + 8 + anmfSize).toBe(out.length);
    expect(out[4] | (out[5] << 8) | (out[6] << 16) | (out[7] << 24)).toBe(out.length - 8);
  });

  it("QA D3: 그림 조각이 없는 WebP(VP8X 만, 그림 없는 ANMF)는 null", () => {
    const onlyX = chunk("VP8X", new Uint8Array(10));
    expect(stripImageMetadata("image/webp", cat(enc("RIFF"), le(4 + onlyX.length), enc("WEBP"), onlyX))).toBeNull();
    const emptyFrame = cat(onlyX, chunk("ANMF", cat(new Uint8Array(16), chunk("EXIF", enc("X")))));
    expect(stripImageMetadata("image/webp", cat(enc("RIFF"), le(4 + emptyFrame.length), enc("WEBP"), emptyFrame))).toBeNull();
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
