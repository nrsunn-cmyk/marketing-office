import { describe, expect, it } from "vitest";
import { crc32, zipBytes } from "./lib/zip";
import { buildCardnewsPostRequest } from "./lib/instaPost";
import { kstLocalToIso } from "./lib/schedule";

describe("카드뉴스 ZIP(jszip 대신 직접 만든 무압축 ZIP)", () => {
  it("CRC32 표준값", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("목록(중앙 디렉터리)을 따라가면 넣은 이름·내용이 그대로 나온다", () => {
    const files = [
      { name: "카드-01.png", data: new Uint8Array([1, 2, 3]) },
      { name: "b.png", data: new Uint8Array(1000).fill(7) },
    ];
    const z = zipBytes(files);
    const v = new DataView(z.buffer);
    const eocd = z.length - 22;
    expect(v.getUint32(eocd, true)).toBe(0x06054b50);
    expect(v.getUint16(eocd + 10, true)).toBe(2);
    let p = v.getUint32(eocd + 16, true);
    const dec = new TextDecoder();
    for (const f of files) {
      expect(v.getUint32(p, true)).toBe(0x02014b50);
      const nameLen = v.getUint16(p + 28, true);
      const size = v.getUint32(p + 24, true);
      const local = v.getUint32(p + 42, true);
      expect(dec.decode(z.subarray(p + 46, p + 46 + nameLen))).toBe(f.name);
      expect(v.getUint32(local, true)).toBe(0x04034b50);
      const start = local + 30 + v.getUint16(local + 26, true);
      expect(z.subarray(start, start + size)).toEqual(f.data);
      expect(v.getUint32(p + 16, true)).toBe(crc32(f.data));
      p += 46 + nameLen;
    }
  });
});

describe("카드뉴스 인스타 게시 요청(AUTOKIT-CARDNEWS-02)", () => {
  const uid = "11111111-2222-3333-4444-555555555555";
  const origin = "https://abc.supabase.co";
  const img = (n: number, owner = uid) => `${origin}/storage/v1/object/public/autokit-post-images/${owner}/insta/0000000${n}-aaaa-bbbb-cccc-dddddddddddd.jpg`;
  const now = Date.UTC(2026, 11, 15, 0, 0);

  it("즉시 게시: 본인 인스타 이미지·캡션이면 통과하고 캡션 앞뒤 공백을 지운다", () => {
    const r = buildCardnewsPostRequest({ imageUrls: [img(1), img(2)], caption: "  안녕  ", scheduledAt: null }, uid, origin, now);
    expect(r).toEqual({ ok: true, value: { imageUrls: [img(1), img(2)], caption: "안녕", scheduledAt: null } });
  });

  it("남의 폴더·다른 서버·다른 버킷·빈 목록·11장은 거절", () => {
    const other = "99999999-2222-3333-4444-555555555555";
    expect(buildCardnewsPostRequest({ imageUrls: [img(1, other)], caption: "a" }, uid, origin, now).ok).toBe(false);
    expect(buildCardnewsPostRequest({ imageUrls: [img(1).replace(origin, "https://evil.test")], caption: "a" }, uid, origin, now).ok).toBe(false);
    expect(buildCardnewsPostRequest({ imageUrls: [img(1).replace("autokit-post-images", "autokit-cardnews-images")], caption: "a" }, uid, origin, now).ok).toBe(false);
    expect(buildCardnewsPostRequest({ imageUrls: [`${img(1)}?x=1`], caption: "a" }, uid, origin, now).ok).toBe(false);
    expect(buildCardnewsPostRequest({ imageUrls: [], caption: "a" }, uid, origin, now).ok).toBe(false);
    expect(buildCardnewsPostRequest({ imageUrls: Array(11).fill(img(1)), caption: "a" }, uid, origin, now).ok).toBe(false);
  });

  it("캡션 비었거나 2200자 넘으면 거절", () => {
    expect(buildCardnewsPostRequest({ imageUrls: [img(1)], caption: "   " }, uid, origin, now).ok).toBe(false);
    expect(buildCardnewsPostRequest({ imageUrls: [img(1)], caption: "가".repeat(2201) }, uid, origin, now).ok).toBe(false);
  });

  it("예약: 한국 시간 입력을 ISO로 바꾸고 10분 뒤~60일 안만 받는다", () => {
    expect(kstLocalToIso("2026-12-15T10:30")).toBe("2026-12-15T01:30:00.000Z");
    const ok = buildCardnewsPostRequest({ imageUrls: [img(1)], caption: "a", scheduledAt: kstLocalToIso("2026-12-15T10:00") }, uid, origin, now);
    expect(ok).toEqual({ ok: true, value: { imageUrls: [img(1)], caption: "a", scheduledAt: "2026-12-15T01:00:00.000Z" } });
    expect(buildCardnewsPostRequest({ imageUrls: [img(1)], caption: "a", scheduledAt: "2026-12-15T00:05:00.000Z" }, uid, origin, now).ok).toBe(false);
    expect(buildCardnewsPostRequest({ imageUrls: [img(1)], caption: "a", scheduledAt: "2027-03-01T00:00:00.000Z" }, uid, origin, now).ok).toBe(false);
    expect(buildCardnewsPostRequest({ imageUrls: [img(1)], caption: "a", scheduledAt: "아무거나" }, uid, origin, now).ok).toBe(false);
  });
});
