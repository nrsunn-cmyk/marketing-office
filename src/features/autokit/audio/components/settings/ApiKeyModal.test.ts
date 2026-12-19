import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import AudioApiKeySettings from "./ApiKeyModal";

it("Gemini 키를 화면 안에서 입력하고 기존 설정 폼으로 저장한다", () => {
  const html = renderToString(createElement(AudioApiKeySettings));
  expect(html).toContain('aria-label="Google Gemini API 키 연동"');
  expect(html).toMatch(/<label[^>]*for="audio-gemini-key"/);
  expect(html).toMatch(/<input[^>]*id="audio-gemini-key"[^>]*type="password"/);
  expect(html).toContain("API 키 유효성 검사 및 저장");
  expect(html).not.toMatch(/fixed inset-0|aria-label="닫기"|role="dialog"/);
});
