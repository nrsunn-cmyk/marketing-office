import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { allowedEmailsFromEnv, isAllowedEmail } from "@/server/auth/allowlist";
import { safeReturnPath } from "@/server/auth/redirect";

/**
 * 1차 거름 (Next.js proxy). 할 일은 네 가지뿐이다.
 * 1) Supabase 세션 쿠키를 갱신해 응답에 실어 보낸다.
 * 2) 로그인 안 된 요청을 로그인 화면으로 보낸다.
 * 3) 관리자 화면(/admin, /admin/…)은 관리자가 아니면 404 로 돌려준다(ADMIN-404-01).
 *    이 앱은 cacheComponents 라 페이지 안 notFound() 는 미리 그린 껍데기가 먼저 200 으로 나간 뒤라 상태 코드를 바꿀 수 없다
 *    (Front APP-404-STATUS-01). 요청 시점 404 는 Proxy 에서만 낼 수 있다. 페이지 안 requireAdminOr404() 는 두 번째 거름으로 그대로 둔다.
 * 4) 고객 영역(/my)과 업무 영역을 가른다(FLOW-D D2): 업무 허용 이메일이 아닌 로그인(고객)이 업무 화면을 열면 /my 로 보낸다. 편의일 뿐이고 실제 경계는 아래 두 곳이다.
 * 허용 이메일 확인·데이터 권한은 서버의 src/server/auth/session.ts 와 DB RLS가 다시 확인한다.
 */

// 로그인 없이 열 수 있는 화면. /reset-password 는 재설정 메일 링크로 로그인된 뒤에만 연다.
// 루트 경로("/")는 공개 메인이며 업무실 현황("/workspace")과 관리자 화면("/admin")은 로그인이 필요하다.
// /api/notify/dispatch: 알림 주기 재발송(ADM-A3). 라우트가 CRON_SECRET 머리글을 직접 확인하고 틀리면 404 다(QA-ADM-A3-NOTIFY-01 D1)
// /api/autokit/…: 예약 발행·Meta 콜백·블로그 확장만(접두어 전체를 열지 않는다). 로그인 대신 예약 전용 토큰·Meta 서명을 라우트가 직접 확인한다(AUTOKIT-RESTORE-01)
// /robots.txt·/sitemap.xml: 검색 로봇이 로그인 없이 읽는 공개 파일(SEO-10-FOUNDATION-01). 내용은 src/app/robots.ts·sitemap.ts 가 색인 설정대로 정한다
const PUBLIC_PATHS = ["/login", "/signup", "/forgot-password", "/auth/", "/api/notify/dispatch", "/api/autokit/threads/dispatch", "/api/autokit/insta/dispatch", "/api/autokit/threads/meta/", "/api/autokit/blog/extension/", "/api/autokit/tistory/extension/", "/robots.txt", "/sitemap.xml"];

function isPublic(pathname: string): boolean {
  // /progress: 고객 진행 조회(CLIENT-PROGRESS-FRONT-01). 접수번호·전화 뒤 4자리로만 조회하고 서버가 잠금·서명을 확인한다. 정확히 일치만
  if (pathname === "/" || pathname === "/progress") return true;
  // /works·/works/<slug>: 공개 포트폴리오(FLOW-B-FE-01). 공개 + 고객 동의된 사례만 DB 가 준다. 한 단계 아래 주소만
  if (pathname === "/works" || /^\/works\/[^/]+$/.test(pathname)) return true;
  // 개인정보 처리방침·이용약관(LEGAL-PRIVACY-TERMS-FE-01). 문안 확정 전에는 화면이 404 를 낸다. 정확히 일치만
  if (pathname === "/privacy" || pathname === "/terms") return true;
  // /join/<토큰>: 고객 초대 가입, /my/login·/my/forgot-password: 고객 로그인·비밀번호 찾기(FLOW-D D2)
  if (pathname === "/my/login" || pathname === "/my/forgot-password" || /^\/join\/[^/]+$/.test(pathname)) return true;
  return PUBLIC_PATHS.some((p) => (p.endsWith("/") ? pathname.startsWith(p) : pathname === p));
}

/** 고객 화면 경로(/my 또는 /my/…) */
function isClientPath(pathname: string): boolean {
  return pathname === "/my" || pathname.startsWith("/my/");
}

