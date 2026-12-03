/** AuthShell(늘 어두운 인증 화면)을 쓰는 경로. auth-paths.test.ts 가 실제 페이지와 같은지 본다 */
export const AUTH_PATHS = ["/login", "/signup", "/forgot-password", "/reset-password"] as const;

export function isAuthPath(pathname: string): boolean {
  return (AUTH_PATHS as readonly string[]).includes(pathname);
}
