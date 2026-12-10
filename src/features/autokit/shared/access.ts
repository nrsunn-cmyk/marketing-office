import "server-only";
import { isAdmin } from "@/features/admin/server";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** 자동화 도구 API 문: 관리자만. 비관리자에게는 있다는 것도 알리지 않는다(404). */
export async function checkProgramAccessApi(): Promise<
  { allowed: true; user: { id: string; email?: string } } | { allowed: false; error: string; status: number }
> {
  const { data } = await (await createSupabaseServerClient()).auth.getUser();
  if (!data.user || !(await isAdmin())) return { allowed: false, error: "찾을 수 없습니다.", status: 404 };
  return { allowed: true, user: data.user };
}
