import { beforeEach, describe, expect, it, vi } from "vitest";

/** FLOW-D D2: 고객 가입·로그인 서버 동작. Supabase·DB 함수는 흉내 낸다 */
const M = vi.hoisted(() => ({ signUp: vi.fn(), signIn: vi.fn(), signOut: vi.fn(), accept: vi.fn(), consent: vi.fn(), mine: vi.fn(), me: vi.fn(), forgot: vi.fn(), update: vi.fn(), getUser: vi.fn(), leave: vi.fn(), check: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`이동:${u}`); } }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth: { signUp: M.signUp, signInWithPassword: M.signIn, signOut: M.signOut, resetPasswordForEmail: M.forgot, updateUser: M.update, getUser: M.getUser } }) }));
vi.mock("@/features/client-accounts/server", () => ({
  ACCEPT_MSG: { invalid: "잘못된 초대", error: "오류" }, CLIENT_JOIN_PATH: "/join/", CLIENT_SUSPENDED_MSG: "정지 안내", CLIENT_WITHDRAWN_MSG: "탈퇴 안내", INVITE_EMAIL_MSG: { email: "이메일 다름", closed: "초대 닫힘" }, checkInviteEmail: M.check, withdrawMyClientAccount: M.leave, acceptClientInvite: M.accept, recordClientConsent: M.consent, recordMyClientConsent: M.mine, myClientAccount: M.me,
}));
const { clientSignupAction, clientLoginAction, clientAcceptInviteAction, clientForgotPasswordAction, clientResetPasswordAction, clientWithdrawAction } = await import("@/features/client-accounts/auth-actions");

const T = "a".repeat(43);
const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const agreed = { token: T, agreeTerms: "on", agreePrivacy: "on", termsVersion: "t1", privacyVersion: "p1" };
const join = { ...agreed, email: " C@Example.com ", password: "abcd1234", passwordConfirm: "abcd1234" };
const login = { email: "c@example.com", password: "abcd1234" };
const no = (reason: string) => ({ ok: false, reason, message: reason });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
  M.check.mockResolvedValue({ ok: true });
  M.consent.mockResolvedValue({ ok: true });
  M.mine.mockResolvedValue({ ok: true });
  M.signUp.mockResolvedValue({ data: { session: null }, error: null });
  M.signIn.mockResolvedValue({ error: null });
});

