import type { PublicLegalDoc } from "@/features/legal/public";

/**
 * LEGAL-PRIVACY-TERMS-01 개인정보 처리방침(/privacy)·이용약관(/terms). 화면은 AGY 3안(주인님 2026-12-11 확정).
 * 문안은 관리자가 /admin/legal 에서 게시한 것만 온다(cachedLegalDocs). 게시 전이면 null → 화면은 404, 링크는 숨김.
 */
export type LegalDoc = PublicLegalDoc;
export type LegalKind = "privacy" | "terms";
export type LegalDocs = Record<LegalKind, LegalDoc | null>;
export type LegalScope = "all" | "consult" | "client";

export const LEGAL_COPY = {
  privacy: { link: "개인정보 처리방침", full: "개인정보 처리방침 전문 보기", cross: "개인정보 처리방침 보기" },
  terms: { link: "이용약관", full: "이용약관 전문 보기", cross: "서비스 이용약관 보기" },
} as const;
export const LEGAL_SCOPES: { key: LegalScope; label: string }[] = [
  { key: "all", label: "전체 보기" },
  { key: "consult", label: "공개 상담 범위" },
  { key: "client", label: "고객 계정 가입 범위" },
];
/** 공통(all) 조항은 어느 범위를 골라도 보인다 */
export const clausesIn = (clauses: LegalDoc["clauses"], scope: LegalScope) =>
  scope === "all" ? clauses : clauses.filter((c) => c.scope === "all" || c.scope === scope);
