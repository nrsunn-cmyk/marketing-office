import { createHmac, randomBytes } from "node:crypto";
import { siteUrl } from "@/server/env";

/**
 * ADM-A3 새 상담 알림 발송 업체(주인님 결정 2026-11-30): 메일 Resend, 카카오 알림톡·문자 솔라피(Solapi).
 * - 키는 환경 변수로만 받는다(코드·DB·화면에 두지 않는다). 없으면 그 채널은 「준비 안 됨」 → 대기열에서 가져가지 않는다.
 * - 알림 내용에 개인정보(이름·연락처·요청 내용)를 넣지 않는다. 참조 번호·서비스·접수 시각·관리자 화면 주소만.
 * - 실제 발송 확인은 키를 넣은 뒤 주인님 승인 아래 한 번 한다(외부 발송).
 *
 * 환경 변수
 *   RESEND_API_KEY, NOTIFY_EMAIL_FROM(예: "나다움 알림 <notify@도메인>", Resend 에서 인증한 도메인)
 *   SOLAPI_API_KEY, SOLAPI_API_SECRET, SOLAPI_SENDER(솔라피에 등록한 발신 번호, 숫자만)
 *   SOLAPI_KAKAO_PFID(카카오 비즈니스 채널 연결 ID), SOLAPI_KAKAO_TEMPLATE_ID(승인된 알림톡 템플릿 ID)
 *   NOTIFY_ADMIN_URL(선택, 기본 NEXT_PUBLIC_SITE_URL 의 /admin/inquiries — 알림에 넣는 관리자 화면 주소)
 */

export type NotifyChannel = "email" | "sms" | "kakao";
export const NOTIFY_CHANNELS: NotifyChannel[] = ["email", "sms", "kakao"];

export interface NotifyItem {
  channel: NotifyChannel;
  recipient: string;
  refCode: string;
  summary: string;
  receivedAt: string;
  /** 새 상담(기본) 또는 고객 의견 묶음(FLOW-C, 20261211001000) */
  kind?: "inquiry_new" | "client_feedback" | "client_update";
  /** 고객 의견 묶음의 건수 */
  itemCount?: number;
}

type Env = Record<string, string | undefined>;
const v = (env: Env, k: string) => (env[k] ?? "").trim();

/** 채널별로 필요한 키가 모두 있는지(값은 보지 않고 있음/없음만) */
export function channelReady(channel: NotifyChannel, env: Env = process.env): boolean {
  if (channel === "email") return Boolean(v(env, "RESEND_API_KEY") && v(env, "NOTIFY_EMAIL_FROM"));
  const solapi = Boolean(v(env, "SOLAPI_API_KEY") && v(env, "SOLAPI_API_SECRET") && v(env, "SOLAPI_SENDER"));
  if (channel === "sms") return solapi;
  return solapi && Boolean(v(env, "SOLAPI_KAKAO_PFID") && v(env, "SOLAPI_KAKAO_TEMPLATE_ID"));
}
export const readyChannels = (env: Env = process.env) => NOTIFY_CHANNELS.filter((c) => channelReady(c, env));

const kst = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
const kstText = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : kst.format(d);
};
const adminUrl = (env: Env) => v(env, "NOTIFY_ADMIN_URL") || `${siteUrl()}/admin/inquiries`;

/**
 * 알림 문구(개인정보 없음). 카카오 알림톡은 카카오가 승인한 템플릿과 글자가 정확히 같아야 한다 →
 * 템플릿 원문은 KAKAO_TEMPLATE_TEXT 그대로 등록하고, 변수 #{접수번호}·#{서비스}·#{접수시각} 만 바꾼다.
 */
export const KAKAO_TEMPLATE_TEXT = "[나다움] 새 상담 접수\n접수 번호: #{접수번호}\n서비스: #{서비스}\n접수 시각: #{접수시각}\n관리자 화면에서 내용을 확인해 주세요.";

