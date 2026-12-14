import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./legal-footer", () => ({ LegalFooter: () => null }));

const S = vi.hoisted(() => ({
  myReview: vi.fn(), myCancelReview: vi.fn(), myComment: vi.fn(), myDeleteComment: vi.fn(), myCaseRequests: vi.fn(), myCaseConsent: vi.fn(), myCaseWithdraw: vi.fn(), myProgressFileLink: vi.fn(),
  revalidatePath: vi.fn(), updateTag: vi.fn(),
}));
vi.mock("@/features/client-accounts/server", () => S);
vi.mock("next/cache", () => ({ revalidatePath: S.revalidatePath, updateTag: S.updateTag, cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("./nadaum-brand/works-data", () => ({ PUBLIC_CASES_TAG: "public-cases" }));

const { MY_LOST, keepOnThrow } = await import("./my-form");
const { MyNotice, MyPortal } = await import("./my-portal");
const A = await import("../(brand)/my/actions");

const action = async () => ({});
const draw = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const project = (stage = "review") => ({
  id: "p1", kind: "website", title: "합성 <홈페이지>", stage, stageChangedAt: "2026-12-01T00:00:00Z", stageDates: {}, updates: [],
  items: [{ id: "i1", kind: "deliverable", title: "첫 시안", description: null, linkUrl: null, hasFile: false, fileName: null, docStatus: null }],
});
const inquiry = (n: number, stage?: string) => ({ inquiryId: `q${n}`, refCode: `ND-26121${n}-ABCDEF`, companyName: `합성 업체${n}`, receivedAt: "2026-12-01T00:00:00Z", projects: [project(stage)] });
const review = (o = {}) => ({ id: "r1", action: "approve", note: null, itemRevision: 2, createdAt: "2026-12-02T00:00:00Z", cancelled: false, acked: false, canCancel: true, ...o });
const comment = (o = {}) => ({ id: "c1", itemId: null, author: "admin", body: "<b>답글</b>", deleted: false, acked: false, canDelete: false, createdAt: "2026-12-02T00:00:00Z", ...o });
const fb = (o = {}) => [{ id: "p1", items: [{ id: "i1", revision: 2, reviewable: true, state: "none", reviews: [] as unknown[], ...o }], comments: [comment()] }];
const portal = (o: Record<string, unknown> = {}) =>
  draw(
    createElement(MyPortal, {
      displayName: "합성 고객", inquiries: [inquiry(1)], current: inquiry(1), feedback: fb(), alert: null, signOutAction: async () => {}, openFile: vi.fn(),
      actions: { review: action, cancelReview: action, comment: action, deleteComment: action },
      consent: { load: vi.fn(), give: vi.fn(), withdraw: vi.fn() }, ...o,
    } as never),
  );

describe("FLOW-D /my 고객 진행 포털", () => {
  it("인사·진행 현황·로그아웃, 1건이면 의뢰 고르기 없음", () => {
    const h = portal();
    expect(h).toContain("합성 고객 님, 안녕하세요");
    expect(h).toContain("연결된 의뢰 1건");
    expect(h).toContain("합성 업체1 진행 상황");
    expect(h).toContain("로그아웃");
    expect(h).not.toContain("의뢰 고르기");
  });
  it("2건이면 고르기 링크, 지금 보는 것만 aria-current", () => {
    const h = portal({ inquiries: [inquiry(1), inquiry(2)], current: inquiry(2) });
    expect(h).toMatch(/aria-current="page"[^>]*href="\/my\?i=q2"|href="\/my\?i=q2"[^>]*aria-current="page"|aria-current="page" class="[^"]*" href="\/my\?i=q2"/);
    expect(h.match(/aria-current="page"/g)).toHaveLength(1);
    expect(h).toContain("합성 업체2 진행 상황");
  });
  it("자료 확인: 판 번호와 함께 확인·수정 요청, 글은 글자로만", () => {
    const h = portal();
    expect(h).toContain('name="revision" value="2"');
    expect(h).toContain('value="approve"');
    expect(h).toContain('value="revise"');
    expect(h).toContain("&lt;b&gt;답글");
    expect(h).toContain("계약상 효력은 없습니다");
  });
  it("확인한 자료는 확인 단추 대신 취소, 나다움이 확인하면 취소도 없음", () => {
    const done = portal({ feedback: fb({ state: "approved", reviews: [review()] }) });
    expect(done).not.toContain('value="approve"');
    expect(done).toContain('name="reviewId" value="r1"');
    expect(portal({ feedback: fb({ state: "approved", reviews: [review({ acked: true, canCancel: false })] }) })).not.toContain('name="reviewId"');
  });
  it("멈춘 의뢰는 의견 칸을 닫는다", () => {
    const h = portal({ current: inquiry(1, "stopped") });
    expect(h).toContain("의견을 받을 수 없습니다");
    expect(h).not.toContain("<textarea");
  });
  it("의견을 못 불러와도 진행 현황은 보인다", () => {
    const h = portal({ feedback: null });
    expect(h).toContain("의견을 불러오지 못했습니다");
    expect(h).toContain("합성 업체1 진행 상황");
  });
  it("안내 카드: 업무 계정만 업무 화면 링크, 모두 로그아웃", () => {
    for (const kind of ["empty", "staff", "error"] as const) {
      const h = draw(createElement(MyNotice, { kind, signOutAction: async () => {} }));
      expect(h.includes('href="/workspace"')).toBe(kind === "staff");
      expect(h).toContain("로그아웃");
    }
  });
  it("활성 고객의 연결 의뢰가 0건이면 기존 이용 종료 폼을 표시하고, 일반 빈 안내에는 숨긴다", () => {
    const empty = draw(createElement(MyNotice, { kind: "empty", signOutAction: async () => {}, deleteAccount: action }));
    expect(empty).toContain("연결된 의뢰가 없습니다");
    expect(empty).toContain("회원 탈퇴 열기");
    expect(empty).toContain('name="password"');
    expect(draw(createElement(MyNotice, { kind: "empty", signOutAction: async () => {} }))).not.toContain("회원 탈퇴 열기");
    expect(portal({ deleteAccount: action })).toContain("회원 탈퇴 열기");
  });
});

describe("FLOW-D /my 동작", () => {
  beforeEach(() => Object.values(S).forEach((f) => f.mockReset()));
  const fd = (o: Record<string, string>) => Object.entries(o).reduce((f, [k, v]) => (f.set(k, v), f), new FormData());

  it("확인·수정 요청: 판을 숫자로 넘기고, 실패하면 문구만 돌려주고 새로 고치지 않는다", async () => {
    S.myReview.mockResolvedValue({ ok: true, id: "r", state: "approved" });
    expect(await A.myReviewAction({}, fd({ inquiryId: "q", itemId: "i", revision: "2", intent: "approve" }))).toMatchObject({ ok: true });
    expect(S.myReview).toHaveBeenCalledWith("q", "i", 2, "approve", null);
    expect(S.revalidatePath).toHaveBeenCalledWith("/my");
    S.revalidatePath.mockReset();
    S.myReview.mockResolvedValue({ ok: false, reason: "stale", message: "바뀜" });
    expect(await A.myReviewAction({}, fd({ intent: "revise" }))).toEqual({ message: "바뀜" });
    expect(S.revalidatePath).not.toHaveBeenCalled();
  });
  it("폼: 로그인이 풀려 동작이 던져도 안내로 바꾼다(쓴 글 유지)", async () => {
    expect(await keepOnThrow(async () => { throw new Error("x"); })({}, new FormData())).toEqual({ message: MY_LOST });
    expect(await keepOnThrow(async () => ({ ok: true }))({}, new FormData())).toEqual({ ok: true });
  });
  it("파일 받기: 성공은 그대로, 실패는 문구만", async () => {
    const link = { ok: true, url: "https://x/f", fileName: "f", expiresIn: 300 };
    S.myProgressFileLink.mockResolvedValue(link);
    expect(await A.myFileAction("q", "i")).toEqual(link);
    expect(S.myProgressFileLink).toHaveBeenCalledWith("q", "i");
    S.myProgressFileLink.mockResolvedValue({ ok: false, reason: "suspended", message: "멈춤" });
    expect(await A.myFileAction("q", "i")).toEqual({ ok: false, reason: "error", message: "멈춤" });
  });
  it("공개 동의: 고른 의뢰 것만, 철회 성공 때만 공개 캐시를 지운다", async () => {
    S.myCaseRequests.mockResolvedValue({ ok: true, textVersion: "v1", inquiries: [{ inquiryId: "other", requests: [{ id: "x" }], consents: [] }] });
    expect(await A.myCaseLoadAction("q")).toEqual({ ok: true, textVersion: "v1", requests: [], consents: [] });
    S.myCaseWithdraw.mockResolvedValue({ ok: false, reason: "not_client", message: "로그인" });
    expect(await A.myCaseWithdrawAction("q", "", "k")).toEqual({ ok: false, reason: "error", message: "로그인" });
    expect(S.updateTag).not.toHaveBeenCalled();
    S.myCaseWithdraw.mockResolvedValue({ ok: true });
    await A.myCaseWithdrawAction("q", "", "k");
    expect(S.updateTag).toHaveBeenCalledWith("public-cases");
  });
  it("탈퇴 구역: 동작이 있을 때만, 평소 접힘, 1안 안내 4가지와 계약 칸 3개", () => {
    expect(portal()).not.toContain("회원 탈퇴");
    const h = portal({ deleteAccount: action });
    expect(h).toContain('aria-expanded="false"');
    expect(h).toMatch(/<div id="[^"]+" hidden=""/);
    for (const t of ["탈퇴(이용 종료) 전 꼭 확인해 주세요", "모든 기기에서 로그아웃", "삭제되지 않고 보관됩니다", "따로 철회", "진행 안내 문자 발송도 자동으로 중지됩니다", "진행 안내 문자도 자동 중지됨을 확인했습니다", "고객 계정 탈퇴하기 (이용 종료)"]) expect(h).toContain(t);
    for (const t of ["영구 탈퇴", "되돌릴 수 없", "복구할 수 없"]) expect(h).not.toContain(t);
    for (const n of ['name="email"', 'name="password"', 'name="confirm" value="on"']) expect(h).toContain(n);
    expect(h).not.toContain(" checked");
  });
});
