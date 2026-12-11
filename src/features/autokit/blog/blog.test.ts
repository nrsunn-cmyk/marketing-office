import { inflateRawSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { zip } from "./zip";

vi.mock("server-only", () => ({}));
const { safeHtml } = await import("./utils/safeHtml");

describe("블로그 도구", () => {
  it("ZIP 안의 파일을 그대로 풀 수 있다", () => {
    const z = zip([{ name: "a/b.js", data: Buffer.from("가나다".repeat(50)) }, { name: "c", data: Buffer.alloc(0) }]);
    const at = z.readUInt32LE(z.length - 6);
    expect(z.readUInt32LE(at)).toBe(0x02014b50);
    const size = z.readUInt32LE(18), name = z.readUInt16LE(26);
    expect(z.subarray(30, 30 + name).toString()).toBe("a/b.js");
    expect(inflateRawSync(z.subarray(30 + name, 30 + name + size)).toString()).toBe("가나다".repeat(50));
  });
  it("글 본문에서 실행될 수 있는 것만 걷어낸다", () => {
    const out = safeHtml('<h2 style="color:red">제목</h2><script>x</script><img src="https://a/b.png" onerror="x"><a href="java\tscript:x">a</a><iframe src="https://evil"></iframe><iframe src="https://www.youtube.com/embed/abc"></iframe>');
    expect(out).toBe('<h2 style="color:red">제목</h2><img src="https://a/b.png"><a>a</a><iframe src="https://www.youtube.com/embed/abc"></iframe>');
  });
});
