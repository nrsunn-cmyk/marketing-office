import "server-only";
import sharp from "sharp";
import { checkDeckImage, type DeckImageRejectCode } from "./deck-image";

/**
 * AGENCY-P3-DECK-DECODE-01: 제안서(덱)에 넣기 직전 서버에서 이미지를 끝까지 디코딩해 확인하고 PPTX 용 바이트를 만든다.
 * - 먼저 checkDeckImage(머리 검사)로 형식·크기·가로세로를 확인하고, 머리의 가로×세로로 픽셀 수를 디코딩 전에 막는다.
 * - sharp 를 failOn "warning" 으로 열어 본문이 잘리거나 깨진 파일은 거절한다(머리만 멀쩡한 파일 포함).
 * - EXIF 방향대로 돌린 뒤 실제로 보이는 가로세로를 돌려준다. 다시 인코딩하므로 EXIF·위치 정보는 남지 않는다.
 * - 출력은 PPTX 가 받는 PNG·JPEG 만: PNG→PNG, JPEG→JPEG, WebP→알파 있으면 PNG·없으면 JPEG.
 * - 압축 안 된 raw 버퍼는 만들지 않는다. sharp 내부 오류 문구는 밖으로 내보내지 않는다.
 */

/** 디코딩 전에 막는 픽셀 수(가로×세로). 8K(7680×4320≈33M)는 받고 그보다 훨씬 큰 그림은 막는다 */
export const DECK_IMAGE_MAX_PIXELS = 50_000_000;
const JPEG_QUALITY = 92;

export type DeckImageDecodeRejectCode = DeckImageRejectCode | "TOO_MANY_PIXELS" | "DECODE_FAILED";

export type DeckImageDecoded =
  | {
      ok: true;
      /** PPTX 에 넣을 형식 */
      mime: "image/png" | "image/jpeg";
      bytes: Uint8Array;
      /** EXIF 방향을 적용한 뒤 실제로 보이는 가로세로 */
      width: number;
      height: number;
      sourceMime: "image/png" | "image/jpeg" | "image/webp";
      warnings: Array<{ code: "LOW_RESOLUTION"; message: string }>;
    }
  | { ok: false; code: DeckImageDecodeRejectCode; message: string };

/**
 * maxEdge: EXIF 방향을 적용한 뒤 긴 변을 이 값 이하로 줄인다(확대는 안 함). jpegQuality: JPEG 출력 품질.
 * 둘 다 없으면 예전과 같다(축소 없음, 품질 92). 축소·인코딩은 한 번에 한다.
 */
export async function decodeDeckImage(
  fileName: string,
  bytes: Uint8Array,
  opts: { allowSmall?: boolean; maxEdge?: number; jpegQuality?: number } = {},
): Promise<DeckImageDecoded> {
  const { maxEdge, jpegQuality = JPEG_QUALITY } = opts;
  if (maxEdge !== undefined && (!Number.isInteger(maxEdge) || maxEdge < 1)) throw new Error("긴 변 상한 값이 올바르지 않습니다");
  if (!Number.isInteger(jpegQuality) || jpegQuality < 1 || jpegQuality > 100) throw new Error("JPEG 품질 값이 올바르지 않습니다");
  const head = checkDeckImage(fileName, bytes, opts);
  if (!head.ok) return head;
  if (head.width * head.height > DECK_IMAGE_MAX_PIXELS) {
    return { ok: false, code: "TOO_MANY_PIXELS", message: `이미지가 너무 큽니다(${head.width}x${head.height}). ${DECK_IMAGE_MAX_PIXELS.toLocaleString("ko-KR")} 픽셀 이하로 줄여 주세요.` };
  }
  try {
    // 머리와 실제 그림이 달라도 libvips 가 한 번 더 막도록 같은 한도를 건다
    let img = sharp(bytes, { failOn: "warning", limitInputPixels: DECK_IMAGE_MAX_PIXELS }).rotate();
    if (maxEdge !== undefined) img = img.resize({ width: maxEdge, height: maxEdge, fit: "inside", withoutEnlargement: true });
    let png = head.mime === "image/png";
    if (head.mime === "image/webp") png = (await sharp(bytes, { failOn: "warning", limitInputPixels: DECK_IMAGE_MAX_PIXELS }).metadata()).hasAlpha === true;
    const { data, info } = await (png ? img.png() : img.jpeg({ quality: jpegQuality })).toBuffer({ resolveWithObject: true });
    return {
      ok: true,
      mime: png ? "image/png" : "image/jpeg",
      bytes: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
      width: info.width,
      height: info.height,
      sourceMime: head.mime,
      warnings: head.warnings,
    };
  } catch {
    return { ok: false, code: "DECODE_FAILED", message: "이미지를 끝까지 읽지 못했습니다. 파일이 손상되었거나 일부가 잘렸습니다." };
  }
}
