import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("./legal-footer", () => ({ LegalFooter: () => null }));
import { ClientJoin, ClientJoinSent, ClientLogin } from "./client-join";

const TOKEN = "a".repeat(43);
const action = async () => ({});
const draw = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

describe("FLOW-D D2 고객 가입·로그인 화면", () => {
  const CONSENT = { terms: { version: "t1", title: "약관 제목", body: "약관 <본문>" }, privacy: { version: "p1", title: "동의 제목", body: "동의 본문" } };
  const OK = { ok: true as const, emailMasked: "ki***@example.com", companyName: "<b>업체" };
  const joinHtml = (over: Partial<Parameters<typeof ClientJoin>[0]> = {}) =>
    draw(createElement(ClientJoin, { token: TOKEN, invite: OK, consent: CONSENT, sessionEmail: null, signupAction: action, acceptAction: action, signOutAction: async () => {}, ...over }));
  const CONSENT_FIELDS = ["agreeTerms", "agreePrivacy", "termsVersion", "privacyVersion"];

  it("무효 초대: 이유를 나누지 않고 조회·로그인 길만 보이며 토큰·폼이 없다(로그인한 사람도 같다)", () => {
    for (const sessionEmail of [null, "me@example.com"]) {
      const h = joinHtml({ invite: { ok: false }, sessionEmail });
      expect(h).toContain("유효하지 않거나 만료된 초대 링크입니다");
      expect(h).toContain('href="/progress"');
      expect(h).toContain('href="/my/login"');
      expect(h).not.toContain("<form");
      expect(h).not.toContain(TOKEN);
    }
  });
  it("유효 초대: 서버 동작이 받는 칸과 필수 동의 2종(미리 체크하지 않음, 본문은 글자로만)", () => {
    const h = joinHtml();
    for (const n of ["token", "email", "password", "passwordConfirm", ...CONSENT_FIELDS]) expect(h).toContain(`name="${n}"`);
    expect(h).not.toContain("checked");
    expect(h).toContain('value="t1"');
    expect(h).toContain('value="p1"');
    expect(h).toContain("약관 &lt;본문&gt;");
    expect(h).toContain("&lt;b&gt;업체");
    expect(h).toContain(`href="/my/login?invite=${TOKEN}"`);
  });
  it("동의 글이 없으면 가입도 연결도 닫는다", () => {
    for (const sessionEmail of [null, "me@example.com"]) {
      const h = joinHtml({ consent: null, sessionEmail });
      expect(h).toContain("아직 가입할 수 없습니다");
      expect(h).not.toContain("<form");
    }
  });
  it("로그인한 채 오면 가입 대신 연결하기와 동의 4칸, 로그아웃", () => {
    const h = joinHtml({ sessionEmail: "me@example.com" });
    for (const n of ["token", ...CONSENT_FIELDS]) expect(h).toContain(`name="${n}"`);
    expect(h).not.toContain('name="password"');
    expect(h).toContain("이 계정에 의뢰 연결하기");
    expect(h).toContain("로그아웃");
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
