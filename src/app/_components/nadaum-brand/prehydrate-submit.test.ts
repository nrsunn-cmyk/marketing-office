import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ContactForm } from "./brand-contact";
import { ProgressView } from "./progress-view";

// 서버가 그린 화면 = 준비 전. 이때 제출되면 이름·전화번호가 주소(GET)에 붙는다(PRIVACY-PREHYDRATE-01)
describe("준비 전에는 개인정보 폼을 보낼 수 없다", () => {
  it.each([
    ["상담", createElement(ContactForm)],
    ["진행 조회", createElement(ProgressView)],
  ])("%s: 제출 단추가 모두 잠긴다", (_n, el) => {
    const submits = renderToString(el).match(/<button[^>]*type="submit"[^>]*>/g) ?? [];
    expect(submits).toHaveLength(1);
    expect(submits[0]).toContain("disabled");
  });
});
