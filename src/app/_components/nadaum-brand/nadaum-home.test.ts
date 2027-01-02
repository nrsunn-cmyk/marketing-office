import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

/** 나다움브랜드 공개 화면(MAIN-CINEMA-V3-FRONT-01 v3 1안): 문구·순서·앵커·버튼 이름·가짜 정보 없음·접근성 속성 */
vi.mock("./nadaum.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));

const { NadaumHome } = await import("./nadaum-home");
const { AUTH_NAV, BRAND_INDEXABLE, COLLECTION, CONTACT, CTA, EDITORIAL, FAQ, FOOTER, HERO, PHONE_PLACEHOLDER, PRIVACY_RETENTION, SERVICE_OPTIONS, SHOW_FOOTER_WORKSPACE_LOGIN } = await import("./brand-copy");
const { brandRobots } = await import("./brand-seo");
const { PORTFOLIO_ITEMS } = await import("./portfolio-data");

const html = renderToString(createElement(NadaumHome)).replaceAll("<!-- -->", "");
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
const t = text(html);
const count = (re: RegExp) => (html.match(re) ?? []).length;

describe("나다움브랜드 공개 화면", () => {
  it("v3 순서: 헤더 → 히어로 → 에디토리얼 바 → 작업물 레일 → 컬렉션 → FAQ → 상담 → 푸터", () => {
    const order = ["AI CREATIVE PARTNER", "나다움을 발견하고,", EDITORIAL.left, "지금 만나는 나다움 오리지널", COLLECTION.title, FAQ.title, "당신의 브랜드, 다음 장면은 무엇인가요?", "© NADAUM BRAND"];
    // 머리글 메뉴에도 '자주 묻는 질문'이 있으므로 본문(<main>) 뒤에서 찾는다
    const body = text(html.slice(html.indexOf("<main")));
    const idx = order.map((s) => body.indexOf(s));
    expect(idx.every((i) => i >= 0), JSON.stringify(idx)).toBe(true);
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
    const ids = ["top", "works", "collection", "faq", "contact"].map((id) => html.indexOf(` id="${id}"`));
    expect([...ids].sort((a, b) => a - b)).toEqual(ids);
    expect(html.indexOf("<header")).toBeLessThan(html.indexOf("<main"));
    expect(html.indexOf("</main>")).toBeLessThan(html.indexOf("<footer"));
  });

  it("h1 하나(헤드라인), 확정 설명문, 섹션 앵커 #top·#works·#collection·#faq·#contact 가 있고 링크가 모두 실제 id 를 가리킨다", () => {
    expect(count(/<h1[\s>]/g)).toBe(1);
    expect(t).toContain("나다움을 발견하고, 가능성을 넓히다.");
    expect(t).toContain("홈페이지·상세페이지·AI 영상 제작까지. 브랜드의 시작과 성장을 하나로 연결합니다.");
    const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
    for (const a of ["top", "works", "collection", "faq", "contact", "main"]) expect(ids.has(a), a).toBe(true);
    expect(ids.has("services")).toBe(false); // 서비스 구획은 카드 레일로 합쳐졌다
    const hrefs = [...html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    expect(hrefs.length).toBeGreaterThan(0);
    for (const h of hrefs) expect(ids.has(h), `#${h}`).toBe(true);
  });

  it("버튼 이름 규칙: 상담 진입은 '상담하기'(모두 #contact), 포트폴리오는 '작업물 보기'(#works), 제출은 폼 안 '상담 신청 완료하기' 하나", () => {
    const links = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs)].map((m) => ({ href: m[1], label: text(m[2]).trim() }));
    const contact = links.filter((l) => l.label === CTA.contact);
    expect(contact.length).toBe(3); // 헤더 + 히어로 + 컬렉션 밴드
    for (const l of contact) expect(l.href).toBe("#contact");
    expect(links.filter((l) => l.label === CTA.works).map((l) => l.href)).toEqual(["#works"]);
    expect(count(/<button[^>]*type="submit"/g)).toBe(1);
    expect(t).toContain(CTA.submit);
    for (const bad of ["프로젝트 문의", "홈페이지 상담하기", "상세페이지 상담하기", "제작 신청하기", "맞춤 제작 상담하기"]) expect(t).not.toContain(bad);
  });

  it("v3 1안 구조: 풀블리드 히어로(배지·스크림)·에디토리얼 바·카드 레일·컬렉션 커버 3장", () => {
    expect(html).toMatch(/<div class="hero"><img [^>]*class="heroImg"/);
    expect(html).toContain('<span class="heroScrim" aria-hidden="true">');
    expect(html).toContain(`<span class="heroBadge">${HERO.badge}</span>`);
    for (const s of [EDITORIAL.left, EDITORIAL.mid, EDITORIAL.right]) expect(t).toContain(s);
    expect(html).toContain('<ul class="rail" aria-label="작업물 목록">');
    expect(count(/class="railItem"/g)).toBe(8);
    expect(count(/<li class="cover">/g)).toBe(3);
    for (const c of COLLECTION.covers) {
      expect(html).toContain(`alt="${c.alt}"`);
      expect(existsSync(join(process.cwd(), "public", c.src)), c.src).toBe(true);
    }
  });

  it("작업물: 실제 사례로 꾸민 것 없이 콘셉트 시안만(배지 '콘셉트 시안'), 가짜 실적·가격·주소·이메일 없음", () => {
    expect(PORTFOLIO_ITEMS.every((w) => w.kind === "concept")).toBe(true);
    expect(count(/콘셉트 시안<\/span>/g)).toBe(PORTFOLIO_ITEMS.length);
    expect(t).not.toContain("실제 사례");
    for (const bad of [/만족도/, /전환율/, /\d+\s*%/, /\d+\s*건 이상/, /가격표|₩|원\s*부터/, /@[a-z0-9.-]+\.[a-z]{2,}/i, /서울|경기|주소:/]) expect(t).not.toMatch(bad);
    expect(t).toContain("전화: 010-8927-7081");
    expect(t).not.toContain(PHONE_PLACEHOLDER);
  });

  it("대표 전화(BRAND-PHONE-01): 기본값 010-8927-7081 을 전화 걸기 링크로, 관리자 값이 있으면 그 값, 전화 모양이 아니면 기본값", () => {
    expect(html).toMatch(/<a href="tel:01089277081"[^>]*data-footer-phone=""[^>]*>010-8927-7081<\/a>/);
    const saved = renderToString(createElement(NadaumHome, { phone: " 02-123-4567 " }));
    expect(saved).toMatch(/<a href="tel:021234567"[^>]*>02-123-4567<\/a>/);
    expect(saved).not.toContain("010-8927-7081");
    for (const bad of ["", "   ", "전화 없음", "<script>", "1".repeat(31), null]) {
      const h = renderToString(createElement(NadaumHome, { phone: bad }));
      expect(h, String(bad)).toMatch(/<a href="tel:01089277081"[^>]*>010-8927-7081<\/a>/);
    }
  });

  it("대표 전화 자리 바꿔 끼우기(phoneSlot): 공개 / 는 관리자 「대표 전화번호」를 Suspense 안에서 읽어 넣는다", () => {
    const h = renderToString(createElement(NadaumHome, { phoneSlot: createElement("span", { "data-slot": "" }, "자리") }));
    expect(h).toContain('<span data-slot="">자리</span>');
    expect(h).not.toContain("data-footer-phone");
  });

  it("관리자 값을 읽는 동안 자리에는 번호를 싣지 않는다(잠깐 다른 번호가 보이지 않게)", async () => {
    const { FooterPhonePending } = await import("./nadaum-home");
    const h = renderToString(createElement(FooterPhonePending));
    expect(h).not.toMatch(/\d{3,}/);
    expect(h).not.toContain("tel:");
    expect(h).toContain('aria-busy="true"');
  });

  it("FAQ 5문 5답, 처음에는 모두 닫힘(aria-expanded=false·패널 hidden), 단추가 패널을 가리킨다", () => {
    expect(FAQ.items).toHaveLength(5);
    expect(count(/aria-expanded="false"/g)).toBe(5);
    expect(count(/aria-expanded="true"/g)).toBe(0);
    for (let i = 1; i <= 5; i++) {
      expect(html).toContain(`aria-controls="faq-${i}-panel"`);
      expect(html).toMatch(new RegExp(`id="faq-${i}-panel"[^>]*hidden`));
    }
    for (const f of FAQ.items) expect(t).toContain(f.q);
  });

  it("상담 폼: 7종 복수 선택 체크박스·필수 칸 이름표·동의, 처음엔 성공·미리보기 안내가 보이지 않는다(가짜 성공 없음)", () => {
    for (const o of SERVICE_OPTIONS) expect(html).toMatch(new RegExp(`type="checkbox" name="services" value="${o}"`));
    expect(html).toContain("<fieldset");
    expect(t).toContain(CONTACT.labels.services);
    for (const [id, label] of [
      ["nd-company", CONTACT.labels.company],
      ["nd-name", CONTACT.labels.name],
      ["nd-phone", CONTACT.labels.phone],
      ["nd-msg", CONTACT.labels.message],
    ]) {
      expect(html).toContain(`for="${id}"`);
      expect(t).toContain(label);
    }
    expect(html).toMatch(/id="nd-consent"[^>]*required|required[^>]*id="nd-consent"/);
    expect(t).not.toContain(CONTACT.success);
    expect(t).not.toContain(CONTACT.notConnected);
    expect(html).toMatch(/role="status" aria-live="polite" aria-atomic="true"><\/div>/);
    expect(html).not.toContain('id="nd-other"'); // '기타'를 고르기 전에는 한 줄 칸 없음
    // 자동 입력 방지 숨은 칸: 화면 읽기에서 숨기고 탭 순서에서 뺀다
    const hp = html.match(/<div class="honeypot" aria-hidden="true">[\s\S]*?<\/div>/)?.[0] ?? "";
    const hpInput = hp.match(/<input [^>]*>/)?.[0] ?? "";
    expect(hpInput).toContain('name="website"');
    expect(hpInput).toContain('tabindex="-1"');
    expect(hpInput.toLowerCase()).toContain('autocomplete="off"');
  });

  it("히어로 사진은 장식(대체 텍스트 비움), 작업물·컬렉션 사진은 설명이 있고, 로고 링크에는 이름이 있다", () => {
    expect(html).toMatch(/aria-label="NADAUM 맨 위로"/);
    const hero = html.match(/<img [^>]*class="heroImg"[^>]*>/)?.[0] ?? "";
    expect(hero).toContain('alt=""');
    expect(hero).toContain('src="/brand/nadaum/cinema/v3-1-violet-atelier.jpg"');
    expect(existsSync(join(process.cwd(), "public/brand/nadaum/cinema/v3-1-violet-atelier.jpg"))).toBe(true);
    for (const w of PORTFOLIO_ITEMS) expect(html).toContain(`alt="${w.thumbnailAlt}"`);
  });

  it("개인정보 고지 4요소(목적·항목·보유 기간·거부 권리)를 동의 칸 아래 늘 보이고 aria-describedby 로 잇는다", () => {
    const box = html.match(/<input[^>]*id="nd-consent"[^>]*>/)?.[0] ?? "";
    expect(box).toContain('aria-describedby="nd-privacy"');
    expect(t).toContain("개인정보 수집·이용에 동의합니다 (필수)");
    const dl = html.match(/<dl id="nd-privacy"[^>]*>[\s\S]*?<\/dl>/)?.[0] ?? "";
    for (const term of ["수집·이용 목적", "수집 항목", "보유·이용 기간", "동의 거부 권리 및 불이익"]) expect(dl).toContain(`<dt>${term}</dt>`);
    expect(PRIVACY_RETENTION).toBe(
      "상담 이력 관리 및 관리자 삭제 시까지 보관 (이용자 삭제 요청 시 지체 없이 파기, 관계 법령에 따라 보존이 필요한 경우 해당 기간 보관)",
    );
    expect(text(dl)).toContain(PRIVACY_RETENTION);
    expect(text(dl)).not.toContain("1년");
    expect(text(dl)).toContain("거부 시 상담 신청 접수가 제한됩니다");
  });

  it("푸터 보조 링크 '업무실 로그인'은 /login 하나", () => {
    expect(SHOW_FOOTER_WORKSPACE_LOGIN).toBe(true);
    const footer = html.match(/<footer[\s\S]*?<\/footer>/)?.[0] ?? "";
    const links = footer.match(/<a [^>]*href="\/login"[^>]*>[^<]*<\/a>/g) ?? [];
    expect(links).toHaveLength(1);
    expect(links[0]).toContain(`>${FOOTER.login}</a>`);
    expect(links[0]).toContain("footerLogin");
  });

  it("데스크톱·모바일 메뉴 끝의 로그인·가입 링크는 /login으로 연결한다", () => {
    expect(AUTH_NAV).toEqual({ href: "/login", label: "로그인·가입" });
    const nav = html.match(/<nav [^>]*aria-label="주 메뉴"[\s\S]*?<\/nav>/)?.[0] ?? "";
    const menu = nav.match(/<ul [\s\S]*?<\/ul>/)?.[0] ?? "";
    expect(text(menu).trim()).toBe("작업물 컬렉션 자주 묻는 질문 진행 조회 로그인·가입");
    expect(menu).toMatch(/<li class="navMenuAuth"><a [^>]*href="\/login"[^>]*>로그인·가입<\/a><\/li><\/ul>$/);
    const desktop = nav.slice(nav.indexOf("</details>") + "</details>".length);
    expect(text(desktop).trim()).toBe(`${CTA.contact} 로그인·가입`);
    expect(desktop).toMatch(/<a [^>]*class="[^\"]*navWide[^\"]*"[^>]*href="\/login"[^>]*>로그인·가입<\/a><\/nav>$/);
    expect(nav).not.toContain('href="/admin');
    expect(count(/href="\/login"/g)).toBe(3);
    expect(count(/href="\/signup"/g)).toBe(0);
  });

  it("/ 연결: 새 화면을 그리고, 기존 업무실 소개 파일은 그대로 보존된다", () => {
    const page = readFileSync(join(process.cwd(), "src/app/(brand)/page.tsx"), "utf8");
    // NADAUM-BRAND-CONNECT-01: 접수 서버 동작 연결(저장 확인 때만 성공)
    // ADMIN-BATCH1 ⑤: 관리자 접수 켜기·끄기도 함께 넘긴다
    expect(page).toContain("submit={submitNadaumInquiry}");
    expect(page).toContain("<ContactForm submit={submitNadaumInquiry} intake={intake} privacyLink={!!legal.privacy} />");
    // 한 요청에 접수 상태를 한 번만 읽어 상담 폼과 푸터 대표 전화가 같은 값을 쓴다(BRAND-PHONE-01)
    expect(page).toContain("const readIntake = cache(getPublicInquiryIntake);");
    expect(page.match(/await readIntake\(\)/g)).toHaveLength(2);
    expect(page).toContain("<Suspense fallback={<ContactPending />}>");
    expect(page).toContain("<Suspense fallback={<FooterPhonePending />}>");
    expect(page).toContain("<FooterPhone phone={intake.fallbackPhone} />");
    expect(readFileSync(join(process.cwd(), "src/app/_components/landing-page.tsx"), "utf8")).toContain("export function LandingPage");
    // 나다움 파비콘은 / 묶음 폴더에만(루트 icon.svg 는 업무실·관리자용 그대로)
    expect(existsSync(join(process.cwd(), "src/app/page.tsx"))).toBe(false);
    const brandIcon = readFileSync(join(process.cwd(), "src/app/(brand)/icon.svg"), "utf8");
    expect(brandIcon).toBe(readFileSync(join(process.cwd(), "public/brand/nadaum/nadaum-favicon.svg"), "utf8"));
    expect(readFileSync(join(process.cwd(), "src/app/icon.svg"), "utf8")).not.toBe(brandIcon);
    // 공유 이미지도 / 에만(AGY nadaum-og-1200x630.png, 루트 opengraph-image.png 는 그대로)
    expect(existsSync(join(process.cwd(), "src/app/(brand)/opengraph-image.png"))).toBe(true);
    expect(existsSync(join(process.cwd(), "src/app/opengraph-image.png"))).toBe(true);
  });
});