/** 관리자 화면 경로(/admin 또는 /admin/…). /administrator 같은 다른 경로는 아니다 */
function isAdminPath(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

/**
 * 관리자가 아니거나 확인에 실패했을 때의 404(Tester QA-ADMIN-404-01 D1 고침).
 * 글자 한 줄이 아니라 앱의 "찾을 수 없습니다" 화면(src/app/not-found.tsx — 머리글·제목·돌아갈 길, 관리자 흔적 없음)을 404 상태로 그린다:
 * 어떤 경로에도 맞지 않는 내부 주소로 rewrite 하면 Next 가 not-found 화면을 404 로 그린다. 주소창의 주소는 그대로다.
 * 갱신된 세션 쿠키는 그대로 싣는다.
 */
const NOT_FOUND_PATH = "/_admin-not-found";
function notFoundResponse(request: NextRequest, from: NextResponse): NextResponse {
  const target = request.nextUrl.clone();
  target.pathname = NOT_FOUND_PATH;
  target.search = "";
  const res = NextResponse.rewrite(target, { status: 404, headers: { "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow" } });
  for (const c of from.cookies.getAll()) res.cookies.set(c);
  return res;
}

/** 인증 서버가 멈췄을 때 기다리는 한도. 라이브러리는 실패한 토큰 갱신을 30초쯤 되풀이해서 fetch 를 끊는 것만으로는 부족하다 */
const AUTH_WAIT_MS = 5000;
/** 업무 화면을 열 수 없을 때. 로그인 쿠키를 지우지 않아 다시 열면 이어진다 */
function authBusyResponse(): NextResponse {
  return new NextResponse(
    '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>잠시 후 다시 열어 주세요</title><main><h1>로그인을 확인하지 못했습니다</h1><p>잠시 후 다시 열어 주세요. 로그인은 그대로 남아 있습니다.</p></main></html>',
    { status: 503, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", "retry-after": "10" } },
  );
}

export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    return new NextResponse("Supabase 설정이 없습니다 (.env.local 확인).", { status: 500 });
  }

  let response = NextResponse.next({ request });
  // 화면을 여는 요청만 끊는다. 저장(POST)은 끊지 않는다. 503 을 받으면 화면이 오류로 바뀌어 쓰던 글이 사라진다(QA-HANG-GUARD-01 H1)
  const limit = request.method === "GET" || request.method === "HEAD" ? AbortSignal.timeout(AUTH_WAIT_MS) : null;
  const supabase = createServerClient(url, key, {
    ...(limit ? { global: { fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, limit]) : limit }) } } : {}),
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        for (const [k, v] of Object.entries(headers ?? {})) response.headers.set(k, v);
      },
    },
  });

  // 세션 갱신. 이 호출과 응답 반환 사이에 다른 코드를 넣지 않는다.
  const checked = await Promise.race([
    supabase.auth.getClaims(),
    ...(limit ? [new Promise<null>((done) => limit.addEventListener("abort", () => done(null), { once: true }))] : []),
  ]);
  if (!checked) {
    console.error("[proxy]", "AUTH_TIMEOUT");
    return isPublic(request.nextUrl.pathname) ? NextResponse.next({ request }) : authBusyResponse();
  }
  const { data } = checked;
  const loggedIn = Boolean(data?.claims?.sub);
  const { pathname } = request.nextUrl;
  const redirectTo = (target: string) => {
    const u = request.nextUrl.clone();
    u.pathname = target;
    u.search = "";
    const r = NextResponse.redirect(u);
    for (const c of response.cookies.getAll()) r.cookies.set(c);
    return r;
  };
  if (!loggedIn && isClientPath(pathname) && !isPublic(pathname)) return redirectTo("/my/login");

  if (!loggedIn && !isPublic(request.nextUrl.pathname)) {
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = "";
    // H1: 화면을 여는 요청(GET·HEAD)이고 허용 경로면 돌아갈 주소를 넘긴다. 서버 액션 POST·허용 밖 경로는 지금처럼 버린다.
    // 로그인 때 서버가 한 번 더 검사한다(src/app/login/actions.ts).
    if (request.method === "GET" || request.method === "HEAD") {
      const back = safeReturnPath(request.nextUrl.pathname + request.nextUrl.search);
      if (back) login.searchParams.set("next", back);
    }
    const redirect = NextResponse.redirect(login);
    for (const c of response.cookies.getAll()) redirect.cookies.set(c);
    return redirect;
  }
  // 관리자 화면만 요청 시점에 관리자 여부를 확인한다(이 경로에만 RPC 1번). 확인 오류도 404(관리자 화면을 보여 주지 않는 쪽으로)
  if (loggedIn && isAdminPath(request.nextUrl.pathname)) {
    const { data: isAdmin, error } = await supabase.rpc("admin_whoami");
    if (error || isAdmin !== true) return notFoundResponse(request, response);
  }
  const email = data?.claims?.email;
  if (
    loggedIn && typeof email === "string" && !isAllowedEmail(email, allowedEmailsFromEnv()) &&
    (request.method === "GET" || request.method === "HEAD") &&
    !isPublic(pathname) && !isClientPath(pathname) && !isAdminPath(pathname) && pathname !== "/suspended" &&
    pathname !== NOT_FOUND_PATH // 관리자 거절의 내부 이동(rewrite)도 proxy 를 다시 거친다
  ) {
    return redirectTo("/my");
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
