import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ClientJoin, ClientJoinSent, ClientLogin } from "./client-join";

const TOKEN = "a".repeat(43);
const action = async () => ({});
const draw = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

describe("FLOW-D D2 고객 가입·로그인 화면", () => {
  it("무효 초대: 이유를 나누지 않고 조회·로그인 길만 보이며 토큰·폼이 없다", () => {
    const h = draw(createElement(ClientJoin, { token: TOKEN, invite: { ok: false }, action }));
    expect(h).toContain("유효하지 않거나 만료된 초대 링크입니다");
    expect(h).toContain('href="/progress"');
    expect(h).toContain('href="/my/login"');
    expect(h).not.toContain("<form");
    expect(h).not.toContain(TOKEN);
  });
  it("유효 초대: 서버 동작이 받는 칸 이름과 필수 동의 2종(미리 체크하지 않음)", () => {
    const h = draw(createElement(ClientJoin, { token: TOKEN, invite: { ok: true, emailMasked: "ki***@example.com", companyName: "<b>업체" }, action }));
    for (const n of ["token", "email", "password", "passwordConfirm", "agreeTerms", "agreePrivacy"]) expect(h).toContain(`name="${n}"`);
    expect(h).not.toContain("checked");
    expect(h).toContain("본문 미확정");
    expect(h).toContain("&lt;b&gt;업체");
    expect(h).toContain(`href="/my/login?invite=${TOKEN}"`);
  });
  it("로그인: 초대에서 왔을 때만 토큰을 싣는다", () => {
    expect(draw(createElement(ClientLogin, { invite: null, confirmed: false, action }))).not.toContain('name="token"');
    const h = draw(createElement(ClientLogin, { invite: TOKEN, confirmed: true, action }));
    expect(h).toContain(`value="${TOKEN}"`);
    expect(h).toContain("이메일 확인이 끝났습니다");
  });
  it("가입 신청 뒤 안내", () => {
    expect(draw(createElement(ClientJoinSent))).toContain("확인 메일을 보냈습니다");
  });
  it("링크를 여는 것만으로 초대를 쓰지 않는다(틀린 계정 5번이면 닫힘)", () => {
    for (const f of ["join/[token]/page.tsx", "my/login/page.tsx"]) expect(readFileSync(join(process.cwd(), "src/app/(brand)", f), "utf8")).not.toContain("acceptClientInvite");
  });
});
