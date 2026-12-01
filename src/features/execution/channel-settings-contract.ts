/**
 * DEC24-CHANNEL-OPTIONS-01 광고·SNS 연동 설정 계약(화면·서버 공용, 서버 전용 코드 없음).
 * 원본: migration 20261201008000_channel_connection_options.sql, 서버 channel-settings.ts.
 * 화면은 상태 배지를 이 displayStatus 로만 계산한다(규칙을 한 곳에 둔다 — Front msg_86733bc6abac).
 */
export type ExternalChannelKey = "crm" | "search_ad" | "social_api";
export type AccessScope = "read_only" | "execute";
export type MetricsSchedule = "off" | "daily";
export const PAID_CHANNELS: ExternalChannelKey[] = ["search_ad", "social_api"];

export interface ChannelSetting {
  channel: ExternalChannelKey;
  status: "disconnected" | "connected" | "error";
  keySaved: boolean;
  accountLabel: string;
  externalAccountHint: string;
  accessScope: AccessScope;
  metricsSchedule: MetricsSchedule;
  monthlyBudgetWon: number;
  perRunLimitWon: number;
  lastCheckedAt: string | null;
  lastErrorCode: string | null;
  updatedAt: string | null;
}

/** 인계서 상태 배지 5종 중 하나(키 등록됨은 keySaved 로 따로 붙인다) */
export type DisplayStatus = "not_connected" | "hold_blocked" | "connected_readonly" | "connected_active";
export function displayStatus(s: Pick<ChannelSetting, "status" | "keySaved" | "accessScope">, held: boolean): DisplayStatus {
  if (s.status === "disconnected" || !s.keySaved) return "not_connected";
  if (s.accessScope === "execute") return held ? "hold_blocked" : "connected_active";
  return "connected_readonly";
}

