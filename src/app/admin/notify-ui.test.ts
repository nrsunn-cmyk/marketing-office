import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** ADM-A3 관리자 알림 화면·서버 동작·서버 함수(가짜 클라이언트, 합성 데이터) */
const st = vi.hoisted(() => ({ calls: [] as Array<[string, Record<string, unknown> | undefined]>, result: { data: null as unknown, error: null as null | { code?: string; message: string } }, admin: true, dispatch: { claimed: 0, sent: 0, failed: 0, channels: [] as string[] } as Record<string, unknown> }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      st.calls.push([fn, args]);
      return st.result;
    },
  }),
}));
vi.mock("@/features/admin/server", () => ({ isAdmin: async () => st.admin, countAdminNewPublicInquiries: async () => ({ ok: true, data: 0 }) }));
vi.mock("@/features/notifications/dispatch", () => ({ dispatchNotifications: async () => st.dispatch }));
vi.mock("../_components/action-form", async () => {
  const { createElement: h } = await import("react");
  return { ActionForm: ({ submitLabel, children }: { submitLabel: string; children?: unknown }) => h("form", null, children as never, h("button", { type: "submit" }, submitLabel)) };
});
vi.mock("./admin.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("../ui.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("./settings/notify.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("next/link", async () => {
  const { createElement: h } = await import("react");
  return { default: ({ href, children }: { href: string; children?: unknown }) => h("a", { href }, children as never) };
});

const N = await import("@/features/admin/notify");
const A = await import("./notify-actions");
const { NotifySettingsSection } = await import("./settings/notify-settings");
const { NotifyOutbox } = await import("./ops/notify-outbox");

const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
beforeEach(() => {
  st.calls = [];
  st.result = { data: null, error: null };
  st.admin = true;
  vi.unstubAllEnvs();
});

describe("서버 함수", () => {
  it("설정 읽기: 키는 있음/없음만", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_secret_value");
    vi.stubEnv("NOTIFY_EMAIL_FROM", "a@b.c");
    vi.stubEnv("SOLAPI_API_KEY", "");
    st.result = { data: { emailEnabled: true, smsEnabled: false, kakaoEnabled: false, emailTo: ["a@x.kr"], phoneTo: [], revision: 3, updatedAt: "t" }, error: null };
    const r = await N.getNotifySettings();
    expect(r).toMatchObject({ ok: true, data: { emailTo: ["a@x.kr"], revision: 3, ready: { email: true, sms: false, kakao: false } } });
    expect(JSON.stringify(r)).not.toContain("re_secret_value");
  });
  it("저장: 줄바꿈·쉼표로 나눈 목록, 충돌·검사 문구", async () => {
    expect(N.splitList(" a@x.kr\nb@x.kr, \n")).toEqual(["a@x.kr", "b@x.kr"]);
    st.result = { data: { revision: 4 }, error: null };
    expect(await A.saveNotifySettingsAction({}, fd({ emailEnabled: "on", emailTo: "a@x.kr\nb@x.kr", phoneTo: "", revision: "3" }))).toMatchObject({ ok: true });
    expect(st.calls[0]).toEqual(["admin_set_notify_settings", { p_email_enabled: true, p_sms_enabled: false, p_kakao_enabled: false, p_email_to: ["a@x.kr", "b@x.kr"], p_phone_to: [], p_revision: 3 }]);
    st.result = { data: null, error: { message: "CONFLICT: x" } };
    expect(await A.saveNotifySettingsAction({}, fd({ revision: "3" }))).toEqual({ message: "다른 관리자가 먼저 알림 설정을 바꿨습니다. 새로 고친 뒤 다시 시도해 주세요." });
    st.result = { data: null, error: { code: "22023", message: "VALIDATION: 이메일 형식이 올바르지 않습니다" } };
    expect(await A.saveNotifySettingsAction({}, fd({ revision: "3" }))).toEqual({ message: "이메일 형식이 올바르지 않습니다." });
  });
  it("지금 보내기: 관리자가 아니면 막고, 결과를 안내", async () => {
    st.admin = false;
    expect(await A.dispatchNowAction()).toEqual({ message: "페이지를 찾을 수 없습니다." });
    st.admin = true;
    st.dispatch = { claimed: 0, sent: 0, failed: 0, channels: [], skipped: "no_channel" };
    expect((await A.dispatchNowAction()).message).toContain("Resend·솔라피 키");
    st.dispatch = { claimed: 3, sent: 2, failed: 1, channels: ["email"] };
    expect(await A.dispatchNowAction()).toEqual({ ok: true, message: "알림 3건 중 2건을 보냈습니다(실패 1건)." });
  });
});

