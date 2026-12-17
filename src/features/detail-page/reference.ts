import { checkUploadFile, displayFileName, mimeOfFileName } from "@/domain/assets/file-check";

export const MAX_CAPTURE_BYTES = 5 * 1024 * 1024;
export const MAX_STRUCTURE_LENGTH = 2000;
export const MAX_DIRECTION_LENGTH = 1000;

export async function checkDetailPageCapture(file: File) {
  const mime = mimeOfFileName(file.name);
  if (mime !== "image/png" && mime !== "image/jpeg" && mime !== "image/webp") {
    return { ok: false, message: "PNG·JPEG·WebP 이미지를 선택해 주세요." } as const;
  }
  if (file.size > MAX_CAPTURE_BYTES) {
    return { ok: false, message: "화면 캡처는 5MB까지 선택할 수 있습니다." } as const;
  }
  // 형식 검증에는 파일 앞부분만 읽으면 된다.
  const header = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const result = checkUploadFile(file.name, header);
  if (!result.ok) return result;
  return { ok: true, fileName: displayFileName(file.name), mime } as const;
}

type ReferenceInput = {
  captureName?: string;
  structure?: string;
  direction?: string;
};

type DetailPageReference = {
  version: 1;
  capture?: { name: string; review: "manual" };
  structure?: string;
  direction?: string;
};

export function withDetailPageReference<T extends object>(
  brief: T, input: ReferenceInput,
): T & { reference?: DetailPageReference } {
  const captureName = input.captureName?.trim();
  const structure = input.structure?.trim().slice(0, MAX_STRUCTURE_LENGTH);
  const direction = input.direction?.trim().slice(0, MAX_DIRECTION_LENGTH);
  if (!captureName && !structure && !direction) return brief;

  return {
    ...brief,
    reference: {
      version: 1 as const,
      ...(captureName && { capture: { name: displayFileName(captureName), review: "manual" as const } }),
      ...(structure && { structure }),
      ...(direction && { direction }),
    },
  };
}
