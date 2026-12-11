/** LEGAL-PRIVACY-TERMS-01 개인정보 처리방침(/privacy)·이용약관(/terms). 화면은 AGY 3안(주인님 2026-12-11 확정) */
export type LegalKind = "privacy" | "terms";
export type LegalScope = "all" | "consult" | "client";
export type LegalClause = {
  id: string;
  /** all 은 어느 범위를 골라도 보인다 */
  scope: LegalScope;
  badge: string;
  title: string;
  body: string[];
  list?: string[];
  table?: { caption: string; head: string[]; rows: string[][] };
};
export type LegalDoc = {
  effective: string;
  version: string;
  /** 처리방침 위쪽 핵심 요약 카드 */
  summary?: { label: string; value: string; desc: string }[];
  clauses: LegalClause[];
};
export type LegalDocs = Record<LegalKind, LegalDoc | null>;

/**
 * 주인님이 확정한 문안만 넣는다. null 이면 그 화면은 404 이고 모든 링크가 숨는다(초안이 공개되지 않게).
 * 넣기 전에 proxy.ts 의 공개 경로에 /privacy·/terms 가 있는지 확인한다(없으면 손님이 로그인 화면으로 간다).
 */
export const LEGAL_DOCS: LegalDocs = { privacy: null, terms: null };

export const LEGAL_COPY = {
  privacy: { title: "개인정보 처리방침", link: "개인정보 처리방침", full: "개인정보 처리방침 전문 보기" },
  terms: { title: "고객 포털 서비스 이용약관", link: "이용약관", full: "이용약관 전문 보기" },
} as const;
export const LEGAL_SCOPES: { key: LegalScope; label: string }[] = [
  { key: "all", label: "전체 보기" },
  { key: "consult", label: "공개 상담 범위" },
  { key: "client", label: "고객 계정 가입 범위" },
];
export const clausesIn = (clauses: LegalClause[], scope: LegalScope) =>
  scope === "all" ? clauses : clauses.filter((c) => c.scope === "all" || c.scope === scope);
