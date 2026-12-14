import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** FLOW-D D2 상담 상세 「고객 초대·계정」: 서버 동작과 패널(합성 데이터) */
const create = vi.fn();
const revoke = vi.fn();
const unlink = vi.fn();
const revalidate = vi.fn();
vi.mock("@/features/client-accounts/server", () => ({ adminCreateClientInvite: create, adminRevokeClientInvite: revoke, adminUnlinkClientAccount: unlink }));
vi.mock("@/features/admin/server", () => ({ isAdmin: async () => true, countAdminNewPublicInquiries: async () => ({ ok: true, data: 0 }) }));
vi.mock("next/cache", () => ({ revalidatePath: revalidate }));

const A = await import("./client-invite-actions");
const { ClientInvitePanel, daysLeft } = await import("./client-invite-panel");

const ID = "11111111-1111-4111-8111-111111111111";
const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const account = (n: number, o: object = {}) => ({ userId: `u${n}`, emailMasked: `ki${n}***@example.com`, displayName: `고객${n}`, linkedAt: "2026-12-01T00:00:00Z", unlinkedAt: null, suspended: false, withdrawn: false, ...o });
const invite = (id: string, status: "open" | "accepted" | "revoked" | "expired") => ({ id, emailMasked: `${id}***@example.com`, status, expiresAt: "2099-01-01T00:00:00Z", createdAt: "2026-12-01T00:00:00Z", acceptedAt: null });
const draw = (data: Parameters<typeof ClientInvitePanel>[0]["data"]) =>
  renderToString(createElement(ClientInvitePanel, { inquiryId: ID, data, createAction: A.createClientInviteAction, revokeAction: A.revokeClientInviteAction, unlinkAction: A.unlinkClientAccountAction })).replace(/<!-- -->/g, "");

beforeEach(() => vi.clearAllMocks());

describe("고객 초대 서버 동작", () => {
  it("만들기: 이메일을 다듬어 넘기고 링크 경로는 응답으로만 돌려준다", async () => {
    create.mockResolvedValue({ ok: true, data: { id: "i", expiresAt: "", joinPath: "/join/T" } });
    expect(await A.createClientInviteAction({}, fd({ id: ID, email: " a@b.co " }))).toEqual({ ok: true, joinPath: "/join/T" });
    expect(create).toHaveBeenCalledWith(ID, "a@b.co");
    expect(revalidate).toHaveBeenCalledWith("/admin/inquiries");
  });
  it("만들기: 빈 이메일은 서버 함수를 부르지 않고, 실패하면 링크가 없다", async () => {
    expect((await A.createClientInviteAction({}, fd({ id: ID, email: " " }))).message).toContain("이메일");
    expect(create).not.toHaveBeenCalled();
    create.mockResolvedValue({ ok: false, code: "VALIDATION", message: "형식 오류" });
    expect(await A.createClientInviteAction({ joinPath: "/join/앞" }, fd({ id: ID, email: "x" }))).toEqual({ message: "형식 오류" });
    expect(revalidate).not.toHaveBeenCalled();
  });
  it("취소·연결 끊기: 맞는 id 순서로 부른다", async () => {
    revoke.mockResolvedValue({ ok: true, data: null });
    unlink.mockResolvedValue({ ok: true, data: null });
    await A.revokeClientInviteAction({}, fd({ inviteId: "v" }));
    await A.unlinkClientAccountAction({}, fd({ id: ID, userId: "u" }));
    expect(revoke).toHaveBeenCalledWith("v");
    expect(unlink).toHaveBeenCalledWith("u", ID);
  });
});

describe("고객 초대 패널", () => {
  it("연결된 계정과 대기 초대만 보이고, 끊긴 계정·끝난 초대는 빠진다", () => {
    const h = draw({ accounts: [account(1), account(2, { unlinkedAt: "2026-12-02T00:00:00Z" }), account(3, { suspended: true })], invites: [invite("open", "open"), invite("acc", "accepted"), invite("exp", "expired")] });
    expect(h).toContain("2 / 5개 연결됨");
    expect(h).toContain("고객1");
    expect(h).not.toContain("고객2");
    expect(h).toContain(">정지<");
    expect(h).toContain("open***@example.com");
    expect(h).not.toContain("acc***");
    expect(h).not.toContain("exp***");
    expect(h).toContain('href="/admin#admin-suspend"');
  });
  it("NOTICE-WITHDRAWN-FE: 탈퇴 계정은 이용 종료 배지·정지 풀기 숨김, 끊긴 탈퇴 계정도 이용 종료로 남고 연결 수에는 안 셈", () => {
    const h = draw({
      accounts: [account(1), account(2, { suspended: true, withdrawn: true }), account(3, { suspended: true, withdrawn: true, unlinkedAt: "2026-12-03T00:00:00Z" }), account(4, { unlinkedAt: "2026-12-02T00:00:00Z" })],
      invites: [],
    });
    expect(h).toContain("2 / 5개 연결됨");
    expect(h.match(/>이용 종료</g)).toHaveLength(2);
    expect(h).toContain("고객3");
    expect(h).toContain("연결 해제됨");
    expect(h).not.toContain("고객4");
    expect(h).not.toContain("계정 정지 풀기");
    expect(h.match(/href="\/admin#admin-suspend"/g)).toHaveLength(1);
    expect(h).not.toContain(">정지<");
  });
  it("탈퇴 계정이 끊긴 것만 남아도 빈 안내 대신 이용 종료 행을 보인다", () => {
    const h = draw({ accounts: [account(5, { suspended: true, withdrawn: true, unlinkedAt: "2026-12-03T00:00:00Z" })], invites: [] });
    expect(h).toContain("0 / 5개 연결됨");
    expect(h).not.toContain("연결된 고객 계정이 없습니다.");
    expect(h).toContain(">이용 종료<");
  });
  it("5개면 상한 안내와 함께 입력을 막는다(끊긴 계정은 세지 않음)", () => {
    const five = [1, 2, 3, 4, 5].map((n) => account(n));
    const h = draw({ accounts: five, invites: [] });
    expect(h).toContain("5 / 5개 (상한 도달)");
    expect(h).toMatch(/<input[^>]*id="inq-invite-email"[^>]*disabled/);
    const h4 = draw({ accounts: [...five.slice(0, 4), account(5, { unlinkedAt: "2026-12-02T00:00:00Z" })], invites: [] });
    expect(h4).not.toContain("상한 도달");
    expect(h4).not.toMatch(/<input[^>]*id="inq-invite-email"[^>]*disabled/);
  });
  it("못 불러오면 오류만(0개로 보이지 않게)", () => {
    const h = draw(null);
    expect(h).toContain("불러오지 못했습니다");
    expect(h).not.toContain("0 / 5");
  });
  it("남은 날은 올림, 지났으면 0", () => {
    const now = Date.parse("2026-12-11T00:00:00Z");
    expect(daysLeft("2026-12-18T00:00:00Z", now)).toBe(7);
    expect(daysLeft("2026-12-11T01:00:00Z", now)).toBe(1);
    expect(daysLeft("2026-12-10T00:00:00Z", now)).toBe(0);
  });
});
