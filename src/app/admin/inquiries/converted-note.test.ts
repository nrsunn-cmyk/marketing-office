import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

/** ADM-A2 전화번호 일괄 삭제 화면의 「옮긴 고객」 안내(QA-ADM-B3A2-01 O1, 주인님 결정: 자동 삭제 없이 알려 주기) */
vi.mock("../admin.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("../../ui.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
const { ConvertedNote } = await import("./bulk-delete-by-phone");

describe("옮긴 고객 안내", () => {
  it("옮긴 고객이 없으면 아무것도 그리지 않는다", () => {
    expect(renderToString(createElement(ConvertedNote, { clients: [], after: false }))).toBe("");
  });
  it("삭제 전·후 문구와 고객 링크, 이름은 글자 그대로", () => {
    const before = renderToString(createElement(ConvertedNote, { clients: [{ id: "c1", name: "<b>옮긴</b>" }], after: false }));
    expect(before).toContain("이 가운데 <!-- -->1<!-- -->건은 업무실 고객으로 옮긴 상담입니다");
    expect(before).toContain("고객 화면에서 따로 지워 주세요");
    expect(before).toContain('href="/clients/c1"');
    expect(before).toContain("&lt;b&gt;옮긴&lt;/b&gt;");
    expect(before).toContain('role="note"');
    expect(renderToString(createElement(ConvertedNote, { clients: [{ id: "c1", name: "" }], after: true }))).toContain("지운 상담 가운데 ");
  });
});
