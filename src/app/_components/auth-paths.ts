/** AuthShell(늘 어두운 인증 화면)을 쓰는 경로. auth-paths.test.ts 가 실제 페이지와 같은지 본다 */
export const AUTH_PATHS = ["/login", "/signup", "/forgot-password", "/reset-password"] as const;

export function isAuthPath(pathname: string): boolean {
  return (AUTH_PATHS as readonly string[]).includes(pathname);
}

/** 화면 밖 바탕(당김 튕김·스크롤바)도 #07050e 다크로 둘 경로: 인증 화면 + 공개 홈(같은 바탕, HOME-EDGE-DARK-01) */
export function isDarkEdgePath(pathname: string): boolean {
  return isAuthPath(pathname) || pathname === "/";
}
