import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { parseLegalBody, type LegalBlock } from "./parse";
import { getPublicLegalDoc, LEGAL_TAG } from "./server";

/** 공개 화면(/privacy·/terms·푸터 링크)용. 게시한 문안이 없으면 null → 화면은 404, 링크는 숨김 */
export interface PublicLegalDoc {
  title: string;
  /** 시행일 YYYY-MM-DD(한국 시각) */
  effective: string;
  version: string;
  clauses: { id: string; scope: "all" | "consult" | "client"; badge: string; title: string; blocks: LegalBlock[] }[];
}
const BADGE = { all: "공통", consult: "공개 상담", client: "고객 계정" } as const;

async function read(kind: "terms" | "policy"): Promise<PublicLegalDoc | null> {
  const r = await getPublicLegalDoc(kind);
  if (!r.ok) {
    // 오류를 「게시 없음」으로 캐시하면 게시한 처리방침이 404 가 된다. 던지면 앞서 만든 화면이 남는다(QA-LEGAL-ADMIN-01 L1).
    // 배포 빌드(vercel build 가 VERCEL=1 을 넣는다)도 던져 실패시킨다: 404 가 구워진 채 배포되지 않고 앞 배포가 남는다.
    // DB 없이 하는 로컬·시험 빌드만 null 로 본다
    if (process.env.NEXT_PHASE === "phase-production-build" && process.env.VERCEL !== "1") return null;
    throw new Error("LEGAL_DOCS_READ_FAILED");
  }
  if (!r.data) return null;
  const { title, version, body, effectiveAt } = r.data;
  return {
    title,
    version,
    effective: new Date(effectiveAt).toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" }),
    clauses: parseLegalBody(body).map((c, i) => ({ id: `c${i + 1}`, badge: BADGE[c.scope], ...c, title: c.title || "안내" })),
  };
}

/** 공개 사례처럼 몇 분 캐시하고, 관리자가 게시하면 바로 지운다(updateTag) */
export async function cachedLegalDocs(): Promise<{ privacy: PublicLegalDoc | null; terms: PublicLegalDoc | null }> {
  "use cache";
  cacheLife("minutes");
  cacheTag(LEGAL_TAG);
  const [privacy, terms] = await Promise.all([read("policy"), read("terms")]);
  return { privacy, terms };
}
