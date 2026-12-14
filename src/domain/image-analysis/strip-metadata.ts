/**
 * IMAGE-ANALYSIS-CONSENT-01(Codex-master msg_e7805150810e): 외부 AI로 보내기 전에 사진 속 부가 정보(촬영 위치·기기·작성자·주석)를 뺀다.
 * 새 의존성 없이 파일 구조만 읽어 메타데이터 블록을 건너뛴다(그림 데이터는 그대로 복사, 다시 압축하지 않음).
 * 구조를 끝까지 읽지 못하면 null — 부르는 쪽은 원본을 보내지 않고 거절한다(빼지 못한 채 보내는 것보다 안전).
 */
import type { ImageAnalysisMime } from ".";
import { readOrientation, withOrientation } from "./orientation";

/** 부가 정보를 모두 지운 뒤, 사진 방향 값(2~8)만 다시 넣는다(IMAGE-ANALYSIS-ORIENT-01, 주인님 8번 승인) */
export function stripImageMetadata(mime: ImageAnalysisMime, bytes: Uint8Array): Uint8Array | null {
  try {
    const clean = mime === "image/jpeg" ? stripJpeg(bytes) : mime === "image/png" ? stripPng(bytes) : stripWebp(bytes);
    return clean && withOrientation(mime, clean, readOrientation(mime, bytes));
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
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf, 0xde]);

/** 남기는 JPEG 블록의 규격 검사(p: 내용 시작, n: 내용 길이 = 블록 길이 - 2) */
function jpegSegOk(m: number, b: Uint8Array, p: number, n: number): boolean {
  if (SOF.has(m)) return n >= 6 && b[p + 5] >= 1 && n === 6 + 3 * b[p + 5]; // SOF·DHP: 정밀도·높이·너비·성분 수 + 성분마다 3
  if (m === 0xda) return n >= 1 && b[p] >= 1 && b[p] <= 4 && n === 1 + 2 * b[p] + 3; // SOS
  if (m === 0xdd || m === 0xdc) return n === 2; // DRI·DNL
  if (m === 0xdf) return n === 1; // EXP
  if (m === 0xcc) return n > 0 && n % 2 === 0; // DAC: 2바이트씩
  if (m === 0xdb) {
    // DQT: [정밀도·번호 1][표 64 또는 128] 반복, 정확히 끝나야 함
    for (let q = 0; q < n; ) {
      const pq = b[p + q] >> 4;
      if (pq > 1) return false;
      q += 1 + (pq ? 128 : 64);
      if (q > n) return false;
    }
    return n > 0;
  }
  if (m === 0xc4) {
    // DHT: [종류·번호 1][개수 16][값 = 개수 합] 반복, 정확히 끝나야 함
    for (let q = 0; q < n; ) {
      if (q + 17 > n) return false;
      let total = 0;
      for (let k = 1; k <= 16; k++) total += b[p + q + k];
      q += 17 + total;
      if (q > n) return false;
    }
    return n > 0;
  }
  if (m === 0xe0) return n >= 14; // JFIF: 이름 5 + 판 2 + 단위 1 + 밀도 4 + 미리보기 크기 2(+화소, 다시 쓸 때 뺀다)
  if (m === 0xee) return n === 12; // Adobe: 이름 5 + 판 2 + 표시 4 + 변환 1
  if (m === 0xe2) return n > 14; // ICC: 이름 12 + 순번 1 + 개수 1 + 프로필
  return false;
}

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
    // QA D2: APP0 은 「JFIF」만(JFXX 는 작은 그림을 담을 수 있다), APP14 는 「Adobe」만, APP2 는 ICC 만 남긴다
    const keep =
      (JPEG_KEEP.has(m) && m !== 0xe0 && m !== 0xee) ||
      (m === 0xe0 && ascii(b, i + 4, 5) === "JFIF\0") ||
      (m === 0xee && ascii(b, i + 4, 5) === "Adobe") ||
      (m === 0xe2 && ascii(b, i + 4, 12) === "ICC_PROFILE\0");
    if (keep) {
      // 남기는 블록도 규격 길이·내용이 맞아야 한다(Master msg_a74b9f12f83b). 이상하면 원본을 보내지 않는다
      if (!jpegSegOk(m, b, i + 4, len - 2)) return null;
      // JFIF 안 미리보기 그림(썸네일 화소)은 크기를 0으로 다시 써서 뺀다
      parts.push(m === 0xe0 ? Uint8Array.from([0xff, 0xe0, 0x00, 0x10, ...b.subarray(i + 4, i + 16), 0x00, 0x00]) : seg);
    }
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
  const seen = new Set<string>();
  let i = 8;
  for (;;) {
    if (i + 12 > b.length) return null;
    const len = ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
    const type = ascii(b, i + 4, 4);
    const end = i + 12 + len;
    if (end > b.length || end <= i) return null;
    if (PNG_KEEP.has(type)) parts.push(b.subarray(i, end));
    seen.add(type);
    i = end;
    // QA D3: 머리(IHDR)·그림(IDAT)이 없으면 보내지 않는다
    if (type === "IEND") return seen.has("IHDR") && seen.has("IDAT") ? concat(parts) : null;
  }
}

