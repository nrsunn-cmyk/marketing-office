import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/server/supabase/server";

/**
 * 자동화 도구(AUTOKIT) 공용 DB 연결. 원본은 관리자 키(service role)를 썼지만 앱 규칙 C05에 따라 로그인한 관리자 권한으로만 접속한다.
 * 표·파일 모두 RLS 가 「관리자 본인 것」만 허용한다(20261210010000_autokit_image).
 * 원본 코드가 표 형식을 스스로 검사하므로 형식 없는 연결로 넘긴다.
 */
export async function createClient(): Promise<SupabaseClient> {
  return (await createSupabaseServerClient()) as unknown as SupabaseClient;
}
export const createAdminClient = createClient;
