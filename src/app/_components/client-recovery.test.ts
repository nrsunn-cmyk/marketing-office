import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("./legal-footer", () => ({ LegalFooter: () => null }));
import { ClientLogin } from "./client-join";
import { ClientForgot, ClientForgotSent, ClientReset } from "./client-recovery";

const action = async () => ({});
const draw = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

describe("FLOW-D-CLIENT-RESET-01 고객 비밀번호 찾기", () => {
  it("로그인 → 고객용 찾기(업무용 /forgot-password 아님)", () => {
    expect(draw(createElement(ClientLogin, { invite: null, confirmed: false, action }))).toContain('href="/my/forgot-password"');
  });
  it("찾기: 이메일 칸 하나, 보낸 뒤 안내는 계정 유무를 단정하지 않는다", () => {
    const h = draw(createElement(ClientForgot, { action }));
    expect(h.match(/name="/g)).toHaveLength(1);
    expect(h).toContain('name="email"');
    expect(draw(createElement(ClientForgotSent))).toContain("가입된 이메일이면");
  });
  it("새 비밀번호: 서버가 받는 칸 두 개와 계정 이메일", () => {
    const h = draw(createElement(ClientReset, { email: "me@example.com", action }));
    for (const n of ["password", "passwordConfirm"]) expect(h).toContain(`name="${n}"`);
    expect(h).toContain("me@example.com");
  });
});
