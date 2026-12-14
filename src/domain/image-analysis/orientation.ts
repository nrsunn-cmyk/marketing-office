/**
 * IMAGE-ANALYSIS-ORIENT-01(주인님 표 8번 승인, Codex-master msg_bb626d0e76f4 C안): 사진 방향 값 하나만 보존한다.
 * 원본 EXIF 에서 방향(태그 0x0112, 값 1~8)만 읽고, 메타데이터를 모두 지운 뒤 그 값 하나만 든 26바이트 TIFF 를 다시 넣는다.
 * 위치·기기·작성자 등 다른 정보는 들어가지 않는다. 읽기는 모두 범위 검사를 하고, 이상하면 방향 없음(null)으로 본다.
 */
import type { ImageAnalysisMime } from ".";

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
const EXIF_HEAD = "Exif\0\0";

/** TIFF(EXIF 본체) [start, end) 의 첫 IFD 에서 방향 값을 읽는다. SHORT 1개, 1~8 이 아니면 null */
export function tiffOrientation(b: Uint8Array, start: number, end: number): number | null {
  if (start < 0 || end > b.length || end - start < 8) return null;
  const le = b[start] === 0x49 && b[start + 1] === 0x49;
  const be = b[start] === 0x4d && b[start + 1] === 0x4d;
  if (!le && !be) return null;
  const u16 = (o: number) => (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
  const u32 = (o: number) => (le ? b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24) : (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  if (u16(start + 2) !== 42) return null;
  const ifd = start + u32(start + 4);
  if (ifd < start + 8 || ifd + 2 > end) return null;
  const n = u16(ifd);
  if (ifd + 2 + n * 12 > end) return null;
  for (let k = 0; k < n; k++) {
    const e = ifd + 2 + k * 12;
    if (u16(e) !== 0x0112) continue;
    if (u16(e + 2) !== 3 || u32(e + 4) !== 1) return null;
    const v = u16(e + 8);
    return v >= 1 && v <= 8 ? v : null;
  }
  return null;
}

/** 원본 파일에서 방향 값을 찾는다(JPEG APP1 Exif, PNG eXIf, WebP EXIF). 없거나 이상하면 null */
export function readOrientation(mime: ImageAnalysisMime, b: Uint8Array): number | null {
  try {
    if (mime === "image/jpeg") {
      if (b[0] !== 0xff || b[1] !== 0xd8) return null;
      for (let i = 2; i + 4 <= b.length; ) {
        if (b[i] !== 0xff) return null;
        const m = b[i + 1];
        if (m === 0xff) {
          i += 1;
          continue;
        }
        if (m === 0xda || m === 0xd9) return null; // 그림 데이터 전까지만 본다
        const len = (b[i + 2] << 8) | b[i + 3];
        if (len < 2 || i + 2 + len > b.length) return null;
        if (m === 0xe1 && len >= 8 && ascii(b, i + 4, 6) === EXIF_HEAD) return tiffOrientation(b, i + 10, i + 2 + len);
        i += 2 + len;
      }
      return null;
    }
    if (mime === "image/png") {
      // PNG 제3판 §11.3.4.5: eXIf 는 IHDR 과 IEND 사이 어디든(IDAT 앞·뒤) 가능, IDAT 조각들 사이는 안 됨, 하나만.
      // 규격 위반(IDAT 사이·두 개 이상)이나 CRC 불일치면 방향 없음(null). 메타데이터 제거는 그대로 한다.
      let found: { at: number; len: number } | null = null;
      let count = 0;
      let prev = "";
      let afterIdatExif = false; // 직전 IDAT 뒤에 바로 eXIf 가 왔는지(다음이 IDAT 면 「IDAT 사이」)
      for (let i = 8; i + 12 <= b.length; ) {
        const len = ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
        const type = ascii(b, i + 4, 4);
        const end = i + 12 + len;
        if (end > b.length || end <= i) return null;
        if (type === "IDAT" && afterIdatExif) return null; // IDAT 사이 eXIf
        if (type === "eXIf") {
          count++;
          found = { at: i, len };
          afterIdatExif = prev === "IDAT";
        } else if (type !== "IDAT") afterIdatExif = false;
        if (type === "IEND") {
          if (count !== 1 || !found) return null;
          const crc = ((b[found.at + 8 + found.len] << 24) | (b[found.at + 9 + found.len] << 16) | (b[found.at + 10 + found.len] << 8) | b[found.at + 11 + found.len]) >>> 0;
          if (crc !== crc32(b.subarray(found.at + 4, found.at + 8 + found.len))) return null;
          return tiffOrientation(b, found.at + 8, found.at + 8 + found.len);
        }
        prev = type;
        i = end;
      }
      return null; // IEND 없음
    }
    const riffEnd = Math.min(b.length, 8 + ((b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] << 24)) >>> 0));
    for (let i = 12; i + 8 <= riffEnd; ) {
      const size = (b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | (b[i + 7] << 24)) >>> 0;
      const next = i + 8 + size + (size & 1);
      if (next > riffEnd || next <= i) return null;
      if (ascii(b, i, 4) === "EXIF") {
        const start = ascii(b, i + 8, 6) === EXIF_HEAD ? i + 14 : i + 8; // 앞에 "Exif\0\0" 를 붙이는 부호기도 있다
        return tiffOrientation(b, start, i + 8 + size);
      }
      i = next;
    }
    return null;
  } catch {
    return null;
  }
}

