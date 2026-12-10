import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CATEGORY_CARD, contactHref, safeLiveUrl } from "../../../_components/nadaum-brand/portfolio-data";
import { cachedPublicCase } from "../../../_components/nadaum-brand/works-data";
import { WorksShell } from "../../../_components/nadaum-brand/works-shell";
import { WORKS_COPY } from "../../../_components/nadaum-brand/works-view";
import s from "../../../_components/nadaum-brand/nadaum.module.css";
import w from "../../../_components/nadaum-brand/works.module.css";

/**
 * FLOW-B-FE-01 공개 /works/[slug] 상세(AGY 1안: 왼쪽 커버·요약·갤러리, 오른쪽 고정 개요 카드).
 * 공개 + 유효 동의가 아니면(초안·철회·없는 주소) DB 가 null → notFound. 업종·실제 주소는 동의한 경우에만 DB 가 준다.
 * params 는 요청 때 정해지므로 Suspense 안에서 읽는다(cacheComponents).
 */
export const metadata: Metadata = { title: `${WORKS_COPY.title} | NADAUM` };

export const DETAIL_COPY = {
  back: "← 작업물 목록",
  summary: "작업 요약 · 제작 포인트",
  overview: "프로젝트 개요",
  kind: "사례 구분",
  category: "분야",
  industry: "업종",
  period: "제작 기간",
  deliverables: "납품 항목",
  cta: "이 작업처럼 의뢰하기",
  live: "실제 운영 사이트 보기 ↗",
  error: "사례를 불러오지 못했습니다. 잠시 후 다시 열어 주세요.",
} as const;

export default function WorkDetailPage({ params }: PageProps<"/works/[slug]">) {
  return (
    <WorksShell>
      <div className={w.page}>
        <Link href="/works" className={w.back}>
          {DETAIL_COPY.back}
        </Link>
        <Suspense fallback={<div className={w.pending} aria-busy="true" />}>
          {params.then(({ slug }) => (
            <Detail slug={slug} />
          ))}
        </Suspense>
      </div>
    </WorksShell>
  );
}

async function Detail({ slug }: { slug: string }) {
  const c = await cachedPublicCase(decodeURIComponent(slug));
  if (c === "error") return <p className={w.note}>{DETAIL_COPY.error}</p>;
  if (!c || !c.coverUrl) notFound();
  const live = safeLiveUrl(c.liveUrl ?? undefined);
  return (
    <div className={w.split}>
      <article>
        <Image src={c.coverUrl} alt={c.coverAlt || c.title} width={1600} height={900} unoptimized priority className={w.cover} />
        <span className={`${w.badgeInline} ${w.verified}`}>{WORKS_COPY.badge.verified}</span>
        <h1 className={w.title}>{c.title}</h1>
        <p className={w.tagline}>{c.tagline}</p>
        <section className={w.panel} aria-labelledby="work-summary">
          <h2 id="work-summary">{DETAIL_COPY.summary}</h2>
          <p>{c.summary}</p>
        </section>
        {c.gallery.length > 0 && (
          <ul className={w.gallery}>
            {c.gallery.slice(0, 8).map((g) => (
              <li key={g.url}>
                <Image src={g.url} alt={g.alt} width={1280} height={800} unoptimized />
              </li>
            ))}
          </ul>
        )}
      </article>
      <aside className={w.spec} aria-labelledby="work-overview">
        <h2 id="work-overview">{DETAIL_COPY.overview}</h2>
        <dl>
          <div>
            <dt>{DETAIL_COPY.kind}</dt>
            <dd>{WORKS_COPY.badge.verified}</dd>
          </div>
          <div>
            <dt>{DETAIL_COPY.category}</dt>
            <dd>{CATEGORY_CARD[c.category].label}</dd>
          </div>
          {c.industry && (
            <div>
              <dt>{DETAIL_COPY.industry}</dt>
              <dd>{c.industry}</dd>
            </div>
          )}
          {c.period && (
            <div>
              <dt>{DETAIL_COPY.period}</dt>
              <dd>{c.period}</dd>
            </div>
          )}
          {c.deliverables.length > 0 && (
            <div>
              <dt>{DETAIL_COPY.deliverables}</dt>
              <dd>{c.deliverables.join(" · ")}</dd>
            </div>
          )}
        </dl>
        <div className={w.actions}>
          <Link href={contactHref(c.presetServices, c.presetOther)} className={`${s.btn} ${s.btnPrimary}`}>
            {DETAIL_COPY.cta}
          </Link>
          {live && (
            <a href={live} target="_blank" rel="noopener noreferrer" className={`${s.btn} ${s.btnOutline}`}>
              {DETAIL_COPY.live}
            </a>
          )}
        </div>
      </aside>
    </div>
  );
}
