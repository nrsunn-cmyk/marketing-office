/**
 * 업로드 파일 검사. 처음에는 D05(PDF·PNG·JPEG·TXT, 10MB)였고, ASSET-LIB-02(2026-12-09 주인님 결정)로
 * 이미지·음악·영상·문서·파일 분류에 맞춰 형식을 늘리고 한 파일 50MB(Supabase 무료 요금제 최대)로 올렸다.
 * 이름(확장자)만 믿지 않고 파일 앞부분의 실제 내용(시그니처)으로 형식을 확인한다 (T04 형식 위장).
 * SVG·HTML 처럼 브라우저에서 스크립트가 돌 수 있는 형식은 받지 않는다.
 * DB migration 20261209001000_asset_library_v2 의 app.source_mime_ext 와 같은 목록이다.
 */

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

type Sig = "pdf" | "png" | "jpeg" | "gif" | "webp" | "text" | "zip" | "ole" | "isobmff" | "mp3" | "wav" | "webm";

/** 형식 → 허용 확장자(첫 번째가 저장 경로 확장자)·화면 이름·내용 시그니처 */
export const ALLOWED_TYPES = {
  "image/png": { extensions: ["png"], label: "PNG", sig: "png" },
  "image/jpeg": { extensions: ["jpg", "jpeg"], label: "JPEG", sig: "jpeg" },
  "image/gif": { extensions: ["gif"], label: "GIF", sig: "gif" },
  "image/webp": { extensions: ["webp"], label: "WEBP", sig: "webp" },
  "audio/mpeg": { extensions: ["mp3"], label: "MP3", sig: "mp3" },
  "audio/wav": { extensions: ["wav"], label: "WAV", sig: "wav" },
  "audio/mp4": { extensions: ["m4a"], label: "M4A", sig: "isobmff" },
  "video/mp4": { extensions: ["mp4"], label: "MP4", sig: "isobmff" },
  "video/quicktime": { extensions: ["mov"], label: "MOV", sig: "isobmff" },
  "video/webm": { extensions: ["webm"], label: "WEBM", sig: "webm" },
  "application/pdf": { extensions: ["pdf"], label: "PDF", sig: "pdf" },
  "text/plain": { extensions: ["txt"], label: "텍스트", sig: "text" },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { extensions: ["docx"], label: "워드", sig: "zip" },
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { extensions: ["xlsx"], label: "엑셀", sig: "zip" },
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": { extensions: ["pptx"], label: "파워포인트", sig: "zip" },
  "application/x-hwp": { extensions: ["hwp"], label: "한글", sig: "ole" },
  "application/vnd.hancom.hwpx": { extensions: ["hwpx"], label: "한글(HWPX)", sig: "zip" },
  "application/zip": { extensions: ["zip"], label: "ZIP", sig: "zip" },
} as const satisfies Record<string, { extensions: readonly string[]; label: string; sig: Sig }>;

export type AllowedMime = keyof typeof ALLOWED_TYPES;

/** 업로드 안내 문구에 쓰는 형식 목록 */
export const ALLOWED_TYPES_TEXT = "이미지(PNG·JPEG·GIF·WEBP), 음악(MP3·WAV·M4A), 영상(MP4·MOV·WEBM), 문서(PDF·TXT·워드·엑셀·파워포인트·한글), ZIP";

export type FileCheckResult =
  | { ok: true; mime: AllowedMime; extension: string }
  | { ok: false; code: "EMPTY" | "TOO_LARGE" | "UNSUPPORTED_TYPE" | "TYPE_MISMATCH"; message: string };

function startsWith(bytes: Uint8Array, sig: number[], offset = 0): boolean {
  return sig.every((b, i) => bytes[offset + i] === b);
}
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

