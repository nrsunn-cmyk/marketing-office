import "server-only";
import { getUserApiKey } from "@/features/autokit/shared/api-keys";

/** Facebook 페이지 방식에 쓸 본인 앱. 전용 칸이 비어 있으면 Instagram 칸 값을 쓴다(ID·시크릿은 같은 칸 묶음에서). */
export async function facebookApp(userId: string): Promise<{ id: string | null; secret: string | null }> {
  const id = await getUserApiKey(userId, "facebook_app_id");
  return id
    ? { id, secret: await getUserApiKey(userId, "facebook_app_secret") }
    : { id: await getUserApiKey(userId, "meta_app_id"), secret: await getUserApiKey(userId, "meta_app_secret") };
}
