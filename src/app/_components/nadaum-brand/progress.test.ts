import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ProgressLookupResult } from "@/features/client-progress/server";

/** 고객 진행 조회(/progress, CLIENT-PROGRESS-FRONT-01): 입력 다듬기·7단계 막대·결과 카드·접근성·공개 자료만 */
vi.mock("./nadaum.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("./progress.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));

const { cleanLookupInput, countProjects, kstDate, orderProjects, refFromSearch, safeLink, stageChip, stageSteps, stoppedTrail } = await import("./progress-model");
const { ProgressResult } = await import("./progress-view");
const { ProgressScreen } = await import("./progress-screen");
const { CONTACT, FOOTER, PROGRESS, PROGRESS_NAV } = await import("./brand-copy");
const { NadaumHome } = await import("./nadaum-home");

const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");

describe("진행 조회 계산", () => {
  it("입력 다듬기: 접수번호는 대문자·공백 제거, 뒤 4자리는 숫자만. 모양이 틀리면 칸별 오류", () => {
    expect(cleanLookupInput(" nd-261201-abcdef ", "12-34")).toEqual({ refCode: "ND-261201-ABCDEF", last4: "1234", errors: {} });
    expect(cleanLookupInput("ND-1", "123").errors).toEqual({ ref: true, last4: true });
    expect(cleanLookupInput("ND-261201-ABCDEF", "12345").errors).toEqual({ last4: true });
  });

  it("주소 ?ref= 는 접수번호 모양일 때만 미리 채운다", () => {
    expect(refFromSearch("?ref=nd-261201-abcdef")).toBe("ND-261201-ABCDEF");
    expect(refFromSearch("?ref=<script>")).toBe("");
    expect(refFromSearch("")).toBe("");
  });

  it("7단계 스텝퍼: 앞은 done, 지금은 current, 뒤는 todo. 완료는 일곱 칸 모두 done(1안), 진행 종료는 모두 todo", () => {
    const st = stageSteps("in_progress", { received: "2026-11-30T15:30:00Z", in_progress: "2026-12-01T01:00:00Z" });
    expect(st.map((x) => x.state)).toEqual(["done", "done", "done", "done", "current", "todo", "todo"]);
    expect(st.map((x) => x.label)).toEqual(["신청 접수", "상담 중", "견적 안내", "계약", "작업 중", "검수·수정", "완료"]);
    // 한국 시간 날짜(11-30 15:30Z = 12-01 00:30 KST)
    expect(st[0].date).toBe("2026-12-01");
    expect(st[1].date).toBeNull();
    expect(stageSteps("completed", {}).every((x) => x.state === "done")).toBe(true);
    expect(stageSteps("stopped", {}).every((x) => x.state === "todo")).toBe(true);
    expect(stageSteps("received", {})[0].state).toBe("current");
  });

  it("1안 단계 칩·요약 건수·진행 종료 이력 한 줄", () => {
    expect(stageChip("in_progress")).toEqual({ tone: "active", label: "⑤ 작업 중 (5/7)" });
    expect(stageChip("received")).toEqual({ tone: "active", label: "① 신청 접수 (1/7)" });
    expect(stageChip("completed")).toEqual({ tone: "done", label: "⑦ 완료" });
    expect(stageChip("stopped")).toEqual({ tone: "stopped", label: "진행 종료" });
    expect(countProjects([{ stage: "received" }, { stage: "review" }, { stage: "completed" }, { stage: "stopped" }])).toEqual({ total: 4, active: 2, completed: 1, stopped: 1 });
    expect(countProjects([])).toEqual({ total: 0, active: 0, completed: 0, stopped: 0 });
    expect(stoppedTrail({ received: "2026-11-24T01:00:00Z", consulting: "2026-11-25T01:00:00Z", stopped: "2026-11-26T01:00:00Z" })).toBe("① 신청 접수 11.24 → ② 상담 중 11.25 → 진행 종료 11.26");
    expect(stoppedTrail({})).toBe("진행 종료");
  });

  it("카드 순서: 진행 중 → 완료 → 진행 종료, 같은 묶음은 서버 순서(sort_order, 신청 폼 항목 순서) 그대로", () => {
    const list = [
      { id: "a", stage: "stopped" as const },
      { id: "b", stage: "completed" as const },
      { id: "c", stage: "received" as const },
      { id: "d", stage: "review" as const },
      { id: "e", stage: "completed" as const },
      { id: "f", stage: "in_progress" as const },
    ];
    expect(orderProjects(list).map((x) => x.id)).toEqual(["c", "d", "f", "b", "e", "a"]);
    expect(list.map((x) => x.id).join("")).toBe("abcdef"); // 원본은 바꾸지 않는다
  });

  it("날짜·링크: 잘못된 값은 null, 링크는 http·https 만", () => {
    expect(kstDate("아님")).toBeNull();
    expect(kstDate(null)).toBeNull();
    expect(safeLink("https://example.com/a")).toBe("https://example.com/a");
    expect(safeLink("javascript:alert(1)")).toBeNull();
    expect(safeLink("data:text/html,x")).toBeNull();
    expect(safeLink("주소 아님")).toBeNull();
  });
});

