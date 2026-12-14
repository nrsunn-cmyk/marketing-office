import { describe, expect, it } from "vitest";
import { sanitizeBody, textLength } from "./lib/draft/sanitize";

// AUTOKIT-WP-01: 원본 sanitize-html 허용 목록을 cheerio 로 옮긴 것이 같은 규칙을 지키는지
describe("원고 본문 정리(sanitizeBody)", () => {
  it("스크립트·이벤트 속성·위험한 주소를 걷어내고 글자는 남긴다", () => {
    const out = sanitizeBody(`<h1 onclick="x()">제목</h1><script>alert(1)</script><div><p style="c">본문 <a href="javascript:alert(1)" target="x">링크</a></p></div><img src="http://a.example/x.png" alt="a"><img src="https://a.example/y.png" onerror="z"><iframe src="https://e.example">i</iframe><!-- 주석 -->`);
    expect(out).toBe(`<h2>제목</h2><p>본문 <a target="_blank" rel="noopener nofollow">링크</a></p><img alt="a"><img src="https://a.example/y.png">i`);
  });
  it("허용 태그·속성은 그대로 둔다", () => {
    const html = `<h3>소제목</h3><ul><li><strong>a</strong></li></ul><table><tbody><tr><td colspan="2">x</td></tr></tbody></table><a href="https://b.example" title="t" rel="noopener nofollow">b</a>`;
    expect(sanitizeBody(html)).toBe(html);
  });
  it("글자 수는 태그·공백을 빼고 센다", () => {
    expect(textLength("<p>가 나</p><p>다</p>")).toBe(3);
  });
});
