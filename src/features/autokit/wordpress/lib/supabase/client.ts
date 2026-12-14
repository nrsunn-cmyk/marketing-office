import { createBrowserClient } from "@supabase/ssr";

// 원본 lib/supabase/client.ts: 화면이 「로그인 계정이 바뀌었는지」만 확인한다(DB 읽기·쓰기는 서버 API 로만).
export function createClient() {
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
}