describe("고객 가입", () => {
  it("동의가 빠지거나 DB 가 동의를 받지 않으면 계정을 만들지 않는다", async () => {
    expect((await clientSignupAction({}, fd({ ...join, agreePrivacy: "" }))).errors).toHaveProperty("agreePrivacy");
    expect(M.consent).not.toHaveBeenCalled();
    M.consent.mockResolvedValue({ ok: false, reason: "version" });
    expect((await clientSignupAction({}, fd(join))).message).toMatch(/동의 문구가 바뀌었습니다/);
    M.consent.mockResolvedValue({ ok: false, reason: "invalid" });
    expect((await clientSignupAction({}, fd(join))).message).toBe("잘못된 초대");
    expect(M.signUp).not.toHaveBeenCalled();
  });
  it("동의를 남긴 뒤 가입하고, 이미 있는 이메일도 같은 안내로 보내며, 이름 등 다른 정보는 보내지 않는다", async () => {
    await expect(clientSignupAction({}, fd(join))).rejects.toThrow(`이동:/join/${T}?sent=1`);
    expect(M.consent).toHaveBeenCalledWith(T, "t1", "p1");
    expect(M.consent.mock.invocationCallOrder[0]!).toBeLessThan(M.signUp.mock.invocationCallOrder[0]!);
    expect(M.signUp).toHaveBeenCalledWith({ email: "c@example.com", password: "abcd1234", options: { emailRedirectTo: `http://localhost:3000/auth/callback?next=/join/${T}` } });
    M.signUp.mockResolvedValue({ data: {}, error: { code: "user_already_exists" } });
    await expect(clientSignupAction({}, fd(join))).rejects.toThrow(`이동:/join/${T}?sent=1`);
  });
  it("응답이 늦거나 끊기면 8초 안에 「확인하지 못했다」는 안내로 보내고, 한 번만 요청한다", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    let late: (v: unknown) => void = () => {};
    M.signUp.mockReturnValue(new Promise((r) => { late = r; }));
    const unknown = `이동:/join/${T}?sent=unknown`;
    const p = clientSignupAction({}, fd(join)).catch((e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(7_900);
    await expect(Promise.race([p, Promise.resolve("기다림")])).resolves.toBe("기다림");
    await vi.advanceTimersByTimeAsync(200);
    expect(await p).toBe(unknown);
    late({ data: { session: null }, error: null }); // 늦게 성공해도 다시 요청하거나 옮기지 않는다
    await vi.advanceTimersByTimeAsync(60_000);
    expect(M.signUp).toHaveBeenCalledTimes(1);
    for (const status of [undefined, 0, 500, 502, 504]) {
      M.signUp.mockResolvedValue({ data: {}, error: { name: "AuthRetryableFetchError", status } });
      await expect(clientSignupAction({}, fd(join))).rejects.toThrow(unknown);
    }
    M.signUp.mockRejectedValue(new TypeError("합성")); // 인증 오류가 아닌 것은 던져진다
    await expect(clientSignupAction({}, fd(join))).rejects.toThrow(unknown);
    expect(M.signUp).toHaveBeenCalledTimes(7); // 아래 5xx 확인 전까지 // 부른 횟수 = 제출 횟수
    // J1: 가입 요청 뒤의 5xx 는 문구가 무엇이든 결과 불명(라이브러리 문구로 거절을 가리지 않는다, QA-JOIN-SUBMIT-02)
    for (const message of ["SIGNUP_NOT_ALLOWED: 허용되지 않은 이메일은 가입할 수 없습니다", "Database error saving new user"]) {
      M.signUp.mockResolvedValue({ data: {}, error: { name: "AuthRetryableFetchError", status: 500, message } });
      await expect(clientSignupAction({}, fd(join))).rejects.toThrow(unknown);
    }
    for (const status of [400, 403, 422]) {
      M.signUp.mockResolvedValue({ data: {}, error: { status } });
      expect((await clientSignupAction({}, fd(join))).message).toMatch(/^가입하지 못했습니다/);
    }
    vi.useRealTimers();
  });
});

describe("가입 전 초대 이메일 확인(JOIN-J1-PRECHECK-01)", () => {
  it("이 초대의 이메일과 같을 때만 동의를 남기고 가입한다(정규화한 이메일로 확인)", async () => {
    await expect(clientSignupAction({}, fd(join))).rejects.toThrow("이동:/join/");
    expect(M.check).toHaveBeenCalledWith(T, "c@example.com");
    expect(M.check.mock.invocationCallOrder[0]!).toBeLessThan(M.consent.mock.invocationCallOrder[0]!);
    expect(M.signUp).toHaveBeenCalledTimes(1);
  });
  it("다르면 이메일 칸 오류, 5번째면 닫힘 안내, 무효면 초대 안내. 모두 동의·가입을 부르지 않는다", async () => {
    for (const [reason, want] of [["email", { errors: { email: "이메일 다름" } }], ["closed", { message: "초대 닫힘" }], ["invalid", { message: "잘못된 초대" }]] as const) {
      M.check.mockResolvedValue({ ok: false, reason });
      expect(await clientSignupAction({}, fd(join))).toEqual(want);
    }
    expect(M.consent).not.toHaveBeenCalled();
    expect(M.signUp).not.toHaveBeenCalled();
  });
  it("확인이 실패하거나 시간을 넘기면 가입을 부르지 않고 「잠시 후」 폼 안내(결과 불명 아님)", async () => {
    M.check.mockResolvedValue({ ok: false, reason: "error" });
    expect(await clientSignupAction({}, fd(join))).toEqual({ message: "오류" });
    expect(M.signUp).not.toHaveBeenCalled();
  });
});

describe("고객 로그인", () => {
  it("수락되면 /my, 동의만 남았으면 초대 화면, 이미 고객이면 초대가 잘못돼도 /my", async () => {
    M.accept.mockResolvedValue({ ok: true });
    await expect(clientLoginAction({}, fd({ ...login, token: T }))).rejects.toThrow("이동:/my");
    M.accept.mockResolvedValue(no("consent"));
    await expect(clientLoginAction({}, fd({ ...login, token: T }))).rejects.toThrow(`이동:/join/${T}`);
    M.accept.mockResolvedValue(no("invalid"));
    M.me.mockResolvedValue({ client: true });
    await expect(clientLoginAction({}, fd({ ...login, token: T }))).rejects.toThrow("이동:/my?invite=invalid");
    expect(M.signOut).not.toHaveBeenCalled();
  });
  it("고객이 아니거나 확인에 실패하면 이 브라우저에서만 로그아웃", async () => {
    for (const me of [{ client: false }, null]) {
      M.me.mockResolvedValue(me);
      expect((await clientLoginAction({}, fd(login))).message).toBeTruthy();
      expect(M.signOut).toHaveBeenLastCalledWith({ scope: "local" });
    }
    M.me.mockResolvedValue({ client: false, suspended: true });
    expect((await clientLoginAction({}, fd(login))).message).toBe("정지 안내");
    expect(M.signOut).toHaveBeenCalledTimes(3);
  });
});

it("로그인한 채 연결하기: 본인 동의를 남긴 뒤에만 연결하고, 동의가 빠지거나 거절되면 연결을 부르지 않는다", async () => {
  expect((await clientAcceptInviteAction({}, fd({ ...agreed, agreeTerms: "" }))).errors).toHaveProperty("agreeTerms");
  expect((await clientAcceptInviteAction({}, fd({ token: T }))).errors).toHaveProperty("agreePrivacy");
  expect(M.mine).not.toHaveBeenCalled();
  M.mine.mockResolvedValue({ ok: false, reason: "invalid" });
  expect((await clientAcceptInviteAction({}, fd(agreed))).message).toBe("잘못된 초대");
  expect(M.accept).not.toHaveBeenCalled();
  M.mine.mockResolvedValue({ ok: true });
  M.accept.mockResolvedValue({ ok: true });
  await expect(clientAcceptInviteAction({}, fd(agreed))).rejects.toThrow("이동:/my");
  expect(M.mine).toHaveBeenLastCalledWith(T, "t1", "p1");
  expect(M.consent).not.toHaveBeenCalled();
});

describe("고객 비밀번호 재설정", () => {
  it("요청: 성공이든 한도·오류든 같은 안내로 보내고, 잘못된 이메일은 보내지 않는다", async () => {
    expect((await clientForgotPasswordAction({}, fd({ email: "x" }))).errors).toHaveProperty("email");
    expect(M.forgot).not.toHaveBeenCalled();
    for (const error of [null, { status: 429, code: "over_email_send_rate_limit" }]) {
      M.forgot.mockResolvedValue({ error });
      await expect(clientForgotPasswordAction({}, fd({ email: " C@Example.com " }))).rejects.toThrow("이동:/my/forgot-password?sent=1");
    }
    expect(M.forgot).toHaveBeenCalledWith("c@example.com", { redirectTo: "http://localhost:3000/auth/callback?next=/reset-password" });
  });
  it("변경: 고객이 아니거나 정지·확인 실패면 바꾸지 않고 로그인으로, 고객만 바꾼다", async () => {
    const pw = { password: "abcd1234", passwordConfirm: "abcd1234" };
    for (const v of [null, { client: false, suspended: false }, { client: true, suspended: true }]) {
      M.me.mockResolvedValue(v);
      await expect(clientResetPasswordAction({}, fd(pw))).rejects.toThrow("이동:/my/login");
    }
    M.me.mockResolvedValue({ client: true, suspended: false });
    expect((await clientResetPasswordAction({}, fd({ ...pw, passwordConfirm: "다름" }))).errors).toHaveProperty("passwordConfirm");
    expect(M.update).not.toHaveBeenCalled();
    M.update.mockResolvedValue({ error: { code: "same_password" } });
    expect((await clientResetPasswordAction({}, fd(pw))).errors).toHaveProperty("password");
    M.update.mockResolvedValue({ error: null });
    expect((await clientResetPasswordAction({}, fd(pw))).ok).toBe(true);
    expect(M.update).toHaveBeenLastCalledWith({ password: "abcd1234" });
  });
});

describe("고객 탈퇴(이용 종료, FLOW-D-WITHDRAW-01)", () => {
  const ok = { email: " C@Example.com", password: "abcd1234", confirm: "on" };
  beforeEach(() => {
    M.me.mockResolvedValue({ client: true, suspended: false });
    M.getUser.mockResolvedValue({ data: { user: { email: "c@example.com" } } });
    M.signIn.mockResolvedValue({ error: null });
    M.leave.mockResolvedValue(true);
  });
  it("비밀번호를 다시 확인한 뒤 탈퇴하고 이 기기만 로그아웃한다", async () => {
    await expect(clientWithdrawAction({}, fd(ok))).rejects.toThrow("이동:/my/login?left=1");
    expect(M.leave).toHaveBeenCalledWith("c@example.com");
    expect(M.signIn.mock.invocationCallOrder[0]!).toBeLessThan(M.leave.mock.invocationCallOrder[0]!);
    expect(M.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
  it("다른 이메일, 빈 비밀번호, 체크 안 함이면 로그인도 시도하지 않는다", async () => {
    const r = await clientWithdrawAction({}, fd({ email: "other@example.com" }));
    expect(Object.keys(r.errors ?? {})).toEqual(["email", "password", "confirm"]);
    expect(M.signIn).not.toHaveBeenCalled();
  });
  it("비밀번호가 틀리거나 고객이 아니거나 DB 가 거절하면 탈퇴하지 않는다", async () => {
    M.signIn.mockResolvedValue({ error: { code: "invalid_credentials", status: 400 } });
    expect((await clientWithdrawAction({}, fd(ok))).errors).toHaveProperty("password");
    expect(M.leave).not.toHaveBeenCalled();
    M.signIn.mockResolvedValue({ error: null });
    M.leave.mockResolvedValue(false);
    expect((await clientWithdrawAction({}, fd(ok))).message).toMatch(/탈퇴하지 못했습니다/);
    expect(M.signOut).not.toHaveBeenCalled();
    M.me.mockResolvedValue({ client: false });
    await expect(clientWithdrawAction({}, fd(ok))).rejects.toThrow("이동:/my/login");
  });
  it("탈퇴한 계정이 로그인하면(로그인 서버 user_banned) 탈퇴 안내", async () => {
    M.signIn.mockResolvedValue({ error: { code: "user_banned", status: 400 } });
    expect(await clientLoginAction({}, fd({ email: "c@example.com", password: "abcd1234" }))).toEqual({ message: "탈퇴 안내" });
  });
});
