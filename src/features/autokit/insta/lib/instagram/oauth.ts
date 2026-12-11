import "server-only";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { siteUrl } from "@/server/env";
import { checkProgramAccessApi } from "@/features/autokit/shared/access";
import { decryptKey, encryptKey } from "@/features/autokit/shared/crypto";
import type { InstagramBusinessAccount } from "@/features/autokit/insta/lib/instagram/client";
import type { InstagramAuthMethod } from "@/features/autokit/insta/types/post";

const BASE = "/admin/autokit/insta";
const STATE = "autokit_insta_state";
const PENDING = "autokit_insta_pending";
const DAYS_60 = 60 * 86_400;

/** Meta 앱에 등록할 주소들 */
export const instaUrls = () => ({
  host: new URL(siteUrl()).host,
  facebook_login: `${siteUrl()}${BASE}/api/instagram/callback`,
  instagram_login: `${siteUrl()}${BASE}/api/instagram/callback/byok`,
});

const cookieOptions = () => ({ httpOnly: true, sameSite: "lax" as const, secure: siteUrl().startsWith("https:"), path: BASE, maxAge: 600 });

/** 연결 시작: 돌아왔을 때 내가 시작한 연결인지 확인할 1회용 값 */
export async function newOAuthState(): Promise<string> {
  const state = crypto.randomUUID();
  (await cookies()).set(STATE, state, cookieOptions());
  return state;
}

/** 토큰 만료 시각. Meta 가 유효 기간을 안 주면 공식 문서 기준 60일 */
export const tokenExpiry = (seconds: number) => new Date(Date.now() + (seconds > 0 ? seconds : DAYS_60) * 1000).toISOString();

/** Facebook 방식: 페이지를 고르기 전까지 토큰과 후보를 암호화한 쿠키에 10분만 둔다 */
export interface PendingConnection {
  accessToken: string;
  expiresInSeconds: number;
  candidates: InstagramBusinessAccount[];
}
export async function setPending(userId: string, pending: PendingConnection): Promise<void> {
  (await cookies()).set(PENDING, encryptKey(JSON.stringify(pending), `${userId}:insta_pending`), cookieOptions());
}
export async function readPending(userId: string): Promise<PendingConnection | null> {
  const raw = (await cookies()).get(PENDING)?.value;
  try {
    return raw ? (JSON.parse(decryptKey(raw, `${userId}:insta_pending`)) as PendingConnection) : null;
  } catch {
    return null;
  }
}
export const clearPending = async () => (await cookies()).delete({ name: PENDING, path: BASE });

/** 두 콜백 주소의 공통 처리: 관리자·1회용 값 확인 → 방식별 처리(돌아갈 화면을 돌려줌) */
export async function handleCallback(request: NextRequest, method: InstagramAuthMethod, connect: (userId: string, code: string, redirectUri: string) => Promise<string>): Promise<NextResponse> {
  const access = await checkProgramAccessApi();
  if (!access.allowed) return new NextResponse("Not Found", { status: 404 });
  const go = (path: string) => NextResponse.redirect(`${siteUrl()}${BASE}${path}`);
  const fail = (reason: string) => go(`/settings?error=connect_failed&reason=${encodeURIComponent(reason)}`);
  const jar = await cookies();
  const expected = jar.get(STATE)?.value;
  jar.delete({ name: STATE, path: BASE });
  const q = request.nextUrl.searchParams;
  const oauthError = q.get("error_description") ?? q.get("error_reason") ?? q.get("error");
  if (oauthError) return fail(oauthError.slice(0, 200));
  const code = q.get("code");
  if (!code || !expected || q.get("state") !== expected) return fail("연결 확인 값이 맞지 않습니다. 설정 화면에서 다시 연결해 주세요.");
  try {
    return go(await connect(access.user.id, code, instaUrls()[method]));
  } catch (e) {
    return fail(e instanceof Error ? e.message.slice(0, 300) : "알 수 없는 오류가 발생했습니다.");
  }
}