const sample: Extract<ProgressLookupResult, { ok: true }> = {
  ok: true,
  refCode: "ND-261201-ABCDEF",
  companyName: "합성 업체",
  receivedAt: "2026-12-01T01:00:00Z",
  projects: [
    {
      id: "p1",
      kind: "website",
      title: "회사 홈페이지",
      stage: "in_progress",
      stageChangedAt: "2026-12-01T02:00:00Z",
      stageDates: { received: "2026-12-01T01:00:00Z", in_progress: "2026-12-01T02:00:00Z" },
      items: [
        { id: "i1", kind: "required_doc", title: "로고 원본", description: null, stage: null, linkUrl: null, hasFile: false, fileName: null, docStatus: "requested", updatedAt: "2026-12-01T02:00:00Z" },
        { id: "i2", kind: "deliverable", title: "시안 1차", description: "첫 화면 시안입니다.", stage: "in_progress", linkUrl: "https://example.com/draft", hasFile: false, fileName: null, docStatus: null, updatedAt: "2026-12-01T02:00:00Z" },
        { id: "i3", kind: "image", title: "참고 이미지", description: null, stage: null, linkUrl: "javascript:alert(1)", hasFile: true, fileName: "ref.png", docStatus: null, updatedAt: "2026-12-01T02:00:00Z" },
      ],
      updates: [{ id: "u1", stage: "in_progress", title: "첫 시안을 올렸습니다", body: "확인 부탁드립니다.\n수정할 곳을 알려 주세요.", createdAt: "2026-12-01T03:00:00Z", itemIds: ["i2", "없는-id"] }],
    },
    { id: "p2", kind: "music", title: "브랜드 BGM", stage: "stopped", stageChangedAt: "2026-12-01T02:00:00Z", stageDates: { received: "2026-12-01T01:00:00Z", stopped: "2026-12-01T02:00:00Z" }, items: [], updates: [] },
  ],
};

