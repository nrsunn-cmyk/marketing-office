import "server-only";
import type { PptxImage } from "@/server/export/pptx";
import { decodeDeckImage, type DeckImageDecodeRejectCode } from "./deck-image-decode";

/**
 * AGENCY-P3-DECK-IMAGES-01: 슬라이드 자리별 그림을 한 장씩 읽어 디코딩하고 buildPptx 의 images 로 넘길 배열을 만든다.
 * - 로더는 자리 순서대로 하나씩만 부른다(동시 디코딩 메모리 피크 방지). 앞 장이 끝나야 다음 로더를 부른다.
 * - 누적 한도는 디코딩·재인코딩한 결과 바이트 합. 넘는 순간 멈추고 뒤 로더는 부르지 않는다.
 * - 실패(한도 초과·손상·로더 오류)면 부분 결과 없이 첫 실패 자리만 알린다. 로더 오류 문구는 밖으로 내보내지 않는다.
 * - 표지(0번 자리)는 비워야 한다. 빈 자리는 null 로 그대로 둔다.
 */

export type DeckImageSlot = null | undefined | {
  fileName: string;
  load: () => Promise<Uint8Array>;
  /** 로고처럼 작아도 되는 그림이면 저해상도 경고를 하지 않는다 */
  allowSmall?: boolean;
};

export type DeckImagesRejectCode = DeckImageDecodeRejectCode | "COVER_IMAGE" | "LOAD_FAILED" | "TOTAL_TOO_LARGE";

export type DeckImagesResult =
  | {
      ok: true;
      images: Array<PptxImage | null>;
      totalBytes: number;
      /** slide 는 1부터 센 슬라이드 번호 */
      warnings: Array<{ slide: number; code: "LOW_RESOLUTION"; message: string }>;
    }
  | { ok: false; slide: number; code: DeckImagesRejectCode; message: string };

export async function collectDeckImages(slots: readonly DeckImageSlot[], opts: { maxTotalBytes: number }): Promise<DeckImagesResult> {
  // 호출하는 쪽 설정 오류는 사용자 입력 문제가 아니므로 예외로 알린다
  if (!Number.isSafeInteger(opts.maxTotalBytes) || opts.maxTotalBytes < 1) throw new Error("maxTotalBytes 는 양의 안전 정수여야 합니다");
  if (slots[0]) return { ok: false, slide: 1, code: "COVER_IMAGE", message: "표지에는 그림을 넣을 수 없습니다." };

  const images: Array<PptxImage | null> = [];
  const warnings: Array<{ slide: number; code: "LOW_RESOLUTION"; message: string }> = [];
  let totalBytes = 0;
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    if (!slot) {
      images.push(null);
      continue;
    }
    const slide = i + 1;
    let bytes: Uint8Array;
    try {
      bytes = await slot.load();
      if (!(bytes instanceof Uint8Array)) throw new Error("not bytes");
    } catch {
      return { ok: false, slide, code: "LOAD_FAILED", message: `${slide}번째 슬라이드 그림을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.` };
    }
    const d = await decodeDeckImage(slot.fileName, bytes, { allowSmall: slot.allowSmall });
    if (!d.ok) return { ok: false, slide, code: d.code, message: `${slide}번째 슬라이드 그림: ${d.message}` };
    totalBytes += d.bytes.length;
    if (totalBytes > opts.maxTotalBytes) {
      return { ok: false, slide, code: "TOTAL_TOO_LARGE", message: `${slide}번째 슬라이드에서 그림 전체 크기 한도를 넘었습니다. 그림 수나 크기를 줄여 주세요.` };
    }
    images.push({ mime: d.mime, bytes: d.bytes, width: d.width, height: d.height });
    for (const w of d.warnings) warnings.push({ slide, code: w.code, message: w.message });
  }
  return { ok: true, images, totalBytes, warnings };
}
