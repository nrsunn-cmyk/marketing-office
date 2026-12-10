import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { supabasePublicEnv } from "@/server/env";
import type { Database } from "./database.types";

/** 요청마다 ms 안에 끝나지 않으면 실제로 끊는 fetch. 끊긴 요청은 supabase-js 가 error 로 돌려준다 */
export function timeoutFetch(ms: number, base: typeof fetch = fetch): typeof fetch {
  return (input, init) => {
    const t = AbortSignal.timeout(ms);
    return base(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, t]) : t });
  };
}

/**
 * 요청마다 새로 만드는 서버용 Supabase 클라이언트.
 * 로그인한 사용자 권한으로만 DB에 접속하므로 RLS가 적용된다 (C05: service role 사용 금지).
 * timeoutMs: 저장소가 멈춰도 응답이 붙잡히지 않게, 이 클라이언트의 모든 요청을 그 시간 뒤 끊는다(TS-02).
 */
export async function createSupabaseServerClient(opts: { snapshot?: boolean; timeoutMs?: number } = {}) {
  const { url, publishableKey } = supabasePublicEnv();
  const cookieStore = await cookies();
  // snapshot: 쿠키를 지금 읽어 둔다. 응답 뒤까지 도는 작업은 요청 쿠키를 읽을 수 없기 때문이다
  const frozen = opts.snapshot ? cookieStore.getAll() : null;
  return createServerClient<Database>(url, publishableKey, {
    ...(opts.timeoutMs ? { global: { fetch: timeoutFetch(opts.timeoutMs) } } : {}),
    cookies: {
      getAll() {
        return frozen ?? cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // 서버 컴포넌트 렌더 중에는 쿠키를 쓸 수 없다. 세션 갱신은 proxy 가 맡는다.
        }
      },
    },
  });
}

/**
 * 쿠키를 읽지 않는 익명 클라이언트(FLOW-B 공개 사례 목록·상세). 쿠키를 안 읽으니 홈·/works 가 캐시(revalidate)될 수 있다.
 * 익명 권한(publishable key)뿐이라 공개 RPC 만 부를 수 있다(C05 그대로).
 */
export async function createSupabaseAnonClient(opts: { timeoutMs?: number } = {}) {
  const { url, publishableKey } = supabasePublicEnv();
  const { createClient } = await import("@supabase/supabase-js");
  return createClient<Database>(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(opts.timeoutMs ? { global: { fetch: timeoutFetch(opts.timeoutMs) } } : {}),
  });
}