describe("진행 조회 결과 화면", () => {
  const html = renderToString(createElement(ProgressResult, { result: sample })).replaceAll("<!-- -->", "");
  const t = text(html);

  it("요약 바: 회사 이름·접수번호·신청일·건수(전체·진행 중·완료·진행 종료), 작업마다 카드 한 장(h3 이름표)", () => {
    expect(t).toContain("전체 2건 · 진행 중 1 · 완료 0 · 진행 종료 1");
    expect(t).toContain("합성 업체 진행 상황");
    expect(t).toContain("ND-261201-ABCDEF");
    expect(t).toContain("신청일 2026-12-01");
    expect(html.match(/<article /g)).toHaveLength(2);
    expect(html).toContain('aria-labelledby="pg-proj-p1"');
    expect(html).toContain('<h3 id="pg-proj-p1"');
    expect(t).toContain("웹사이트");
    expect(t).toContain("음악");
  });

  it("7단계 스텝퍼: 목록(ol) 이름 '진행 단계', 지금 단계만 aria-current=step, 단계 칩, 진행 종료 카드는 스텝퍼 대신 이력 한 줄", () => {
    expect(html.match(/<ol [^>]*aria-label="진행 단계"/g)).toHaveLength(1);
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-current="step" data-state="current"><span class="stepTop"><span class="stepNum" aria-hidden="true">5<\/span><span class="stepName">작업 중<\/span>/);
    expect(html.match(/data-state="done"/g)).toHaveLength(4);
    expect(t).toContain("⑤ 작업 중 (5/7)");
    expect(t).toContain("① 신청 접수 12.01 → 진행 종료 12.01");
    expect(html).toContain('data-stage="stopped"');
  });

  it("소식·자료: 줄바꿈 보존, 붙인 자료 이름(없는 id 무시), 필요 문서 상태, 안전한 링크만 새 창 열기", () => {
    expect(t).toContain("첫 시안을 올렸습니다");
    expect(html).toContain("확인 부탁드립니다.\n수정할 곳을 알려 주세요.");
    expect(html).toMatch(/aria-label="함께 보는 자료"[^>]*><a href="https:\/\/example.com\/draft"[^>]*>(<span aria-hidden="true">↗ <\/span>)?시안 1차/);
    expect(t).not.toContain("없는-id");
    // 진행 중 → 진행 종료 순서(sample 은 진행 중 1건, 진행 종료 1건)
    expect(html.indexOf("pg-proj-p1")).toBeLessThan(html.indexOf("pg-proj-p2"));
    expect(t).toContain("로고 원본 요청함");
    expect(html).toMatch(/<a href="https:\/\/example.com\/draft" target="_blank" rel="noopener noreferrer"/);
    expect(html).not.toContain("javascript:");
    // 받기 함수가 없으면(미리보기) 이름과 준비 중 안내만
    expect(t).toContain("파일: ref.png (파일 받기는 준비 중입니다)");
    expect(html).not.toContain("data-file-item");
  });

  it("파일 받기(P5): 받기 함수가 있으면 파일 있는 자료에만 44px 단추 「내려받기: 파일 이름」", () => {
    const h = renderToString(createElement(ProgressResult, { result: sample, openFile: async () => ({ ok: true as const, url: "https://x", fileName: "f", expiresIn: 300 }) })).replaceAll("<!-- -->", "");
    expect(h.match(/data-file-item="/g)).toHaveLength(1);
    expect(h).toMatch(/<button type="button" class="attach"[^>]*data-file-item="i3"[^>]*>내려받기: ref.png<\/button>/);
    expect(h).not.toContain("파일 받기는 준비 중입니다");
  });

  it("페이지는 파일 받기 서버 동작도 넘기고, 서버 동작은 계약 함수만 부른다", () => {
    const page = readFileSync(join(process.cwd(), "src/app/(brand)/progress/page.tsx"), "utf8");
    expect(page).toContain("fileLink={progressFileAction}");
    const action = readFileSync(join(process.cwd(), "src/app/(brand)/progress/actions.ts"), "utf8");
    expect(action).toContain("progressFileLinkFromRequest(");
  });

  it("작업 소식·보내 주실 자료가 없으면 칸마다 안내 한 줄", () => {
    const one = { ...sample, projects: [{ ...sample.projects[0], items: [], updates: [] }] };
    const h = text(renderToString(createElement(ProgressResult, { result: one })));
    expect(h).toContain(PROGRESS.updatesEmpty);
    expect(h).toContain(PROGRESS.docsEmpty);
  });

  it("작업이 아직 없으면 안내 한 줄", () => {
    const h = text(renderToString(createElement(ProgressResult, { result: { ...sample, projects: [] } })));
    expect(h).toContain(PROGRESS.empty);
  });
});

describe("진행 조회 화면 틀", () => {
  const html = renderToString(createElement(ProgressScreen)).replaceAll("<!-- -->", "");

  it("h1 하나, 본문 건너뛰기, 두 칸 이름표 연결, 조회 단추, 안내 영역(role=status)", () => {
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html).toContain('href="#main"');
    expect(html).toContain('<main id="main"');
    expect(html).toContain('<label for="pg-ref">접수번호</label>');
    expect(html).toContain('<label for="pg-last4">연락처 뒤 4자리</label>');
    expect(html).toMatch(/id="pg-last4"[^>]*inputMode="numeric"|inputMode="numeric"[^>]*id="pg-last4"/i);
    expect(html).toMatch(/<button type="submit"[^>]*>조회하기<\/button>/);
    expect(html).toContain('role="status"');
  });

  it("페이지: 검색 제외(noindex), 서버 동작은 Backend 계약 함수 하나만 부른다", () => {
    const page = readFileSync(join(process.cwd(), "src/app/(brand)/progress/page.tsx"), "utf8");
    expect(page).toContain("robots: { index: false, follow: false }");
    expect(page).toContain("lookup={lookupProgressAction}");
    expect(page).toContain("fileLink={progressFileAction}");
    // FLOW-B-FE-01: 결과물 공개 동의도 서버 동작으로만(계약 함수 caseRequests·consentCase·withdrawCaseConsent)
    expect(page).toContain("consent={{ load: caseRequestsAction, give: caseConsentAction, withdraw: caseWithdrawAction }}");
    const action = readFileSync(join(process.cwd(), "src/app/(brand)/progress/actions.ts"), "utf8");
    expect(action.startsWith('"use server";')).toBe(true);
    expect(action).toContain("lookupProgressFromRequest(");
    for (const f of ["caseRequestsFromRequest(", "consentCaseFromRequest(", "withdrawCaseConsentFromRequest("]) expect(action).toContain(f);
  });
});

describe("진행 조회로 들어오는 길", () => {
  it("공개 홈 주 메뉴: 작업물 묶음 뒤·로그인·가입 앞에 「진행 조회」, 모바일 메뉴에도(AGY 확정)", () => {
    expect(PROGRESS_NAV).toEqual({ href: "/progress", label: "진행 조회" });
    const home = renderToString(createElement(NadaumHome)).replaceAll("<!-- -->", "");
    const nav = home.slice(home.indexOf('aria-label="주 메뉴"'), home.indexOf("</nav>"));
    expect(nav.match(/href="\/progress"[^>]*>진행 조회</g)).toHaveLength(2);
    const t2 = text(nav);
    expect(t2.indexOf("자주 묻는 질문")).toBeLessThan(t2.indexOf("진행 조회"));
    const menu = nav.slice(nav.indexOf("<details"), nav.indexOf("</details>"));
    expect(text(menu).indexOf("진행 조회")).toBeLessThan(text(menu).indexOf("로그인·가입"));
  });

  it("접수 완료 안내에 접수번호를 채운 링크, 홈 푸터에 진행 조회 링크", () => {
    const contact = readFileSync(join(process.cwd(), "src/app/_components/nadaum-brand/brand-contact.tsx"), "utf8");
    expect(contact).toContain("href={`/progress?ref=${encodeURIComponent(status.refCode)}`}");
    expect(CONTACT.progressLink).toBe("진행 상황 보기");
    expect(FOOTER.progressHref).toBe("/progress");
  });
});
