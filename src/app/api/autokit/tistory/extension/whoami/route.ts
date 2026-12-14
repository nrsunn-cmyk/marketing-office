import { extensionRpc, extensionToken, unauthorized } from "@/features/autokit/tistory/extension-api";
import { privateJson } from "@/features/autokit/tistory/utils/privateResponse";
import { APP_VERSION } from "@/features/autokit/tistory/utils/version";

/** 크롬 확장 연결 확인 */
export async function GET(request: Request) {
  const token = extensionToken(request);
  if (!token) return unauthorized();
  try {
    const email = await extensionRpc<string>("me", token);
    if (!email) return unauthorized();
    return privateJson({ email, isAdmin: true, latestVersion: APP_VERSION, downloadUrl: "/admin/autokit/tistory/api/extension-zip" });
  } catch {
    return privateJson({ error: "연결을 확인하지 못했습니다." }, { status: 503 });
  }
}
