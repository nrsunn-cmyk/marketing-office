import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { DECK_IMAGE_MAX_PIXELS, decodeDeckImage } = await import("./deck-image-decode");

/** AGENCY-P3-DECK-DECODE-01: sharp 로 실제 인코딩한 파일로만 시험(외부 호출 없음) */
function noise(w: number, h: number, channels: 3 | 4 = 3) {
  const buf = Buffer.alloc(w * h * channels);
  let x = 12345;
  for (let i = 0; i < buf.length; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    buf[i] = channels === 4 && i % 4 === 3 ? 128 : x >>> 23;
  }
  return sharp(buf, { raw: { width: w, height: h, channels } });
}

const decoded = async (name: string, b: Uint8Array, opts?: { allowSmall?: boolean }) => {
  const r = await decodeDeckImage(name, b, opts);
  expect(r.ok, `${name}: ${JSON.stringify(r.ok ? { ...r, bytes: r.bytes.length } : r)}`).toBe(true);
  if (!r.ok) throw new Error("unreachable");
  const meta = await sharp(r.bytes).metadata();
  return { r, meta };
};

describe("정상 파일: 끝까지 디코딩하고 PPTX 용 PNG·JPEG 로", () => {
  it("PNG→PNG, JPEG→JPEG, 결과 바이트의 실제 형식·크기가 돌려준 값과 같음", async () => {
    const p = await decoded("a.png", await noise(1200, 900).png().toBuffer());
    expect([p.r.mime, p.r.sourceMime, p.r.width, p.r.height]).toEqual(["image/png", "image/png", 1200, 900]);
    expect([p.meta.format, p.meta.width, p.meta.height]).toEqual(["png", 1200, 900]);
    const j = await decoded("a.jpg", await noise(1280, 720).jpeg().toBuffer());
    expect([j.r.mime, j.meta.format, j.meta.width, j.meta.height]).toEqual(["image/jpeg", "jpeg", 1280, 720]);
    expect(j.r.warnings).toEqual([]);
  });

  it("WebP 는 알파 없으면 JPEG, 알파 있으면 PNG(알파 유지)", async () => {
    const plain = await decoded("a.webp", await noise(1000, 600).webp().toBuffer());
    expect([plain.r.mime, plain.r.sourceMime, plain.meta.format]).toEqual(["image/jpeg", "image/webp", "jpeg"]);
    const alpha = await decoded("a.webp", await noise(1000, 600, 4).webp().toBuffer());
    expect([alpha.r.mime, alpha.meta.format, alpha.meta.hasAlpha]).toEqual(["image/png", "png", true]);
    const lossless = await decoded("a.webp", await noise(300, 200).webp({ lossless: true }).toBuffer(), { allowSmall: true });
    expect([lossless.r.width, lossless.r.height, lossless.r.warnings]).toEqual([300, 200, []]);
  });

  it("EXIF 방향 6(JPEG)·3(WebP)·8(PNG)은 돌린 뒤 보이는 가로세로, 결과에 방향·EXIF 없음", async () => {
    const j6 = await decoded("a.jpg", await noise(1200, 800).withMetadata({ orientation: 6 }).jpeg().toBuffer());
    expect([j6.r.width, j6.r.height, j6.meta.width, j6.meta.height]).toEqual([800, 1200, 800, 1200]);
    expect(j6.meta.orientation).toBeUndefined();
    expect(j6.meta.exif).toBeUndefined();
    const w3 = await decoded("a.webp", await noise(1200, 800).withMetadata({ orientation: 3 }).webp().toBuffer());
    expect([w3.r.width, w3.r.height, w3.meta.orientation]).toEqual([1200, 800, undefined]);
    const p8 = await decoded("a.png", await noise(1200, 800).withMetadata({ orientation: 8 }).png().toBuffer());
    expect([p8.r.width, p8.r.height]).toEqual([800, 1200]);
  });

  it("저해상도 경고는 머리 검사 그대로(로고는 경고 없음)", async () => {
    const small = await decoded("a.png", await noise(400, 300).png().toBuffer());
    expect(small.r.warnings.map((w) => w.code)).toEqual(["LOW_RESOLUTION"]);
    const logo = await decoded("logo.png", await noise(400, 300, 4).png().toBuffer(), { allowSmall: true });
    expect(logo.r.warnings).toEqual([]);
  });
});

