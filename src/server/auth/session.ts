import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { isAdmin } from "@/features/admin/server";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { allowedEmailsFromEnv, isAllowedEmail } from "./allowlist";
import { isAdminReturnPath, safeReturnPath } from "./redirect";

/**
 * 인증 확인 계층 (Next.js 권장 Data Access Layer).
 * proxy 의 검사는 빠른 1차 거름일 뿐이고, 데이터를 읽거나 쓰는 모든 서버 코드는 이 함수를 거친다.
 */

export interface SessionUser {
  userId: string;
  email: string;
}

/**
 * 로그인 상태(요청당 한 번). suspended: 관리자가 이용을 정지한 계정(ADM-B2, DB public.my_account_suspended).
 * 정지 확인에 실패하면(일시 오류) 정지가 아닌 것으로 본다 — DB RLS(app.owns_workspace)가 한 번 더 막는다.
 */
export const getSessionState = cache(async (): Promise<{ user: SessionUser | null; suspended: boolean }> => {
  // 로그인 확인은 항상 요청 시점에 한다(만료 시각 비교 때문에 미리 렌더링할 수 없다)
  await connection();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) return { user: null, suspended: false };
  const email = typeof claims.email === "string" ? claims.email : null;
  if (!isAllowedEmail(email, allowedEmailsFromEnv())) return { user: null, suspended: false };
  const user = { userId: claims.sub, email: email as string };
  const { data: suspended, error: sErr } = await supabase.rpc("my_account_suspended" as never);
  // 운영·로컬 Supabase 에서는 API 사전 요청 함수가 정지 계정의 모든 요청을 ACCOUNT_SUSPENDED 로 거절한다(이 확인 요청 포함)
  if (sErr && /ACCOUNT_SUSPENDED/.test(sErr.message ?? "")) return { user: null, suspended: true };
  if (sErr) console.error("[getSessionState]", sErr.code ?? "UNKNOWN");
  return suspended === true ? { user: null, suspended: true } : { user, suspended: false };
});

/** JWT를 검증해 로그인 사용자를 돌려준다. 없거나 허용되지 않은 계정·이용 정지 계정이면 null. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => (await getSessionState()).user);

/** 로그인하지 않았거나 허용되지 않은 계정이면 로그인 화면으로, 이용 정지 계정이면 정지 안내 화면으로 보낸다. */
export async function requireUser(): Promise<SessionUser> {
  const s = await getSessionState();
  if (s.suspended) redirect("/suspended");
  if (!s.user) redirect("/login");
  return s.user;
}

/** 로그인 뒤 역할에 맞는 첫 화면을 고른다. 관리자 화면의 권한 확인은 화면에서도 수행한다. */
export async function getSignedInHome(): Promise<"/admin" | "/workspace"> {
  return (await isAdmin()) ? "/admin" : "/workspace";
}

/**
 * ADMIN-LOGIN-NEXT-IMPL-01(H1): 로그인 뒤 갈 곳. next 가 허용 경로면 그리로, 아니면 역할별 첫 화면.
 * 관리자가 아닌 계정의 /admin* next 는 404 가 아니라 /workspace(next 가 없을 때와 같아 관리자 화면 존재를 알려 주지 않는다).
 * isAdmin 은 요청당 cache 라 한 번만 부른다. 확인 실패는 isAdmin 이 false(관리자 아님)로 돌려준다.
 * next 값은 로그에 남기지 않는다(상담 id 등이 들어 있을 수 있다).
 */
export async function resolveSignedInDestination(next: unknown): Promise<string> {
  const dest = safeReturnPath(next);
  const admin = await isAdmin();
  if (!dest) return admin ? "/admin" : "/workspace";
  if (admin && dest.split(/[?#]/, 1)[0] === "/workspace") return "/admin";
  if (isAdminReturnPath(dest) && !admin) return "/workspace";
  return dest;
}

export interface Workspace {
  id: string;
  name: string;
  timezone: string;
}

export const getWorkspace = cache(async (): Promise<Workspace | null> => {
  await requireUser();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("workspaces").select("id, name, timezone").maybeSingle();
  if (error) throw new Error(`업무실을 불러오지 못했습니다: ${error.message}`);
  return data;
});

/** 업무실이 아직 없으면 처음 설정 화면으로 보낸다. */
export async function requireWorkspace(): Promise<{ user: SessionUser; workspace: Workspace }> {
  const user = await requireUser();
  const workspace = await getWorkspace();
  if (!workspace) redirect("/setup");
  return { user, workspace };
}
