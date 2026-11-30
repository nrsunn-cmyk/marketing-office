import { readFileSync } from "node:fs";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { DevRequest, DevTaskEvent } from "@/features/dev-docs/contract";

// DEV-DOCS-UI-02 화면 부품 독립 시험: 서버 동작·관리자 공용 부품은 대역, 부품이 그리는 결과만 본다
const { css, decideRequestAction, saveGuideAction } = vi.hoisted(() => ({
  css: () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }),
  decideRequestAction: vi.fn(),
  saveGuideAction: vi.fn(),
}));
vi.mock("../../ui.module.css", css);
vi.mock("../admin.module.css", css);
vi.mock("./dev.module.css", css);
vi.mock("./actions", () => ({ decideRequestAction }));
vi.mock("./guide-actions", () => ({ saveGuideAction }));
vi.mock("../admin-parts", () => ({
  kstDateTime: (v: string | null) => (v ? `KST(${v})` : "—"),
  TableWrap: ({ children }: { children: ReactNode }) => createElement("div", { "data-wrap": "" }, children),
}));
vi.mock("../../_components/action-form", () => ({
  ActionForm: ({ action, submitLabel, variant, children }: { action: unknown; submitLabel: string; variant?: string; children: ReactNode }) =>
    createElement("form", { "data-action": action === decideRequestAction ? "decide" : action === saveGuideAction ? "saveGuide" : "other", "data-variant": variant ?? "primary" }, children, createElement("button", { type: "submit" }, submitLabel)),
}));
import { ApprovalQueue, DeliveryTable, devTabBadgeText, DevTabBadge, GuideEditForm, linkedEvidence, LinkedFiles, pendingApprovals } from "./dev-ui-parts";

const req = (over: Partial<DevRequest>): DevRequest =>
  ({
    id: over.key ?? "id",
    key: "REQ-000001",
    taskKey: "DEV-DOCS-01",
    kind: "approval",
    title: "운영 반영 승인",
    body: "<script>alert(1)</script>",
    requesterRole: "master",
    targetRole: "owner",
    status: "open",
    version: 3,
    updatedAt: "2026-11-30T00:00:00Z",
    ...over,
  }) as DevRequest;

const forms = (html: string) => [...html.matchAll(/<form[^>]*>[\s\S]*?<\/form>/g)].map((m) => m[0]);

