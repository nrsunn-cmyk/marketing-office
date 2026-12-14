import type { NotifyRow } from "@/features/admin/notify";

/**
 * NOTIFY-SETTINGS-1(1안 r2) 화면 표시 전용 순수 함수. 받는 사람을 일부 가리고, 알림 상태를 배지 색으로 대응한다.
 * 원문 확인과 다시 보내기는 운영 상태 화면(/admin/ops)에 그대로 둔다.
 */

/** a@x.kr → a***@x.kr. 모양이 이상하면 통째로 가린다 */
export function maskEmail(s: string): string {
  const at = s.lastIndexOf("@");
  if (at < 1 || at === s.length - 1) return "***";
  return `${s[0]}***${s.slice(at)}`;
}

/** 01012345678 → 010-****-5678. 숫자만 보고 끝 4자리만 남긴다 */
export function maskPhone(s: string): string {
  const d = s.replace(/\D/g, "");
  if (d.length < 8) return "***";
  return d.length >= 10 ? `${d.slice(0, 3)}-****-${d.slice(-4)}` : `****-${d.slice(-4)}`;
}

export const maskRecipient = (channel: NotifyRow["channel"], s: string) => (channel === "client_sms" ? s : channel === "email" ? maskEmail(s) : maskPhone(s)); // client_sms 는 이미 「고객」

/** 카드에 보일 받는 사람 한 줄: 첫 사람만 가려 보이고 나머지는 「외 n명」 */
export function maskList(kind: "email" | "phone", list: string[]): string {
  if (list.length === 0) return "받는 사람 없음";
  const first = kind === "email" ? maskEmail(list[0]!) : maskPhone(list[0]!);
  return list.length > 1 ? `${first} 외 ${list.length - 1}명` : first;
}

export type BadgeTone = "ok" | "warn" | "err" | "off";

/** 알림 상태 4개 → 글자와 배지 색(r2: 보냄=ok, 보낼 차례·보내는 중=warn, 실패=err. off 는 키 없음 카드 전용) */
export const NOTIFY_STATUS: Record<NotifyRow["status"], { label: string; tone: BadgeTone }> = {
  sent: { label: "보냄", tone: "ok" },
  pending: { label: "보낼 차례", tone: "warn" },
  sending: { label: "보내는 중", tone: "warn" },
  failed: { label: "실패", tone: "err" },
};

export const NOTIFY_CHANNEL_NAME: Record<NotifyRow["channel"], string> = { email: "메일", sms: "문자", kakao: "카카오톡", client_sms: "고객 문자" };