describe("화면", () => {
  const base = { emailEnabled: true, smsEnabled: false, kakaoEnabled: true, emailTo: ["owner@x.kr"], phoneTo: ["01012345678", "01099998888"], revision: 2, updatedAt: "2026-11-30T00:00:00Z", ready: { email: true, sms: false, kakao: false } };
  const recentRows = [
    { id: "1", refCode: "ND-1", channel: "email" as const, recipient: "owner@x.kr", status: "sent" as const, attempts: 1, lastError: null, createdAt: "t", sentAt: "2026-11-30T00:00:00Z", canRetry: false },
    { id: "2", refCode: "ND-2", channel: "sms" as const, recipient: "01012345678", status: "failed" as const, attempts: 3, lastError: "Solapi 400: to 01012345678", createdAt: "2026-11-30T00:00:00Z", sentAt: null, canRetry: true },
  ];
  const renderSettings = (settings: typeof base | null, recent: typeof recentRows | null = recentRows) =>
    renderToString(createElement(NotifySettingsSection, { settings, recent, action: async () => ({}) }));

  it("설정: 채널 3개와 키 상태, 받는 사람 칸, 개인정보 안 담는다는 안내", () => {
    const html = renderSettings(base);
    for (const t of ["메일(Resend)", "카카오 알림톡(솔라피)", "문자(솔라피)", "준비됨", "키 없음", "이름·연락처·요청 내용은 담지 않습니다"]) expect(html).toContain(t);
    expect(html).toContain('name="revision" value="2"');
    expect(html).toMatch(/name="emailEnabled" checked=""/);
    expect(html).not.toMatch(/name="smsEnabled" checked=""/);
    expect(html.match(/role="switch"/g)).toHaveLength(3);
    expect(html).toContain(">owner@x.kr</textarea>");
    expect(html).toContain("카카오톡과 문자를 둘 다 켜면 같은 번호로 두 번 갑니다");
  });
  it("NOTIFY-SETTINGS-1: 카드·이력은 받는 사람을 가리고, 오류 원문(번호가 섞일 수 있음)은 보이지 않는다", () => {
    const html = renderSettings(base);
    expect(html).toContain("o***@x.kr");
    expect(html).toContain("010-****-5678 외 1명");
    const recent = html.slice(html.indexOf('id="notify-recent"'));
    expect(recent).not.toContain("01012345678");
    expect(recent).not.toContain("owner@x.kr");
    expect(recent).not.toContain("Solapi 400");
    expect(recent).toContain("실패 이유는 운영 상태에서 확인");
    expect(recent).toContain('href="/admin/ops"');
    for (const t of ["보냄", "실패", "최근 발송 이력"]) expect(html).toContain(t);
  });
  it("D1(WCAG 2.4.3): 초점 순서가 입력 → 저장 단추 → 최근 이력 링크, 이력은 폼 밖, 양의 tabindex 없음", () => {
    const html = renderSettings(base);
    const phone = html.indexOf('name="phoneTo"');
    const save = html.indexOf("알림 설정 저장</button>");
    const formEnd = html.indexOf("</form>");
    const recent = html.indexOf("<aside");
    const opsLink = html.indexOf('href="/admin/ops"');
    expect(phone).toBeGreaterThan(-1);
    expect(phone).toBeLessThan(save);
    expect(save).toBeLessThan(formEnd);
    expect(formEnd).toBeLessThan(recent);
    expect(recent).toBeLessThan(opsLink);
    expect(html).not.toMatch(/tabindex="[1-9]/i);
  });
  it("NOTIFY-SETTINGS-1: 경고 띠는 실제로 나가는 채널이 없거나 켠 채널에 키가 없을 때만", () => {
    const banner = "외부 발송 기본 꺼짐 · 환경 키 확인 필요";
    expect(renderSettings({ ...base, ready: { email: false, sms: false, kakao: false } })).toContain(banner);
    expect(renderSettings(base)).toContain(banner); // 카카오 켰는데 키 없음
    expect(renderSettings({ ...base, kakaoEnabled: false })).not.toContain(banner); // 메일만 켜고 키 있음
  });
  it("NOTIFY-SETTINGS-1: 이력 실패·0건이어도 설정 폼은 보이고, 관리자 주소는 입력 칸 없이 안내만", () => {
    const failed = renderSettings(base, null);
    expect(failed).toContain("최근 알림을 불러오지 못했습니다");
    expect(failed).toContain("알림 설정 저장");
    expect(renderSettings(base, [])).toContain("아직 보낸 알림이 없습니다.");
    expect(failed).toContain("NOTIFY_ADMIN_URL");
    expect(failed).not.toMatch(/name="(adminUrl|notifyAdminUrl|quiet\w*)"/);
    expect(failed).not.toContain("테스트 발송");
    expect(renderSettings(null)).toContain("알림 설정을 불러오지 못했습니다");
  });
  it("최근 알림: 상태·오류·실패 건만 다시 보내기", () => {
    const html = renderToString(
      createElement(NotifyOutbox, {
        rows: [
          { id: "1", refCode: "ND-1", channel: "email", recipient: "a@x.kr", status: "sent", attempts: 1, lastError: null, createdAt: "t", sentAt: "2026-11-30T00:00:00Z", canRetry: false },
          { id: "2", refCode: "ND-2", channel: "sms", recipient: "01012345678", status: "failed", attempts: 3, lastError: "Solapi 401", createdAt: "2026-11-30T00:00:00Z", sentAt: null, canRetry: true },
        ],
        dispatchAction: async () => ({}),
        retryAction: async () => ({}),
      }),
    );
    expect(html).toContain("메일<!-- --> · <!-- -->a@x.kr");
    expect(html).toContain("실패</span> (3번째)");
    expect(html).toContain("Solapi 401");
    expect(html.match(/다시 보내기<\/button>/g)).toHaveLength(1);
    expect(html).toContain("지금 보내기");
  });
});

describe("QA-ADM-A3-NOTIFY-01 D2", () => {
  it("알림 설정 폼에 key 를 주지 않는다(저장 성공 안내 유지)", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/admin/settings/notify-settings.tsx", "utf8")).not.toMatch(/<ActionForm[^>]*key=/);
  });
});
