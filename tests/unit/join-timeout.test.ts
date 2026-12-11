import { expect, it, vi } from "vitest";

/** QA-LEGAL-L1 관찰: DB 가 응답하지 않아도 초대 화면이 끝나야 한다 */
const M = vi.hoisted(() => ({ rpc: vi.fn(), client: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async (o: unknown) => (M.client(o), { rpc: M.rpc }) }));
const { acceptClientInvite, checkClientInvite, checkInviteEmail, clientConsentTexts, recordClientConsent } = await import("@/features/client-accounts/server");
const token = "a".repeat(43);

it("초대 확인, 동의 문구, 가입 전 동의는 4초 안에 끊고, 수락은 끊지 않는다", async () => {
  M.rpc.mockResolvedValue({ data: { ok: false }, error: null });
  await checkClientInvite(token);
  await clientConsentTexts();
  await recordClientConsent(token, "t", "p");
  await acceptClientInvite(token);
  expect(M.client.mock.calls.map(([o]) => (o as { timeoutMs?: number }).timeoutMs)).toEqual([4000, 4000, 4000, undefined]);
});

it("장애는 오류로, 못 쓰는 링크는 ok:false 로 나눈다", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  M.rpc.mockResolvedValue({ data: null, error: { code: "", message: "TimeoutError: 비밀 원문" } });
  await expect(checkClientInvite(token)).rejects.toThrow(/^INVITE_CHECK_FAILED$/);
  expect(await clientConsentTexts()).toBeNull();
  expect(JSON.stringify(log.mock.calls)).not.toContain("비밀 원문");
  M.rpc.mockResolvedValue({ data: { ok: false }, error: null });
  expect(await checkClientInvite(token)).toEqual({ ok: false });
});

it("가입 전 이메일 확인(J1): 4초 제한, 장애·던짐은 error, 응답 나누기, 기록에 토큰·이메일·원문 없음", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  M.client.mockClear();
  M.rpc.mockResolvedValue({ data: { ok: true }, error: null });
  expect(await checkInviteEmail(token, "secret-mail@example.com")).toEqual({ ok: true });
  expect(M.client.mock.calls.map(([o]) => (o as { timeoutMs?: number }).timeoutMs)).toEqual([4000]);
  const args = M.rpc.mock.calls.at(-1)!;
  expect(args[0]).toBe("public_check_invite_email");
  expect(JSON.stringify(args)).not.toContain(token); // 토큰은 해시로만 보낸다
  for (const [e, reason] of [["EMAIL", "email"], ["CLOSED", "closed"], ["INVALID", "invalid"], [undefined, "invalid"]] as const) {
    M.rpc.mockResolvedValue({ data: { ok: false, error: e }, error: null });
    expect(await checkInviteEmail(token, "x@example.com")).toEqual({ ok: false, reason });
  }
  M.rpc.mockResolvedValue({ data: null, error: { code: "", message: "TimeoutError: 비밀 원문" } });
  expect(await checkInviteEmail(token, "secret-mail@example.com")).toEqual({ ok: false, reason: "error" });
  M.rpc.mockRejectedValue(new Error("끊김 비밀 원문"));
  expect(await checkInviteEmail(token, "secret-mail@example.com")).toEqual({ ok: false, reason: "error" });
  expect(await checkInviteEmail("짧음", "x@example.com")).toEqual({ ok: false, reason: "invalid" });
  const logged = JSON.stringify(log.mock.calls);
  for (const s of ["비밀 원문", "secret-mail", token]) expect(logged).not.toContain(s);
});
