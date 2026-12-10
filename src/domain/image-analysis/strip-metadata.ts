/**
 * IMAGE-ANALYSIS-CONSENT-01(Codex-master msg_e7805150810e): 외부 AI로 보내기 전에 사진 속 부가 정보(촬영 위치·기기·작성자·주석)를 뺀다.
 * 새 의존성 없이 파일 구조만 읽어 메타데이터 블록을 건너뛴다(그림 데이터는 그대로 복사, 다시 압축하지 않음).
 * 구조를 끝까지 읽지 못하면 null — 부르는 쪽은 원본을 보내지 않고 거절한다(빼지 못한 채 보내는 것보다 안전).
 */
import type { ImageAnalysisMime } from ".";

export function stripImageMetadata(mime: ImageAnalysisMime, bytes: Uint8Array): Uint8Array | null {
  try {
    if (mime === "image/jpeg") return stripJpeg(bytes);
    if (mime === "image/png") return stripPng(bytes);
    return stripWebp(bytes);
  } catch {
    return null;
  }
}

const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};
const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));

/**
 * JPEG 허용 표지: SOF0~3·5~7·9~11·13~15, DHT(C4), DAC(CC), SOS(DA), DQT(DB), DNL(DC), DRI(DD), DHP(DE), EXP(DF), APP0(JFIF), APP14(Adobe).
 * 그 밖 APP1~13·15(EXIF·XMP·IPTC·MPF 등), COM, 확장 표지(F0~FD)는 뺀다. ICC(APP2 "ICC_PROFILE")는 따로 남긴다.
 */
const JPEG_KEEP = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf, 0xc4, 0xcc, 0xda, 0xdb, 0xdc, 0xdd, 0xde, 0xdf, 0xe0, 0xee]);
/** WebP 허용 조각: 그림(VP8·VP8L)·확장 머리(VP8X)·투명도(ALPH)·움직임(ANIM·ANMF)·색(ICCP). EXIF·XMP 와 모르는 조각은 뺀다 */
const WEBP_KEEP = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF", "ICCP"]);

/**
 * JPEG: SOS 전 머리 구간에서 APP1(EXIF·XMP)·APP13(IPTC)·COM(주석)·APP3~APP13·APP15 와 ICC 가 아닌 APP2(MPF 등)를 뺀다.
 * APP0(JFIF)·ICC(APP2 "ICC_PROFILE")·APP14(Adobe 색 변환)는 그림을 올바르게 보이는 데 필요해 남긴다.
 * 그림 데이터 뒤 EOI(FFD9)에서 끊어, 뒤에 붙은 내장 사진(MPF 미리보기 등, 그 안의 EXIF 포함)도 보내지 않는다.
 */
function stripJpeg(b: Uint8Array): Uint8Array | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  // 첫 SOS 앞(머리)과 스캔 사이(progressive·multi-scan 에서 DHT·DQT 와 함께 APPn·COM 이 올 수 있음, Master msg_9b22eff03ae7)를
  // 같은 규칙으로 거른다. SOS 뒤 그림 데이터는 다음 표지까지 그대로 복사하고, EOI 에서 끝낸다(뒤 덧붙임은 버림).
  let i = 2;
  let sawScan = false;
  for (;;) {
    if (i + 2 > b.length || b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) {
      i += 1; // 채움 바이트
      continue;
    }
    if (m === 0xd9) {
      if (!sawScan) return null; // 그림 없이 끝
      parts.push(b.subarray(i, i + 2));
      return concat(parts);
    }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) return null; // 길이 없는 표지가 데이터 밖에 나옴: 구조 이상
    if (i + 4 > b.length) return null;
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2 || i + 2 + len > b.length) return null;
    const seg = b.subarray(i, i + 2 + len);
    // 허용 목록: 그림에 필요한 표지만 남긴다(모르는 블록은 정보가 숨어 있을 수 있어 뺀다)
    const keep = JPEG_KEEP.has(m) || (m === 0xe2 && ascii(b, i + 4, 12) === "ICC_PROFILE\0");
    if (keep) parts.push(seg);
    i += 2 + len;
    if (m !== 0xda) continue;
    // SOS 뒤 그림 데이터: FF00(채움)·FFD0~D7(재시작)·FFFF(채움 바이트)는 데이터, 그 밖 FFxx 는 다음 표지
    sawScan = true;
    let j = i;
    for (;;) {
      if (j + 1 >= b.length) return null; // EOI 없이 끝
      if (b[j] === 0xff) {
        const n = b[j + 1];
        if (n === 0x00 || (n >= 0xd0 && n <= 0xd7)) {
          j += 2;
          continue;
        }
        if (n !== 0xff) break;
      }
      j += 1;
    }
    parts.push(b.subarray(i, j));
    i = j;
  }
}

/** PNG: eXIf·tEXt·zTXt·iTXt·tIME 조각을 뺀다(필수 조각과 그림 데이터는 그대로, CRC 는 조각마다 따로라 다시 계산할 필요 없음). IEND 에서 끊는다 */
/** PNG 허용 목록: 그림·투명도·색 정보·APNG 움직임 조각만. eXIf·tEXt·zTXt·iTXt·tIME 와 모르는 조각은 뺀다 */
const PNG_KEEP = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "cHRM", "gAMA", "iCCP", "sBIT", "sRGB", "cICP", "mDCv", "cLLi", "bKGD", "pHYs", "acTL", "fcTL", "fdAT"]);
function stripPng(b: Uint8Array): Uint8Array | null {
  const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (SIG.some((v, k) => b[k] !== v)) return null;
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  let i = 8;
  for (;;) {
    if (i + 12 > b.length) return null;
    const len = ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
    const type = ascii(b, i + 4, 4);
    const end = i + 12 + len;
    if (end > b.length) return null;
    if (PNG_KEEP.has(type)) parts.push(b.subarray(i, end));
    i = end;
    if (type === "IEND") return concat(parts);
  }
}

/** WebP(RIFF): EXIF·"XMP " 조각을 빼고, VP8X 머리의 EXIF(0x08)·XMP(0x04) 표시를 끄고, RIFF 전체 크기를 다시 쓴다 */
function stripWebp(b: Uint8Array): Uint8Array | null {
  if (ascii(b, 0, 4) !== "RIFF" || ascii(b, 8, 4) !== "WEBP") return null;
  const riffEnd = 8 + (b[4] | (b[5] << 8) | (b[6] << 16) | ((b[7] << 24) >>> 0));
  if (riffEnd > b.length) return null;
  const parts: Uint8Array[] = [];
  let i = 12;
  while (i < riffEnd) {
    if (i + 8 > riffEnd) return null;
    const fourcc = ascii(b, i, 4);
    const size = b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | ((b[i + 7] << 24) >>> 0);
    const end = i + 8 + size + (size & 1);
    if (end > riffEnd) return null;
    if (WEBP_KEEP.has(fourcc)) {
      const chunk = b.slice(i, end);
      if (fourcc === "VP8X" && size >= 1) chunk[8] &= ~(0x08 | 0x04);
      parts.push(chunk);
    }
    i = end;
  }
  const body = concat(parts);
  const head = new Uint8Array(12);
  head.set(b.subarray(0, 12));
  const riffSize = 4 + body.length;
  head[4] = riffSize & 0xff;
  head[5] = (riffSize >>> 8) & 0xff;
  head[6] = (riffSize >>> 16) & 0xff;
  head[7] = (riffSize >>> 24) & 0xff;
  return concat([head, body]);
}
