import { checkUploadFile } from "@/domain/assets/file-check";
import { isImageAnalysisMime, type ImageAnalysisMime } from "@/domain/image-analysis";

/**
 * AGENCY-P3-DECK-IMAGE-01: 제안서(덱)에 넣을 이미지의 실제 형식과 가로세로 확인. 순수 함수(DB·외부 호출·새 의존성 없음).
 * - 형식·크기(50MB)·이름과 내용 불일치는 기존 업로드 검사(checkUploadFile)를 그대로 쓴다.
 * - 덱에 넣는 형식은 PNG·JPEG·WebP 만(명세 ALLOWED_EXT png·jpg·jpeg·webp = 이미지 분석 허용 형식과 같음). GIF 등은 거절.
 * - 가로세로는 파일 머리에서만 읽는다. 잘렸거나 크기 칸이 0·규격 밖이면 예외 없이 거절한다.
 * - 저해상도 경고: 명세 validate_manifest 와 같이 긴 변이 1000px 미만이면 경고(로고는 allowSmall 로 경고 없음). 1000px 은 통과.
 */

export const DECK_IMAGE_MIN_LONG_SIDE = 1000;

export type DeckImageRejectCode =
  | "EMPTY"
  | "TOO_LARGE"
  | "UNSUPPORTED_TYPE"
  | "TYPE_MISMATCH"
  | "NOT_DECK_IMAGE"
  | "HEADER_TRUNCATED"
  | "SIZE_INVALID";

export type DeckImageCheck =
  | { ok: true; mime: ImageAnalysisMime; width: number; height: number; warnings: Array<{ code: "LOW_RESOLUTION"; message: string }> }
  | { ok: false; code: DeckImageRejectCode; message: string };

type Size = { width: number; height: number } | "truncated" | "invalid";

const be16 = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const be32 = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const le16 = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const le24 = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const le32 = (b: Uint8Array, i: number) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

/** PNG: 서명 8바이트 바로 뒤 첫 덩어리가 IHDR(길이 13)이어야 한다. 가로·세로 1 ~ 2^31-1 (PNG 규격) */
function pngSize(b: Uint8Array): Size {
  if (b.length < 24) return "truncated";
  if (be32(b, 8) !== 13 || ascii(b, 12, 4) !== "IHDR") return "invalid";
  const width = be32(b, 16);
  const height = be32(b, 20);
  return width >= 1 && height >= 1 && width <= 0x7fffffff && height <= 0x7fffffff ? { width, height } : "invalid";
}

// 크기가 들어 있는 SOF 표식(C4 DHT·C8 JPG·CC DAC 은 제외)
const JPEG_SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

/** JPEG: 구간을 차례로 건너며 첫 SOF 에서 높이·너비(각 1 ~ 65535)를 읽는다. 길이가 파일 밖을 가리키면 잘림 */
function jpegSize(b: Uint8Array): Size {
  let p = 2;
  for (;;) {
    if (p >= b.length) return "truncated";
    if (b[p] !== 0xff) return "invalid";
    while (p < b.length && b[p] === 0xff) p++; // 채움 바이트
    if (p >= b.length) return "truncated";
    const m = b[p++];
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) continue; // 길이 없는 표식
    if (m === 0xd8 || m === 0xd9 || m === 0xda) return "invalid"; // SOF 전에 새 시작·끝·화면 자료
    if (p + 2 > b.length) return "truncated";
    const len = be16(b, p);
    if (len < 2) return "invalid";
    if (JPEG_SOF.has(m)) {
      if (len < 8) return "invalid";
      if (p + 7 > b.length) return "truncated";
      const height = be16(b, p + 3);
      const width = be16(b, p + 5);
      return width >= 1 && height >= 1 ? { width, height } : "invalid";
    }
    p += len;
  }
}

/** WebP: RIFF·WEBP 뒤 첫 덩어리(VP8·VP8L·VP8X)의 머리에서 읽는다 */
function webpSize(b: Uint8Array): Size {
  if (b.length < 20) return "truncated";
  const riffSize = le32(b, 4);
  const kind = ascii(b, 12, 4);
  const chunkSize = le32(b, 16);
  if (riffSize < 12 || chunkSize > riffSize - 12) return "invalid"; // 덩어리가 RIFF 크기보다 큼
  const need = (n: number): Size | null => (chunkSize < n ? "invalid" : b.length < 20 + n ? "truncated" : null);
  if (kind === "VP8 ") {
    const bad = need(10);
    if (bad) return bad;
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return "invalid"; // 키 프레임 시작 부호
    const width = le16(b, 26) & 0x3fff;
    const height = le16(b, 28) & 0x3fff;
    return width >= 1 && height >= 1 ? { width, height } : "invalid";
  }
  if (kind === "VP8L") {
    const bad = need(5);
    if (bad) return bad;
    if (b[20] !== 0x2f) return "invalid";
    const bits = le32(b, 21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (kind === "VP8X") {
    const bad = need(10);
    if (bad) return bad;
    const width = le24(b, 24) + 1;
    const height = le24(b, 27) + 1;
    // 캔버스 가로×세로는 2^32-1 이하(WebP 규격)
    return width * height <= 0xffffffff ? { width, height } : "invalid";
  }
  return "invalid";
}

const READERS: Record<ImageAnalysisMime, (b: Uint8Array) => Size> = { "image/png": pngSize, "image/jpeg": jpegSize, "image/webp": webpSize };

export function checkDeckImage(fileName: string, bytes: Uint8Array, opts: { allowSmall?: boolean } = {}): DeckImageCheck {
  const up = checkUploadFile(fileName, bytes);
  if (!up.ok) return { ok: false, code: up.code, message: up.message };
  if (!isImageAnalysisMime(up.mime)) {
    return { ok: false, code: "NOT_DECK_IMAGE", message: "제안서에는 PNG·JPEG·WEBP 이미지만 넣을 수 있습니다." };
  }
  const size = READERS[up.mime](bytes);
  if (size === "truncated") return { ok: false, code: "HEADER_TRUNCATED", message: "이미지 파일이 잘려 있어 크기를 읽을 수 없습니다." };
  if (size === "invalid") return { ok: false, code: "SIZE_INVALID", message: "이미지 파일이 손상되었거나 크기 정보가 올바르지 않습니다." };
  const warnings: Array<{ code: "LOW_RESOLUTION"; message: string }> = [];
  if (!opts.allowSmall && Math.max(size.width, size.height) < DECK_IMAGE_MIN_LONG_SIDE) {
    warnings.push({ code: "LOW_RESOLUTION", message: `해상도가 낮습니다(${size.width}x${size.height}). 긴 변 ${DECK_IMAGE_MIN_LONG_SIDE}px 이상을 권장합니다.` });
  }
  return { ok: true, mime: up.mime, width: size.width, height: size.height, warnings };
}
