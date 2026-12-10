import { describe, expect, it } from "vitest";
import { ALLOWED_TYPES, checkUploadFile, contentMatches, displayFileName, MAX_UPLOAD_BYTES, type AllowedMime } from "./file-check";

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const TXT = new TextEncoder().encode("회사 소개\n천연 발효 식빵\r\n");
const EXE = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03]);

const a = (t: string) => [...t].map((c) => c.charCodeAt(0));
const GIF = new Uint8Array([...a("GIF89a"), 1, 0]);
const WEBP = new Uint8Array([...a("RIFF"), 0, 0, 0, 0, ...a("WEBPVP8 ")]);
const WAV = new Uint8Array([...a("RIFF"), 0, 0, 0, 0, ...a("WAVEfmt ")]);
const MP4 = new Uint8Array([0, 0, 0, 0x18, ...a("ftypisom")]);
const MOV_OLD = new Uint8Array([0, 0, 0, 8, ...a("wide")]);
const WEBM = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f]);
const MP3_ID3 = new Uint8Array([...a("ID3"), 3, 0]);
const MP3_FRAME = new Uint8Array([0xff, 0xfb, 0x90, 0x00]);
const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14]);
const OLE = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

/** 형식마다 맞는 내용 하나 */
const SAMPLE: Record<AllowedMime, Uint8Array> = {
  "image/png": PNG, "image/jpeg": JPG, "image/gif": GIF, "image/webp": WEBP,
  "audio/mpeg": MP3_ID3, "audio/wav": WAV, "audio/mp4": MP4,
  "video/mp4": MP4, "video/quicktime": MOV_OLD, "video/webm": WEBM,
  "application/pdf": PDF, "text/plain": TXT,
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ZIP,
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ZIP,
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ZIP,
  "application/x-hwp": OLE, "application/vnd.hancom.hwpx": ZIP, "application/zip": ZIP,
};

describe("내용으로 형식 판정", () => {
  it.each(Object.keys(ALLOWED_TYPES) as AllowedMime[])("%s: 맞는 내용 통과, 실행 파일·빈 내용 거절", (mime) => {
    expect(contentMatches(mime, SAMPLE[mime])).toBe(true);
    expect(contentMatches(mime, EXE)).toBe(false);
    expect(contentMatches(mime, new Uint8Array())).toBe(false);
  });
  it("MP3 는 프레임 동기로 시작해도 통과, 깨진 UTF-8 은 텍스트가 아니다", () => {
    expect(contentMatches("audio/mpeg", MP3_FRAME)).toBe(true);
    expect(contentMatches("text/plain", new Uint8Array([0xc3, 0x28]))).toBe(false);
  });
});

describe("T04 업로드 검사", () => {
  it.each([
    ["소개서.pdf", PDF, "application/pdf", "pdf"],
    ["logo.PNG", PNG, "image/png", "png"],
    ["photo.jpeg", JPG, "image/jpeg", "jpg"],
    ["photo.jpg", JPG, "image/jpeg", "jpg"],
    ["memo.txt", TXT, "text/plain", "txt"],
    ["보고서.docx", ZIP, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"],
    ["기획.HWP", OLE, "application/x-hwp", "hwp"],
    ["노래.mp3", MP3_FRAME, "audio/mpeg", "mp3"],
    ["영상.mov", MOV_OLD, "video/quicktime", "mov"],
  ])("%s 허용", (name, bytes, mime, extension) => {
    expect(checkUploadFile(name, bytes)).toEqual({ ok: true, mime, extension });
  });

  it.each([
    ["가짜.pdf (실제 exe)", "fake.pdf", EXE, "TYPE_MISMATCH"],
    ["가짜.png (실제 pdf)", "fake.png", PDF, "TYPE_MISMATCH"],
    ["가짜.txt (실제 png)", "fake.txt", PNG, "TYPE_MISMATCH"],
    ["실행 파일", "setup.exe", EXE, "UNSUPPORTED_TYPE"],
    ["확장자 없음", "README", TXT, "UNSUPPORTED_TYPE"],
    ["가짜 워드 (실제 pdf)", "doc.docx", PDF, "TYPE_MISMATCH"],
    ["SVG 는 받지 않음", "logo.svg", TXT, "UNSUPPORTED_TYPE"],
    ["가짜.mp4 (실제 zip)", "clip.mp4", ZIP, "TYPE_MISMATCH"],
    ["이중 확장자", "invoice.pdf.exe", PDF, "UNSUPPORTED_TYPE"],
    ["빈 파일", "empty.pdf", new Uint8Array(), "EMPTY"],
  ])("%s 거절", (_label, name, bytes, code) => {
    const r = checkUploadFile(name, bytes);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe(code);
  });

  it("50MB는 허용, 1바이트라도 넘으면 거절", () => {
    const exact = new Uint8Array(MAX_UPLOAD_BYTES);
    exact.set(PDF);
    expect(checkUploadFile("big.pdf", exact).ok).toBe(true);
    const over = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    over.set(PDF);
    const r = checkUploadFile("big.pdf", over);
    expect(!r.ok && r.code).toBe("TOO_LARGE");
  });
});

describe("표시용 파일 이름", () => {
  it.each([
    ["소개서.pdf", "소개서.pdf"],
    ["C:\\Users\\me\\소개서.pdf", "소개서.pdf"],
    ["../../etc/passwd", "passwd"],
    ["a\u0000b\nc.txt", "abc.txt"],
    ["   ", "파일"],
  ])("%j → %j", (input, expected) => {
    expect(displayFileName(input)).toBe(expected);
  });
});