const SIG_CHECK: Record<Sig, (b: Uint8Array) => boolean> = {
  pdf: (b) => startsWith(b, ascii("%PDF-")),
  png: (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  jpeg: (b) => startsWith(b, [0xff, 0xd8, 0xff]),
  gif: (b) => startsWith(b, ascii("GIF87a")) || startsWith(b, ascii("GIF89a")),
  webp: (b) => startsWith(b, ascii("RIFF")) && startsWith(b, ascii("WEBP"), 8),
  wav: (b) => startsWith(b, ascii("RIFF")) && startsWith(b, ascii("WAVE"), 8),
  // MP4·M4A·MOV: 4번째 바이트부터 상자 이름. 오래된 MOV 는 ftyp 없이 moov·mdat·wide·free 로 시작한다
  isobmff: (b) => ["ftyp", "moov", "mdat", "wide", "free"].some((box) => startsWith(b, ascii(box), 4)),
  webm: (b) => startsWith(b, [0x1a, 0x45, 0xdf, 0xa3]),
  // ID3 꼬리표 또는 MPEG 프레임 동기(11비트 1)
  mp3: (b) => startsWith(b, ascii("ID3")) || (b.length > 1 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0),
  // 워드·엑셀·파워포인트·HWPX·ZIP 은 모두 ZIP 상자(빈 ZIP 포함)
  zip: (b) => startsWith(b, [0x50, 0x4b, 0x03, 0x04]) || startsWith(b, [0x50, 0x4b, 0x05, 0x06]),
  // HWP 5.0 은 OLE 복합 문서
  ole: (b) => startsWith(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  text: isPlainText,
};

/** 내용이 그 형식의 시그니처와 맞는가 */
export function contentMatches(mime: AllowedMime, bytes: Uint8Array): boolean {
  return bytes.length > 0 && SIG_CHECK[ALLOWED_TYPES[mime].sig](bytes);
}

/** NUL·제어 문자 없이 올바른 UTF-8이면 텍스트로 본다. */
function isPlainText(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false;
  for (const b of bytes) {
    if (b === 0x00) return false;
    if (b < 0x09 || (b > 0x0d && b < 0x20 && b !== 0x1b)) return false;
  }
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

export function extensionOf(fileName: string): string {
  const m = /\.([A-Za-z0-9]{1,10})$/.exec(fileName.trim());
  return m ? m[1].toLowerCase() : "";
}

/** 확장자로 형식을 정한다(형식마다 확장자가 겹치지 않는다). 모르면 null */
export function mimeOfFileName(fileName: string): AllowedMime | null {
  const ext = extensionOf(fileName);
  return (Object.keys(ALLOWED_TYPES) as AllowedMime[]).find((m) => (ALLOWED_TYPES[m].extensions as readonly string[]).includes(ext)) ?? null;
}

export function checkUploadFile(fileName: string, bytes: Uint8Array): FileCheckResult {
  if (bytes.length === 0) return { ok: false, code: "EMPTY", message: "빈 파일은 올릴 수 없습니다." };
  if (bytes.length > MAX_UPLOAD_BYTES) {
    return { ok: false, code: "TOO_LARGE", message: "파일은 50MB까지 올릴 수 있습니다." };
  }
  const declared = mimeOfFileName(fileName);
  if (!declared) {
    return { ok: false, code: "UNSUPPORTED_TYPE", message: `올릴 수 있는 형식: ${ALLOWED_TYPES_TEXT}` };
  }
  if (!contentMatches(declared, bytes)) {
    return {
      ok: false,
      code: "TYPE_MISMATCH",
      message: `파일 이름은 ${ALLOWED_TYPES[declared].label}인데 내용이 다른 형식입니다.`,
    };
  }
  return { ok: true, mime: declared, extension: ALLOWED_TYPES[declared].extensions[0] };
}

/** 화면 표시용 파일 이름 정리 (경로 구분자·제어 문자 제거, 길이 제한). 저장소 경로에는 쓰지 않는다. */
export function displayFileName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return (cleaned || "파일").slice(0, 200);
}
