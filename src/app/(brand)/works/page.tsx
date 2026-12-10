import type { Metadata } from "next";
import Link from "next/link";
import { PORTFOLIO_ITEMS, WORKS_COPY, caseToPortfolioItem } from "../../_components/nadaum-brand/portfolio-data";
import { cachedPublicCases } from "../../_components/nadaum-brand/works-data";
import { WorksShell } from "../../_components/nadaum-brand/works-shell";
import { WorksView } from "../../_components/nadaum-brand/works-view";
import s from "../../_components/nadaum-brand/nadaum.module.css";
import w from "../../_components/nadaum-brand/works.module.css";

/**
 * FLOW-B-FE-01 공개 /works 목록(AGY 1안). 공개 + 유효 동의 사례(몇 분 캐시)와 콘셉트 시안 7개를 구분해 보여 준다.
 * 못 읽거나 0건이면 실제 사례 칸 대신 안내 한 줄(가짜 실적 금지). 검색 노출은 홈과 같은 기준(루트 noindex)을 따른다.
 * shortcut: 공개 사례는 처음 24개까지만(서버 함수에 커서가 없다), 24개를 넘으면 Backend 에 커서 추가 요청 후 '더 보기'.
 */
export const metadata: Metadata = { title: `${WORKS_COPY.title} | NADAUM`, description: WORKS_COPY.sub };

export default async function WorksPage() {
  const verified = ((await cachedPublicCases()) ?? []).flatMap((c) => caseToPortfolioItem(c) ?? []);
  return (
    <WorksShell>
      <div className={w.page}>
        <div className={w.top}>
          <div>
            <h1 className={w.title}>{WORKS_COPY.title}</h1>
            <p className={w.sub}>{WORKS_COPY.sub}</p>
          </div>
          <Link href="/#contact" className={`${s.btn} ${s.btnPrimary}`}>
            {WORKS_COPY.cta}
          </Link>
        </div>
        <WorksView verified={verified} concepts={PORTFOLIO_ITEMS} />
      </div>
    </WorksShell>
  );
}
