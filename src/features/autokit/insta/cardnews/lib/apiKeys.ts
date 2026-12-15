import "server-only";
// AUTOKIT-CARDNEWS-01: 원본 user_api_keys(회원 본인 평문 키) 대신 앱 공용 autokit_api_keys(암호문, 모든 관리자 공유)를 쓴다.
import { getUserApiKey as getSharedKey, getRegisteredApiKeys as getSharedRegistered } from "@/features/autokit/shared/api-keys";

export type ApiKeyProvider = "openai" | "gemini" | "anthropic";
/** 배경 무료 사진 검색(v1.63) — 공용 키 항목, 다른 도구에서 넣은 키 그대로 재사용 */
export type PhotoKeyProvider = "pixabay" | "pexels";
/** 설정 화면에서 저장·삭제할 수 있는 키(AI 키 + 공용 연동 키, v1.24) */
export type SettingsKeyProvider = ApiKeyProvider | "cronjob_org_api_key";

export const PROVIDER_LABELS: Record<SettingsKeyProvider, string> = {
  openai: "OpenAI API 키 (선택 - 문구 기획용)",
  gemini: "Google Gemini API 키 (배경 이미지 생성에 필수, 문구 기획에도 사용)",
  anthropic: "Anthropic Claude API 키 (선택 - 문구 기획용)",
  cronjob_org_api_key: "cron-job.org API 키 (선택 - 인스타 예약 게시를 내 cron-job.org로 실행할 때)",
};

export const ALL_PROVIDERS: SettingsKeyProvider[] = ["openai", "gemini", "anthropic", "cronjob_org_api_key"];

export async function getUserApiKey(userId: string, provider: ApiKeyProvider | PhotoKeyProvider | "apify"): Promise<string | null> {
  return getSharedKey(userId, provider);
}

/** 이 화면에서 쓰는 키만 등록 여부(가린 값)로 돌려준다 */
export async function getRegisteredApiKeys(userId: string): Promise<Record<string, { registered: boolean; maskedKey?: string }>> {
  const all = await getSharedRegistered(userId);
  return Object.fromEntries(ALL_PROVIDERS.map((p) => [p, all[p] ?? { registered: false }]));
}