/** 방향 값 하나만 든 TIFF(작은 끝, IFD 1개·항목 1개, 다음 IFD 없음) — 26바이트 */
export const orientationTiff = (v: number) =>
  Uint8Array.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, v, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (d: Uint8Array) => {
  let c = 0xffffffff;
  for (const x of d) c = CRC_TABLE[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const be32 = (v: number) => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
const le32 = (v: number) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
const cat = (...p: (Uint8Array | number[])[]) => Uint8Array.from(p.flatMap((x) => [...x]));

/**
 * 메타데이터를 지운 파일(stripImageMetadata 결과)에 방향 값만 다시 넣는다. 2~8 일 때만(1 은 넣을 필요 없음).
 * JPEG: SOI(+APP0 JFIF) 뒤 APP1 "Exif". PNG: IHDR 뒤 eXIf(CRC 포함). WebP: VP8X 가 있을 때만 EXIF 표시를 켜고 끝에 EXIF 조각.
 * 넣을 자리가 없으면(예: VP8X 없는 WebP) 그대로 돌려준다 — 방향만 잃고 다른 정보는 여전히 없다.
 */
export function withOrientation(mime: ImageAnalysisMime, b: Uint8Array, v: number | null): Uint8Array {
  if (v === null || v < 2 || v > 8) return b;
  const t = orientationTiff(v);
  if (mime === "image/jpeg") {
    let at = 2;
    if (b[2] === 0xff && b[3] === 0xe0) at = 4 + ((b[4] << 8) | b[5]); // APP0 JFIF 는 SOI 바로 뒤에 둔다
    const app1 = cat([0xff, 0xe1, 0x00, 2 + 6 + t.length], [...EXIF_HEAD].map((c) => c.charCodeAt(0)), t);
    return cat(b.subarray(0, at), app1, b.subarray(at));
  }
  if (mime === "image/png") {
    if (ascii(b, 12, 4) !== "IHDR") return b;
    const at = 8 + 12 + ((b[8] << 24) | (b[9] << 16) | (b[10] << 8) | b[11]);
    const body = cat([..."eXIf"].map((c) => c.charCodeAt(0)), t);
    return cat(b.subarray(0, at), be32(t.length), body, be32(crc32(body)), b.subarray(at));
  }
  if (ascii(b, 12, 4) !== "VP8X") return b;
  const out = cat(b, [..."EXIF"].map((c) => c.charCodeAt(0)), le32(t.length), t);
  out[20] |= 0x08; // VP8X 표시: EXIF 있음
  const riff = le32(out.length - 8);
  out.set(riff, 4);
  return out;
}