/** WebP(RIFF): EXIF·"XMP " 조각을 빼고, VP8X 머리의 EXIF(0x08)·XMP(0x04) 표시를 끄고, RIFF 전체 크기를 다시 쓴다 */
/** 부호 없는 32비트(작은 끝). QA D1: `|` 만 쓰면 0x80000000 이상이 음수가 되어 위치가 뒤로 가 무한 반복했다 */
const u32le = (b: Uint8Array, i: number) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const putU32le = (b: Uint8Array, i: number, v: number) => {
  b[i] = v & 0xff;
  b[i + 1] = (v >>> 8) & 0xff;
  b[i + 2] = (v >>> 16) & 0xff;
  b[i + 3] = (v >>> 24) & 0xff;
};
/** ANMF(움직임 프레임) 안쪽 허용 조각: 투명도·그림만(QA D2: 안쪽 EXIF·XMP·모르는 조각이 남았다) */
const WEBP_FRAME_KEEP = new Set(["ALPH", "VP8 ", "VP8L"]);

/**
 * RIFF 조각 목록을 [start, end) 에서 읽어 허용 조각만 돌려준다. 조각마다 (fourcc, 데이터 시작, 데이터 크기)를 rebuild 로 넘겨 바꿀 수 있다.
 * 구조 이상(크기 넘침·앞으로 나아가지 않음)이면 null.
 */
function webpChunks(b: Uint8Array, start: number, end: number, keep: Set<string>, rebuild: (cc: string, at: number, size: number) => Uint8Array | null) {
  const parts: Uint8Array[] = [];
  const kinds: string[] = [];
  let i = start;
  while (i < end) {
    if (i + 8 > end) return null;
    const cc = ascii(b, i, 4);
    const size = u32le(b, i + 4);
    const next = i + 8 + size + (size & 1);
    if (next > end || next <= i) return null;
    if (keep.has(cc)) {
      const chunk = rebuild(cc, i + 8, size);
      if (!chunk) return null;
      parts.push(chunk);
      kinds.push(cc);
    }
    i = next;
  }
  return { parts, kinds };
}

function stripWebp(b: Uint8Array): Uint8Array | null {
  if (b.length < 12 || ascii(b, 0, 4) !== "RIFF" || ascii(b, 8, 4) !== "WEBP") return null;
  const riffEnd = 8 + u32le(b, 4);
  if (riffEnd > b.length) return null;
  let frames = 0;
  const top = webpChunks(b, 12, riffEnd, WEBP_KEEP, (cc, at, size) => {
    if (cc === "ANMF") {
      // 프레임 머리 16바이트 + 안쪽 조각(허용 목록으로 다시 만든다)
      if (size < 16) return null;
      const inner = webpChunks(b, at + 16, at + size, WEBP_FRAME_KEEP, (_c, a, s) => b.slice(a - 8, a + s + (s & 1)));
      if (!inner || !inner.kinds.some((k) => k === "VP8 " || k === "VP8L")) return null;
      frames++;
      const body = concat([b.subarray(at, at + 16), ...inner.parts]);
      const head = b.slice(at - 8, at);
      putU32le(head, 4, body.length);
      return concat([head, body]);
    }
    const chunk = b.slice(at - 8, at + size + (size & 1));
    if (cc === "VP8X" && size >= 1) chunk[8] &= ~(0x08 | 0x04); // EXIF·XMP 표시 끔
    return chunk;
  });
  // QA D3: 그림(VP8·VP8L 또는 움직임 프레임)이 없으면 보내지 않는다
  if (!top || !(top.kinds.includes("VP8 ") || top.kinds.includes("VP8L") || frames > 0)) return null;
  const body = concat(top.parts);
  const head = b.slice(0, 12);
  putU32le(head, 4, 4 + body.length);
  return concat([head, body]);
}