describe("검색 노출 A안 2단계(NADAUM-BRAND-INDEX-FLAG-01)", () => {
  it("끄면 robots 를 넣지 않아 루트 noindex 를 따르고, 켜면 / 만 index·follow", () => {
    expect(brandRobots(false)).toEqual({});
    expect(brandRobots(true)).toEqual({ robots: { index: true, follow: true } });
  });

  it("2단계 켬(주인님 2027-01-01): / 만 검색에 노출하고 대표 주소를 알린다. 대표 전화는 채워져 있다", () => {
    expect(BRAND_INDEXABLE).toBe(true);
    expect(FOOTER.phone).not.toContain(PHONE_PLACEHOLDER);
    const page = readFileSync(join(process.cwd(), "src/app/(brand)/page.tsx"), "utf8");
    expect(page).toContain("...brandRobots(BRAND_INDEXABLE)");
    expect(page).toContain('alternates: { canonical: "/" }');
    expect(page).toContain("verification: SITE_VERIFICATION");
    // 루트는 계속 noindex(로그인·업무실·관리자 화면)
    expect(readFileSync(join(process.cwd(), "src/app/layout.tsx"), "utf8")).toContain("robots: { index: false, follow: false }");
  });
});

// 화면 점검용 HTML(F1_HARNESS 처럼 환경 변수로만 만든다). Plan/…/NADAUM-BRAND-FRONT-01/brand-browser.mjs 가 쓴다
if (process.env.NADAUM_HARNESS) {
  const out = process.env.NADAUM_HARNESS;
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "home.html"), html);
}