describe("메뉴 건수 배지", () => {
  it("실제 건수(0 포함), 999 초과는 999+, 숫자가 아니면 숨김", () => {
    expect(devTabBadgeText(0)).toBe("0");
    expect(devTabBadgeText(7)).toBe("7");
    expect(devTabBadgeText(1000)).toBe("999+");
    for (const v of [undefined, null, -1, 1.5, NaN, "3"]) expect(devTabBadgeText(v)).toBeNull();
  });
  it("화면 읽기 이름에 「건」, 활성 탭은 활성 배지 색", () => {
    expect(renderToStaticMarkup(createElement(DevTabBadge, { n: 3, active: false }))).toBe('<span class="tabBadge" data-dev-count="">3<span class="srOnly">건</span></span>');
    expect(renderToStaticMarkup(createElement(DevTabBadge, { n: 3, active: true }))).toContain('class="tabBadge tabBadgeActive"');
    expect(renderToStaticMarkup(createElement(DevTabBadge, { n: undefined, active: false }))).toBe("");
  });
  it("일곱 메뉴 모두 같은 자리에서 건수를 읽고, 못 읽으면 배지만 숨긴다", () => {
    const s = readFileSync("src/app/admin/dev-docs/dev-parts.tsx", "utf8");
    expect(s).toContain("const devTabCounts = cache(getDevTabCounts);");
    expect(s).toContain("r.ok ? <DevTabBadge n={r.data[href]} active={active} /> : null");
    expect(s).toMatch(/DEV_TABS\.map\(\(t\) => \([\s\S]*<DevTabCount href=\{t\.href\}/);
  });
});

describe("승인 대기 직접 승인·반려", () => {
  const rows = [
    req({ key: "REQ-000001", status: "open" }),
    req({ key: "REQ-000002", status: "on_hold", version: 5 }),
    req({ key: "REQ-000003", status: "approved" }),
    req({ key: "REQ-000004", status: "open", kind: "admin_exec" }),
  ];
  it("대기·보류인 승인 요청만 결정 대상", () => {
    expect(pendingApprovals(rows).map((r) => r.key)).toEqual(["REQ-000001", "REQ-000002"]);
  });
  it("요청마다 승인·반려 폼 두 개, 같은 decideRequestAction 에 판·멱등 키·처리를 싣는다", () => {
    const html = renderToStaticMarkup(createElement(ApprovalQueue, { rows }));
    const f = forms(html);
    expect(f).toHaveLength(4);
    expect(f.every((x) => x.includes('data-action="decide"'))).toBe(true);
    const [a1, r1, a2, r2] = f;
    expect(a1).toContain('name="action" value="approve"');
    expect(a1).toContain('name="key" value="REQ-000001"');
    expect(a1).toContain('name="version" value="3"');
    expect(a1).toContain(">승인</button>");
    expect(r1).toContain('name="action" value="reject"');
    expect(r1).toContain('data-variant="secondary"');
    expect(r1).toMatch(/<textarea[^>]*name="note"[^>]*required/);
    expect(r1).toContain(">반려</button>");
    expect(a2).toContain('name="version" value="5"');
    expect(r2).toContain('name="key" value="REQ-000002"');
    // 멱등 키는 폼마다 다르다
    const idems = f.map((x) => /name="idem" value="([^"]+)"/.exec(x)?.[1]);
    expect(new Set(idems).size).toBe(4);
    // 본문은 글자 그대로(태그로 렌더하지 않음), 승인 완료·다른 유형은 빠짐
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("REQ-000003");
    expect(html).not.toContain("REQ-000004");
  });
  it("결정할 것이 없으면 빈 안내", () => {
    expect(renderToStaticMarkup(createElement(ApprovalQueue, { rows: [rows[2]] }))).toContain("결정을 기다리는 승인 요청이 없습니다.");
  });
});

describe("결정과 CLI 수신", () => {
  it("승인·반려와 수신 시각, 아직 안 받아 갔으면 「수신 대기」", () => {
    const html = renderToStaticMarkup(
      createElement(DeliveryTable, {
        rows: [
          { key: "REQ-000001", taskKey: "DEV-DOCS-01", role: "front", status: "approved", decidedAt: "2026-11-30T01:00:00Z", acknowledgedAt: "2026-11-30T01:05:00Z" },
          { key: "REQ-000002", taskKey: null, role: "backend", status: "rejected", decidedAt: "2026-11-30T02:00:00Z", acknowledgedAt: null },
        ],
      }),
    );
    const tr = [...html.matchAll(/<tr data-delivery[\s\S]*?<\/tr>/g)].map((m) => m[0]);
    expect(tr).toHaveLength(2);
    expect(tr[0]).toContain(">승인<");
    expect(tr[0]).toContain("수신 KST(2026-11-30T01:05:00Z)");
    expect(tr[1]).toContain(">반려<");
    expect(tr[1]).toContain('class="waiting"');
    expect(tr[1]).toContain(">수신 대기<");
    expect(tr[1]).toContain('data-label="작업">—<');
  });
  it("결정이 없으면 빈 안내", () => {
    expect(renderToStaticMarkup(createElement(DeliveryTable, { rows: [] }))).toContain("아직 내린 결정이 없습니다.");
  });
});

describe("지침 본문 직접 수정", () => {
  it("path·baseSha(화면이 연 DevDoc.sha256)·content 칸으로 saveGuideAction 에 보낸다, 본문은 글자 그대로", () => {
    const html = renderToStaticMarkup(createElement(GuideEditForm, { path: "docs/dev-management/a.md", baseSha: "abcdef0123456789", content: "# 제목\n<b>굵게</b>" }));
    expect(html).toContain('data-action="saveGuide"');
    expect(html).toContain('name="path" value="docs/dev-management/a.md"');
    expect(html).toContain('name="baseSha" value="abcdef0123456789"');
    expect(html).toMatch(/<textarea[^>]*name="content"[^>]*>[\s\S]*&lt;b&gt;굵게&lt;\/b&gt;<\/textarea>/);
    expect(html).toContain("abcdef012345");
    expect(html).toContain(">본문 저장</button>");
  });
  it("파일 판이나 원문이 없으면 폼 없이 안내", () => {
    for (const p of [{ baseSha: null, content: "x" }, { baseSha: undefined, content: "x" }, { baseSha: "abc", content: null }]) {
      const html = renderToStaticMarkup(createElement(GuideEditForm, { path: "a.md", ...p }));
      expect(html).not.toContain("<form");
      expect(html).toContain("직접 고칠 수 없습니다");
    }
  });
  it("양쪽이 바뀐 충돌 상태면 경고, 최대 글자 수는 계약 상수", () => {
    const html = renderToStaticMarkup(createElement(GuideEditForm, { path: "a.md", baseSha: "abc", content: "x", syncState: "conflict" }));
    expect(html).toContain('class="warnNotice"');
    expect(html).toContain('maxLength="200000"');
    expect(renderToStaticMarkup(createElement(GuideEditForm, { path: "a.md", baseSha: "abc", content: "x", syncState: "in_sync" }))).not.toContain("warnNotice");
  });
  it("지침 상세가 화면이 연 sha256 을 baseSha 로 넘긴다", () => {
    const s = readFileSync("src/app/admin/dev-docs/guides/page.tsx", "utf8");
    expect(s).toContain("<GuideEditForm path={d.path} baseSha={d.sha256} content={d.content} syncState={d.syncState} />");
    expect(s).not.toContain("fileSha256}");
  });
});

describe("작업 상세 연결 파일·커밋", () => {
  const ev = (at: string, evidence: DevTaskEvent["evidence"]): DevTaskEvent => ({ kind: "result", from: null, to: null, actor: "front", note: null, evidence, at });
  const events = [
    ev("2026-11-30T01:00:00Z", [
      { type: "file", ref: "src/a.ts", note: "A" },
      { type: "file", ref: "src/b.ts", note: "M" },
      { type: "commit", ref: "abc1234" },
    ]),
    ev("2026-11-30T02:00:00Z", [
      { type: "file", ref: "src/a.ts", note: "m" },
      { type: "file", ref: "docs/c.md", note: "D" },
      { type: "file", ref: "bin/run", note: "T" },
      { type: "commit", ref: "def5678" },
      { type: "commit", ref: "abc1234" },
      { type: "ref", ref: "시험 로그" },
      { type: "file", ref: "  " },
    ]),
  ];
  it("파일은 경로마다 가장 늦은 기록, 커밋은 중복 없이 늦은 순, 다른 근거는 뺀다", () => {
    const r = linkedEvidence(events);
    expect(r.files).toEqual([
      { path: "bin/run", change: "T", at: "2026-11-30T02:00:00Z" },
      { path: "docs/c.md", change: "D", at: "2026-11-30T02:00:00Z" },
      { path: "src/a.ts", change: "M", at: "2026-11-30T02:00:00Z" },
      { path: "src/b.ts", change: "M", at: "2026-11-30T01:00:00Z" },
    ]);
    expect(r.commits).toEqual([
      { ref: "abc1234", at: "2026-11-30T02:00:00Z" },
      { ref: "def5678", at: "2026-11-30T02:00:00Z" },
    ]);
  });
  it("변경 글자를 생성·수정·삭제·종류 변경으로, 경로는 글자 그대로", () => {
    const html = renderToStaticMarkup(createElement(LinkedFiles, { events: [...events, ev("2026-11-30T03:00:00Z", [{ type: "file", ref: "<x>.md", note: "R" }, { type: "file", ref: "new.ts", note: "A" }])] }));
    for (const label of ["생성", "수정", "삭제", "종류 변경"]) expect(html).toContain(`>${label}<`);
    expect(html).toContain("<code>&lt;x&gt;.md</code>");
    expect(html).toContain(">R<");
    expect(html.match(/data-linked-commit/g)).toHaveLength(2);
  });
  it("없으면 빈 안내, 작업 상세가 이력을 넘긴다", () => {
    expect(renderToStaticMarkup(createElement(LinkedFiles, { events: [ev("2026-11-30T01:00:00Z", [])] }))).toContain("아직 연결된 파일이나 커밋이 없습니다.");
    expect(readFileSync("src/app/admin/dev-docs/tasks/[key]/page.tsx", "utf8")).toContain("<LinkedFiles events={t.events} />");
  });
});
