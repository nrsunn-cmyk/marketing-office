import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { getQuoteSummary } from "@/features/quotes/server";
import { AppNav } from "../_components/app-nav";
import styles from "../ui.module.css";
import q from "./quotes.module.css";
import { QUOTES_COPY, count, monthLabel, parseQuoteRange, won } from "./quotes-range";

export const metadata: Metadata = { title: "확정 견적 현황 · 마케팅 업무실" };

/** ADM-E1 확정 견적 현황(주인님 11-30: 관리자 화면이 아니라 업무실). 배치·문구는 가안, AGY 결정 뒤 맞춘다 */
export default function QuotesPage({ searchParams }: PageProps<"/quotes">) {
  return (
    <>
      <AppNav />
      <main className={`${styles.page} ${styles.wide} ${styles.touchPage}`}>
        <h1 className={styles.title}>{QUOTES_COPY.title}</h1>
        <p className={styles.muted}>{QUOTES_COPY.basis}</p>
        <Suspense
          fallback={
            <p className={styles.muted} role="status">
              견적 현황을 불러오는 중…
            </p>
          }
        >
          <QuoteSummaryView searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

async function QuoteSummaryView({ searchParams }: { searchParams: PageProps<"/quotes">["searchParams"] }) {
  const range = parseQuoteRange(await searchParams);
  const filtered = range.ok ? Boolean(range.from || range.to) : true;
  const form = (
    <form className={`${styles.row} ${styles.searchForm}`} role="search" aria-label="기간">
      <label htmlFor="from" className={styles.muted}>
        시작일
      </label>
      <input id="from" name="from" type="date" defaultValue={range.from ?? ""} />
      <label htmlFor="to" className={styles.muted}>
        종료일
      </label>
      <input id="to" name="to" type="date" defaultValue={range.to ?? ""} />
      <button type="submit" className={styles.secondaryButton}>
        보기
      </button>
      {filtered && (
        <Link href="/quotes" className={styles.secondaryButton}>
          기간 지우기
        </Link>
      )}
    </form>
  );

  // 잘못된 기간은 집계를 부르지 않는다(집계 함수는 이 값에 throw 한다)
  if (!range.ok) {
    return (
      <section className={styles.section}>
        {form}
        <p className={styles.error} role="alert">
          {range.message}
        </p>
      </section>
    );
  }

  let summary: Awaited<ReturnType<typeof getQuoteSummary>>;
  try {
    summary = await getQuoteSummary({ from: range.from, to: range.to });
  } catch (e) {
    unstable_rethrow(e); // 로그인·업무실 확인의 이동(redirect)은 그대로 통과시킨다
    console.error("[quotes]", e);
    const message = e instanceof Error && e.message.includes("판을 넘어") ? e.message : "견적 현황을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.";
    return (
      <section className={styles.section}>
        {form}
        <p className={styles.error} role="alert">
          {message}
        </p>
        <p>
          <Link href="/quotes" className={`${styles.secondaryButton} ${styles.touchTarget}`}>
            다시 불러오기
          </Link>
        </p>
      </section>
    );
  }

  if (summary.count === 0) {
    return (
      <section className={styles.section}>
        {form}
        <div className={styles.emptyState}>
          {filtered ? (
            <p className={styles.muted}>이 기간에 확정한 견적이 없습니다.</p>
          ) : (
            <>
              <strong>아직 확정한 견적이 없습니다.</strong>
              <p className={styles.muted}>프로젝트의 작업에서 견적을 만들고 확정하면 여기에 모입니다.</p>
              <p>
                <Link href="/projects" className={styles.button}>
                  프로젝트로 가기
                </Link>
              </p>
            </>
          )}
        </div>
      </section>
    );
  }

  return (
    <>
      <section className={styles.section}>
        {form}
        <dl className={styles.totals} aria-label="합계">
          <dt>확정 견적</dt>
          <dd>{count(summary.count)}</dd>
          <dt>확정 견적 금액</dt>
          <dd>{won(summary.totalWon)}</dd>
        </dl>
      </section>
      <section className={styles.section} aria-labelledby="by-month">
        <h2 id="by-month" className={styles.subtitle}>
          월별
        </h2>
        <table className={`${styles.table} ${q.cardTable}`}>
          <caption className={styles.srOnly}>월별 확정 견적 건수와 금액</caption>
          <thead>
            <tr>
              <th scope="col">월</th>
              <th scope="col" className={styles.num}>건수</th>
              <th scope="col" className={styles.num}>확정 견적 금액</th>
            </tr>
          </thead>
          <tbody>
            {summary.byMonth.map((m) => (
              <tr key={m.month}>
                <td>{monthLabel(m.month)}</td>
                <td className={styles.num} data-label="건수">{count(m.count)}</td>
                <td className={styles.num} data-label="확정 견적 금액">{won(m.totalWon)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className={styles.section} aria-labelledby="by-customer">
        <h2 id="by-customer" className={styles.subtitle}>
          고객별
        </h2>
        <table className={`${styles.table} ${q.cardTable}`}>
          <caption className={styles.srOnly}>고객별 확정 견적 건수와 금액, 금액 큰 순</caption>
          <thead>
            <tr>
              <th scope="col">고객</th>
              <th scope="col" className={styles.num}>건수</th>
              <th scope="col" className={styles.num}>확정 견적 금액</th>
            </tr>
          </thead>
          <tbody>
            {summary.byCustomer.map((c) => {
              const name = c.name === null ? <span className={styles.muted}>{QUOTES_COPY.unnamed}</span> : c.name;
              return (
                <tr key={c.key}>
                  <td>{c.clientId ? <Link href={`/clients/${c.clientId}`}>{name}</Link> : name}</td>
                  <td className={styles.num} data-label="건수">{count(c.count)}</td>
                  <td className={styles.num} data-label="확정 견적 금액">{won(c.totalWon)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </>
  );
}
