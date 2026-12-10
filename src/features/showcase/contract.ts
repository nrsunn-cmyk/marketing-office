/**
 * FLOW-B-IMPL-01 공개 사례 계약(migration 20261210003000). 화면·서버 공용(서버 전용 코드 없음).
 * - 분류 7종은 홈 작업물 레일(PortfolioCategory)과 같다.
 * - 공개 범위 다섯 칸. 서명할 때는 scopeSig 순서(DB app.public_case_scope_sig 와 같다).
 */
export const CASE_CATEGORIES = ["website", "detail", "logo", "image", "sns", "video", "music"] as const;
export type CaseCategory = (typeof CASE_CATEGORIES)[number];
export const isCaseCategory = (v: unknown): v is CaseCategory => typeof v === "string" && (CASE_CATEGORIES as readonly string[]).includes(v);

export const CASE_STATUSES = ["draft", "published", "withdrawn"] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

export const SCOPE_KEYS = ["show_client_name", "show_logo", "show_images", "show_industry", "show_live_url"] as const;
export type CaseScope = Record<(typeof SCOPE_KEYS)[number], boolean>;
export const SCOPE_LABELS: Record<(typeof SCOPE_KEYS)[number], string> = {
  show_client_name: "고객사 이름",
  show_logo: "로고",
  show_images: "결과물 사진",
  show_industry: "업종",
  show_live_url: "실제 사이트 주소",
};

/** 서명용 범위 문자열(정해진 순서, 값이 불린이 아니면 그 칸은 빈칸) */
export function scopeSig(scope: Partial<Record<string, unknown>>): string {
  return SCOPE_KEYS.map((k) => (typeof scope[k] === "boolean" ? String(scope[k]) : null))
    .filter((v) => v !== null)
    .join(",");
}

export function isCaseScope(v: unknown): v is CaseScope {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const keys = Object.keys(v).sort();
  return keys.length === SCOPE_KEYS.length && [...SCOPE_KEYS].sort().every((k, i) => keys[i] === k && typeof (v as Record<string, unknown>)[k] === "boolean");
}

/** 공개 칸(익명 목록·상세, 고객 미리 보기) */
export interface PublicCase {
  slug: string;
  category: CaseCategory;
  title: string;
  tagline: string;
  summary: string;
  industry: string | null;
  period: string | null;
  deliverables: string[];
  liveUrl: string | null;
  presetServices: string[];
  presetOther: string | null;
  /** 공개 버킷 주소(없으면 null) */
  coverUrl: string | null;
  coverAlt: string | null;
  gallery: { url: string; alt: string }[];
  publishedAt: string | null;
}

export const CASE_SLUG_RE = /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/;
