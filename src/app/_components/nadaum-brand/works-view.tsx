"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { PORTFOLIO_COPY as P, filterItems, type PortfolioFilter, type PortfolioItem } from "./portfolio-data";
import w from "./works.module.css";

export const WORKS_COPY = {
  title: "나다움 작업물",
  sub: "고객의 공개 동의를 받은 실제 사례를 먼저 보여 드리고, 참고용 콘셉트 시안을 구분해 안내합니다.",
  cta: "이 작업들처럼 의뢰하기",
  verifiedHead: "확인된 실제 사례",
  conceptHead: "참고용 콘셉트 시안",
  empty: "아직 공개된 실제 사례가 없습니다. 참고용 콘셉트 시안을 먼저 둘러보세요.",
  badge: { verified: "확인된 실제 사례", concept: "콘셉트 시안" },
} as const;

function Card({ item }: { item: PortfolioItem }) {
  const body = (
    <>
      <span className={w.media}>
        <Image src={item.thumbnailSrc} alt={item.thumbnailAlt} width={1280} height={800} unoptimized className={w.img} />
        <span className={`${w.badge} ${item.kind === "verified" ? w.verified : w.concept}`}>{WORKS_COPY.badge[item.kind]}</span>
      </span>
      <span className={w.meta}>
        <span className={w.cat}>{item.categoryLabel}</span>
        <span className={w.cardTitle}>{item.title}</span>
        <span className={w.cardLine}>{item.tagline}</span>
      </span>
    </>
  );
  // 실제 사례는 상세 페이지로, 콘셉트는 상세가 없어 카드만(링크 없음)
  return item.href ? (
    <Link href={item.href} className={w.card}>
      {body}
    </Link>
  ) : (
    <div className={w.card}>{body}</div>
  );
}

/** /works 목록: 분류 8종 필터(전체 + 7종), 실제 사례(2열, 0건이면 안내 한 줄) → 콘셉트 시안(3열) */
export function WorksView({ verified, concepts }: { verified: readonly PortfolioItem[]; concepts: readonly PortfolioItem[] }) {
  const [filter, setFilter] = useState<PortfolioFilter>("all");
  const v = filterItems(verified, filter);
  const c = filterItems(concepts, filter);
  return (
    <>
      <div className={w.filters} role="group" aria-label={P.filtersLabel}>
        {P.filters.map((f) => (
          <button key={f.key} type="button" className={`${w.chip}${filter === f.key ? ` ${w.chipOn}` : ""}`} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
            {f.label}
          </button>
        ))}
      </div>
      {verified.length === 0 ? (
        <p className={w.note}>{WORKS_COPY.empty}</p>
      ) : (
        v.length > 0 && (
          <section aria-labelledby="works-verified">
            <h2 id="works-verified" className={w.secHead}>
              {WORKS_COPY.verifiedHead}
            </h2>
            <ul className={w.grid2}>
              {v.map((i) => (
                <li key={i.id}>
                  <Card item={i} />
                </li>
              ))}
            </ul>
          </section>
        )
      )}
      {c.length > 0 && (
        <section aria-labelledby="works-concept">
          <h2 id="works-concept" className={w.secHead}>
            {WORKS_COPY.conceptHead}
          </h2>
          <ul className={w.grid3}>
            {c.map((i) => (
              <li key={i.id}>
                <Card item={i} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
