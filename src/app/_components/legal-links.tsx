import Link from "next/link";
import { LEGAL_COPY, LEGAL_DOCS, type LegalDocs, type LegalKind } from "./legal-docs";
import l from "./legal.module.css";

const KINDS: LegalKind[] = ["privacy", "terms"];

/** 공용 푸터 링크. 처리방침은 다른 링크보다 뚜렷하게(개인정보 보호법 제30조 2항). 문안이 없는 문서는 그리지 않는다 */
export function LegalFooterLinks({ docs = LEGAL_DOCS }: { docs?: LegalDocs }) {
  return KINDS.filter((k) => docs[k]).map((k) => (
    <Link key={k} href={`/${k}`} prefetch={false} className={`${l.footLink} ${k === "privacy" ? l.footStrong : ""}`}>
      {LEGAL_COPY[k].link}
    </Link>
  ));
}

/** 동의 칸 아래 전문 링크. 적던 글이 사라지지 않게 새 탭으로 연다 */
export function LegalFullLink({ kind, docs = LEGAL_DOCS }: { kind: LegalKind; docs?: LegalDocs }) {
  if (!docs[kind]) return null;
  return (
    <a href={`/${kind}`} target="_blank" rel="noopener noreferrer" className={l.fullLink}>
      {LEGAL_COPY[kind].full} <span aria-hidden="true">→</span>
      <span className={l.sr}>(새 탭)</span>
    </a>
  );
}