describe("손상·위험 입력은 예외 없이 거절, 내부 오류 문구는 숨김", () => {
  const reject = async (name: string, b: Uint8Array) => {
    const r = await decodeDeckImage(name, b);
    expect(r.ok, name).toBe(false);
    if (r.ok) throw new Error("unreachable");
    expect(r.message).toMatch(/[가-힣]/);
    // 디코딩 실패는 고정 문구만(sharp·libvips 내부 오류 문구가 섞이지 않음)
    if (r.code === "DECODE_FAILED") expect(r.message).toBe("이미지를 끝까지 읽지 못했습니다. 파일이 손상되었거나 일부가 잘렸습니다.");
    return r.code;
  };

  it("QA 손상 본문 5종(머리 검사는 통과하던 파일)은 DECODE_FAILED", async () => {
    const png = await noise(1200, 900).png().toBuffer();
    const jpg = await noise(1200, 900).jpeg().toBuffer();
    const webp = await noise(1200, 900).webp().toBuffer();
    const idat = Buffer.from(png);
    const at = idat.indexOf(Buffer.from("IDAT"));
    for (let k = at + 8; k < at + 200; k++) idat[k] ^= 0xff;
    const cases: Array<[string, string, Uint8Array]> = [
      ["PNG IHDR 뒤 잘림", "a.png", png.subarray(0, 40)],
      ["JPEG SOF 뒤 잘림", "a.jpg", jpg.subarray(0, jpg.indexOf(Buffer.from([0xff, 0xda])))],
      ["JPEG 본문 절반 잘림", "a.jpg", jpg.subarray(0, Math.floor(jpg.length / 2))],
      ["WebP 본문 절반 잘림", "a.webp", webp.subarray(0, Math.floor(webp.length / 2))],
      ["PNG IDAT 훼손", "a.png", idat],
    ];
    for (const [label, name, b] of cases) expect(await reject(name, b), label).toBe("DECODE_FAILED");
  });

  it("머리 검사 거절은 같은 코드로 그대로(디코딩 안 함)", async () => {
    expect(await reject("a.png", await noise(100, 100).jpeg().toBuffer())).toBe("TYPE_MISMATCH");
    expect(await reject("a.gif", await noise(100, 100).gif().toBuffer())).toBe("NOT_DECK_IMAGE");
    expect(await reject("a.png", new Uint8Array(0))).toBe("EMPTY");
  });

  it("픽셀 수는 디코딩 전에 머리 값으로 막음(머리만 큰 작은 파일)", async () => {
    expect(DECK_IMAGE_MAX_PIXELS).toBe(50_000_000);
    const png = Buffer.from(await noise(10, 10).png().toBuffer());
    png.writeUInt32BE(10000, 16); // IHDR 가로
    png.writeUInt32BE(5001, 20); // IHDR 세로 → 50,010,000
    expect(await reject("a.png", png)).toBe("TOO_MANY_PIXELS");
    png.writeUInt32BE(5000, 20); // 정확히 5천만: 머리 한도는 통과, 실제 그림과 달라 디코딩에서 거절
    expect(await reject("a.png", png)).toBe("DECODE_FAILED");
  });

  it("끝에 쓰레기가 붙은 PNG 는 그림이 온전하므로 통과(QA 관찰과 같음)", async () => {
    const png = await noise(1200, 900).png().toBuffer();
    const r = await decoded("a.png", Buffer.concat([png, Buffer.alloc(1024, 7)]));
    expect([r.r.width, r.r.height]).toEqual([1200, 900]);
  });
});
