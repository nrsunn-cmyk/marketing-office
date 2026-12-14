import "server-only";
import { getUserApiKey, type ApiKeyProvider } from "@/features/autokit/shared/api-keys";
 
type AdminDb = { from: (table: string) => any };

// 원본은 user_api_keys 평문. 앱은 자동화 도구 공용 키(autokit_api_keys, 앱 암호화)를 쓴다. admin 인자는 원본 호출 모양을 지키려고 남긴다.
export async function getMemberKey(_admin: AdminDb, userId: string, provider: string): Promise<string | null> {
  const v = ((await getUserApiKey(userId, provider as ApiKeyProvider)) ?? "").trim();
  return v || null;
}
