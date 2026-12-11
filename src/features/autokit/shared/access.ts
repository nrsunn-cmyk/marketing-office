import "server-only";
import { connection } from "next/server";
import { isAdmin } from "@/features/admin/server";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** 자동화 도구 API 문: 관리자만. 비관리자에게는 있다는 것도 알리지 않는다(404). */
export async function checkProgramAccessApi(): Promise<
  { allowed: true; user: { id: string; email?: string } } | { allowed: false; error: string; status: number }
> {
  await connection(); // 요청 때만 판단한다(빌드 미리 그리기 제외)
  const { data } = await (await createSupabaseServerClient()).auth.getUser();
  if (!data.user || !(await isAdmin())) return { allowed: false, error: "찾을 수 없습니다.", status: 404 };
  return { allowed: true, user: data.user };
}

/** 서버 액션용: 어느 주소로든 호출될 수 있어 액션마다 직접 확인한다. */
export async function requireProgramAccess(): Promise<{ id: string; email?: string }> {
  const access = await checkProgramAccessApi();
  if (!access.allowed) throw new Error(access.error);
  return access.user;
}