export function buildMessage(item: NotifyItem, env: Env = process.env) {
  const at = kstText(item.receivedAt);
  if (item.kind === "client_feedback") {
    // 고객 의견: 건수와 접수번호만(본문·이름 없음). 카카오 서식이 없어 DB 가 카카오 줄을 만들지 않는다
    const n = Math.max(1, Math.trunc(item.itemCount ?? 1));
    return {
      subject: `[나다움] 고객 의견 ${n}건 (${item.refCode})`,
      text: `고객이 진행 화면에서 의견(승인·수정 요청·댓글) ${n}건을 남겼습니다.\n\n접수 번호: ${item.refCode}\n처음 남긴 시각: ${at}\n\n관리자 화면: ${adminUrl(env)}\n(알림에는 의견 내용·이름·연락처를 담지 않습니다.)`,
      sms: `[나다움] ${item.refCode} 고객 의견 ${n}건. 관리자 화면에서 확인해 주세요.`,
      kakaoVariables: null,
    };
  }
  if (item.kind === "client_update") {
    // 고객에게 가는 문자(20261211019000). 이름·소식 내용·금액은 넣지 않는다. 단문 90바이트에 맞추려고 https:// 는 뺀다
    const sms = `[나다움] ${item.refCode} 진행 소식이 있습니다. ${v(env, "NEXT_PUBLIC_SITE_URL").replace(/^https?:\/\/|\/+$/g, "")}/progress`;
    return { subject: sms, text: sms, sms, kakaoVariables: null };
  }
  const svc = item.summary || "—";
  return {
    subject: `[나다움] 새 상담 1건 (${item.refCode})`,
    text: `새 공개 상담이 접수되었습니다.\n\n접수 번호: ${item.refCode}\n서비스: ${svc}\n접수 시각: ${at}\n\n관리자 화면: ${adminUrl(env)}\n(알림에는 이름·연락처·요청 내용을 담지 않습니다.)`,
    sms: `[나다움] 새 상담 ${item.refCode} (${svc}). 관리자 화면에서 확인해 주세요.`,
    kakaoVariables: { "#{접수번호}": item.refCode, "#{서비스}": svc, "#{접수시각}": at },
  };
}

/** 솔라피 인증 머리글: HMAC-SHA256(secret, date + salt) */
export function solapiAuthHeader(apiKey: string, apiSecret: string, date = new Date().toISOString(), salt = randomBytes(16).toString("hex")): string {
  const signature = createHmac("sha256", apiSecret).update(date + salt).digest("hex");
  return `HMAC-SHA256 apiKey=${apiKey}, date=${date}, salt=${salt}, signature=${signature}`;
}

export type Fetcher = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

/** 업체 응답 오류를 짧게(키·받는 사람 번호가 섞이지 않게 상태 코드와 앞부분만) */
async function failText(provider: string, r: { status: number; text: () => Promise<string> }) {
  const body = (await r.text().catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 160);
  return `${provider} ${r.status}${body ? `: ${body}` : ""}`;
}

/** 한 건 보내기. 성공이면 null, 실패면 짧은 오류 문구 */
export async function sendOne(item: NotifyItem, opts: { env?: Env; fetcher?: Fetcher } = {}): Promise<string | null> {
  const env = opts.env ?? process.env;
  const f = opts.fetcher ?? (fetch as unknown as Fetcher);
  if (!channelReady(item.channel, env)) return "NOT_CONFIGURED: 이 채널의 키가 없습니다";
  const m = buildMessage(item, env);
  if (item.channel === "kakao" && !m.kakaoVariables) return "NO_TEMPLATE: 이 알림 종류는 카카오 서식이 없습니다";
  try {
    if (item.channel === "email") {
      const r = await f("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${v(env, "RESEND_API_KEY")}`, "content-type": "application/json" },
        body: JSON.stringify({ from: v(env, "NOTIFY_EMAIL_FROM"), to: [item.recipient], subject: m.subject, text: m.text }),
      });
      return r.ok ? null : await failText("Resend", r);
    }
    const message =
      item.channel === "sms"
        ? { to: item.recipient, from: v(env, "SOLAPI_SENDER"), text: m.sms }
        : {
            to: item.recipient,
            from: v(env, "SOLAPI_SENDER"),
            text: m.sms, // 알림톡이 실패하면 솔라피가 문자로 대신 보낼 때 쓰는 글
            kakaoOptions: { pfId: v(env, "SOLAPI_KAKAO_PFID"), templateId: v(env, "SOLAPI_KAKAO_TEMPLATE_ID"), variables: m.kakaoVariables },
          };
    const r = await f("https://api.solapi.com/messages/v4/send", {
      method: "POST",
      headers: { authorization: solapiAuthHeader(v(env, "SOLAPI_API_KEY"), v(env, "SOLAPI_API_SECRET")), "content-type": "application/json" },
      body: JSON.stringify({ message }),
    });
    return r.ok ? null : await failText("Solapi", r);
  } catch (e) {
    return `연결 실패: ${String((e as Error)?.name ?? "Error")}`;
  }
}
