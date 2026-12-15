import { describe, expect, it } from "vitest";
import { crc32, zipBytes } from "./lib/zip";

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
