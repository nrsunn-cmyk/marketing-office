/** 구글 블로그의 보관 기간에 따른 예약 상한. 워드프레스 원고는 직접 삭제한다. */
export function scheduleRetentionLimit(platform: "wordpress" | "blogger", expiresAt: string | null | undefined): number | undefined {
  if (platform !== "blogger" || !expiresAt) return undefined;
  const expiry = Date.parse(expiresAt);
  return Number.isFinite(expiry) ? expiry - 24 * 3600_000 : undefined;
}