describe("접수 꺼짐 화면 (ADMIN-BATCH1 ⑤)", () => {
  const paused = { enabled: false, pausedMessage: "12월 1일까지 상담을 쉽니다.", fallbackPhone: "02-123-4567", fallbackEmail: "hello@nadaum.kr" };
  it("꺼지면 폼 대신 안내·대체 연락처, 제출 단추와 입력 칸이 없다", () => {
    const html = renderToString(createElement(NadaumHome, { intake: paused }));
    expect(html).toContain("data-intake-paused");
    expect(html).toContain("12월 1일까지 상담을 쉽니다.");
    expect(html).toContain('href="tel:021234567"');
    expect(html).toContain('href="mailto:hello@nadaum.kr"');
    expect(html).not.toContain('id="nd-company"');
    expect(html).toContain('id="contact-title"'); // 머리글 이동 링크(#contact)·aria-labelledby 는 그대로
  });
  it("읽는 동안 자리에는 입력 칸이 없다(O1)", async () => {
    const { ContactPending } = await import("./brand-contact");
    const html = renderToString(createElement(ContactPending));
    expect(html).toContain("data-contact-pending");
    expect(html).toContain(CONTACT.loading);
    expect(html).not.toContain("<input");
    expect(html).toContain('id="contact-title"');
  });
  it("켜져 있으면 지금 폼 그대로", () => {
    const html = renderToString(createElement(NadaumHome, { intake: { ...paused, enabled: true } }));
    expect(html).not.toContain("data-intake-paused");
    expect(html).toContain('id="nd-company"');
  });
});
