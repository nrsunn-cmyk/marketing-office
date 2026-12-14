import Link from "next/link";
import type { ReactNode } from "react";
import type { InquiryConversion } from "@/features/admin/inquiry-convert";
import type { DueInquiry, InquiryFollowup } from "@/features/admin/inquiry-notes";
import type { AdminPublicInquiry, PublicInquiryStatus } from "@/features/public-inquiries/contract";
import { ActionForm } from "../../_components/action-form";
import type { FormState } from "../../_components/form-state";
import styles from "../../ui.module.css";
import { kstDateTime, TableWrap } from "../admin-parts";
import ad from "../admin.module.css";
import { DeleteInquiry } from "./delete-inquiry";
import { inquiriesHref } from "./inquiries-href";
import { InquiryConvertPanel } from "./inquiry-convert";
import { InquiryFollowupPanel } from "./inquiry-followup";
import { INQ_COPY as C, INQ_STATUS_LABEL, INQ_STATUS_ORDER } from "./inquiry-copy";

/**
 * NADAUM-BRAND-CONNECT-01 /admin/inquiries 본문(3안 좌우 분할: 목록 1.4fr · 상세 0.6fr, 1100px 이하 세로 쌓기).
 * 데이터를 받아 그리기만 한다(조회는 page.tsx). 사용자가 적은 글자는 모두 <bdi>(unicode-bidi: isolate)로 격리하고,
 * 참고 URL 은 링크로 만들지 않고 글자로만 보인다(피싱 방지, Backend 계약 3-2).
 */
export interface InquiriesViewProps {
  counts: Record<PublicInquiryStatus, number> | null;
  rows: AdminPublicInquiry[] | null;
  /** 다음 쪽 커서 글자(없으면 마지막 쪽) */
  nextCursor: string | null;
  status: PublicInquiryStatus | null;
  /** 지금 쪽 커서 글자(다음 쪽에 있을 때) */
  cursor: string | null;
  selectedId: string | null;
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  /** 건별 영구 삭제 서버 동작(NADAUM-INQUIRY-DELETE-FRONT-01) */
  deleteAction: (prev: FormState, fd: FormData) => Promise<FormState>;
  /** ADM-A1: 「오늘 연락할 상담」 보기인지(이때 rows 는 연락일 이른 순, 쪽 넘김 없음) */
  due?: boolean;
  /** ADM-A1: 고른 상담의 메모·다음 연락일(못 불러오면 null, 고른 상담이 없으면 undefined) */
  followup?: InquiryFollowup | null;
  /** ADM-A1: 한국 날짜 오늘(YYYY-MM-DD) */
  today?: string;
  noteAction?: (prev: FormState, fd: FormData) => Promise<FormState>;
  nextAction?: (prev: FormState, fd: FormData) => Promise<FormState>;
  noteDeleteAction?: (prev: FormState, fd: FormData) => Promise<FormState>;
  /** ADM-A5: 찾기 조건(없으면 평소 목록). 탭·쪽·고르기 주소에 함께 싣는다 */
  search?: { q: string; from: string; to: string };
  /** ADM-A5: 찾기 조건이 틀렸을 때 안내(목록 대신 보인다) */
  listError?: string | null;
  /** ADM-A2: 고른 상담을 옮긴 결과(아직이면 null, 못 불러오면 undefined)와 옮기기 동작 */
  conversion?: InquiryConversion | null;
  convertAction?: (prev: FormState, fd: FormData) => Promise<FormState>;
  /** FLOW-D D2: 고른 상담의 「고객 초대·계정」 칸 */
  clientPanel?: ReactNode;
}

// 주소 도우미는 inquiries-href.ts 로 옮겼다(기존 가져오기 유지용 다시 내보내기)
export { cursorText, inquiriesHref, parseInquiryCursor } from "./inquiries-href";

/** 사용자가 적은 글자(방향 제어 문자가 있어도 주변 화면을 뒤집지 않게 격리) */
function UserText({ children, block = false }: { children: string; block?: boolean }) {
  return <bdi className={block ? `${ad.userText} ${ad.userBlock}` : ad.userText}>{children}</bdi>;
}

const dueOf = (r: AdminPublicInquiry) => ("nextContactOn" in r ? (r as DueInquiry) : null);

export function InquiriesView({
  counts,
  rows,
  nextCursor,
  status,
  cursor,
  selectedId,
  action,
  deleteAction,
  due = false,
  followup,
  today,
  noteAction,
  nextAction,
  noteDeleteAction,
  search,
  listError,
  conversion,
  convertAction,
  clientPanel,
}: InquiriesViewProps) {
  const sq = search && !due ? { q: search.q.trim() || null, from: search.from || null, to: search.to || null } : {};
  const searching = Boolean(sq.q || sq.from || sq.to);
  const total = counts ? INQ_STATUS_ORDER.reduce((n, s) => n + counts[s], 0) : null;
  const selected = selectedId && rows ? (rows.find((r) => r.id === selectedId) ?? null) : null;
  const tabs: { key: PublicInquiryStatus | null; label: string; n: number | null }[] = [
    { key: null, label: C.all, n: total },
    ...INQ_STATUS_ORDER.map((s) => ({ key: s, label: INQ_STATUS_LABEL[s], n: counts ? counts[s] : null })),
  ];

  return (
    <>
      {!due && <SearchForm status={status} search={search} />}
      {!due && <ExportForm status={status} search={search} />}
      {searching && (
        <p className={styles.muted} role="status">
          {C.searchOn}
        </p>
      )}
      <nav aria-label="처리 상태로 거르기">
        <ul className={ad.tabs}>
          {tabs.map((t) => {
            const on = !due && t.key === status;
            return (
              <li key={t.label}>
                <Link href={inquiriesHref({ status: t.key, ...sq })} className={`${ad.tab} ${on ? ad.tabActive : ""}`} aria-current={on ? "page" : undefined}>
                  {t.label}
                  {t.n !== null ? ` ${t.n.toLocaleString("ko-KR")}건` : ""}
                </Link>
              </li>
            );
          })}
          <li>
            <Link href={inquiriesHref({ due: true })} className={`${ad.tab} ${due ? ad.tabActive : ""}`} aria-current={due ? "page" : undefined}>
              {C.dueTab}
              {due && rows ? ` ${rows.length.toLocaleString("ko-KR")}건` : ""}
            </Link>
          </li>
        </ul>
      </nav>

      <div className={ad.inqSplit}>
        <section className={styles.section} aria-labelledby="inq-list">
          <h2 id="inq-list" className={styles.subtitle}>
            {C.listHeading}
          </h2>
          {rows === null ? (
            <p className={styles.error} role="alert">
              {listError ?? C.loadError}
            </p>
          ) : rows.length === 0 ? (
            <p className={styles.muted}>{due ? C.dueEmpty : searching ? C.searchEmpty : status ? C.emptyFiltered : C.empty}</p>
          ) : (
            <TableWrap label={C.listHeading}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">접수 번호 · 시각</th>
                    <th scope="col">업체명 · 담당자</th>
                    <th scope="col">서비스</th>
                    <th scope="col">상태</th>
                    <th scope="col">
                      <span className={ad.srOnly}>자세히</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const on = r.id === selectedId;
                    const d = dueOf(r);
                    return (
                      <tr key={r.id} className={on ? ad.rowSelected : undefined} aria-current={on ? "true" : undefined}>
                        {/* 좌우 분할의 왼쪽 칸에 맞게 두 값씩 한 칸에(열 5개) */}
                        <td data-label="접수 번호 · 시각">
                          {r.refCode}
                          <span className={ad.subLine}>{kstDateTime(r.createdAt)}</span>
                        </td>
                        <td data-label="업체명 · 담당자" className={ad.wrapCell}>
                          <UserText>{r.companyName}</UserText>
                          <span className={ad.subLine}>
                            <UserText>{r.contactName}</UserText>
                          </span>
                        </td>
                        <td data-label="서비스" className={ad.wrapCell}>
                          {r.serviceLabels.join(", ")}
                        </td>
                        <td data-label="상태">
                          <span className={ad.statusPill} data-status={r.status}>
                            {INQ_STATUS_LABEL[r.status]}
                          </span>
                          {d && <span className={ad.subLine}>{C.dueLine(d.nextContactOn, d.noteCount)}</span>}
                        </td>
                        <td data-label="자세히">
                          <Link href={inquiriesHref({ status, before: cursor, id: r.id, due, ...sq })} className={styles.secondaryButton} aria-label={`${r.refCode} 상담 보기`}>
                            {C.view}
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableWrap>
          )}
          {(cursor || nextCursor) && (
            <p className={ad.pager}>
              {cursor && (
                <Link href={inquiriesHref({ status, ...sq })} className={styles.secondaryButton}>
                  {C.first}
                </Link>
              )}
              {nextCursor && (
                <Link href={inquiriesHref({ status, before: nextCursor, ...sq })} className={styles.secondaryButton}>
                  {C.next}
                </Link>
              )}
            </p>
          )}
        </section>

        <section className={`${styles.section} ${ad.inqDetail}`} aria-labelledby="inq-detail">
          <h2 id="inq-detail" className={styles.subtitle}>
            {C.detailHeading}
          </h2>
          {!selectedId ? (
            <p className={styles.muted}>{C.pickOne}</p>
          ) : !selected ? (
            <p className={styles.muted}>{C.notInPage}</p>
          ) : (
            <Detail
              r={selected}
              action={action}
              deleteAction={deleteAction}
              status={status}
              cursor={cursor}
              followup={followup}
              today={today}
              noteAction={noteAction}
              nextAction={nextAction}
              noteDeleteAction={noteDeleteAction}
              conversion={conversion}
              convertAction={convertAction}
              clientPanel={clientPanel}
              search={sq.q || sq.from || sq.to ? { q: sq.q ?? null, from: sq.from ?? null, to: sq.to ?? null } : undefined}
            />
          )}
        </section>
      </div>
    </>
  );
}

/** ADM-A5 찾기(GET). 자바스크립트 없이도 주소로 동작하고, 지금 상태 탭을 유지한다 */
function SearchForm({ status, search }: { status: PublicInquiryStatus | null; search?: { q: string; from: string; to: string } }) {
  const on = Boolean(search && (search.q.trim() || search.from || search.to));
  return (
    <form className={ad.filters} action="/admin/inquiries" role="search" aria-label={C.searchHeading}>
      {status && <input type="hidden" name="status" value={status} />}
      <div className={styles.field}>
        <label htmlFor="inq-q">{C.searchQ}</label>
        <input id="inq-q" name="q" type="search" maxLength={50} defaultValue={search?.q ?? ""} aria-describedby="inq-search-hint" />
      </div>
      <div className={styles.field}>
        <label htmlFor="inq-from">{C.searchFrom}</label>
        <input id="inq-from" name="from" type="date" defaultValue={search?.from ?? ""} />
      </div>
      <div className={styles.field}>
        <label htmlFor="inq-to">{C.searchTo}</label>
        <input id="inq-to" name="to" type="date" defaultValue={search?.to ?? ""} />
      </div>
      <button type="submit" className={styles.secondaryButton}>
        {C.searchSubmit}
      </button>
      {on && (
        <Link href={inquiriesHref({ status })} className={styles.secondaryButton}>
          {C.searchClear}
        </Link>
      )}
      <p id="inq-search-hint" className={styles.muted}>
        {C.searchHint}
      </p>
    </form>
  );
}

/**
 * ADM-A5 CSV 내려받기(주인님 결정 2026-11-30). 기간이 정해진 찾기 결과만 내려받는다.
 * 내려받기는 기록이 남는 동작이라 링크(미리 가져오기 위험)가 아니라 단추를 눌러야 보내는 GET 폼으로 둔다.
 */
function ExportForm({ status, search }: { status: PublicInquiryStatus | null; search?: { q: string; from: string; to: string } }) {
  const ready = Boolean(search?.from && search?.to);
  return (
    <section className={ad.exportBox} aria-labelledby="inq-export">
      <h2 id="inq-export" className={ad.followupHeading}>
        {C.exportHeading}
      </h2>
      {ready ? (
        <form action="/admin/inquiries/export" method="get">
          {status && <input type="hidden" name="status" value={status} />}
          {search!.q.trim() && <input type="hidden" name="q" value={search!.q.trim()} />}
          <input type="hidden" name="from" value={search!.from} />
          <input type="hidden" name="to" value={search!.to} />
          <p className={styles.warnNotice} id="inq-export-warn">
            {C.exportWarn}
          </p>
          <button type="submit" className={styles.secondaryButton} aria-describedby="inq-export-warn">
            {C.exportSubmit}
          </button>
        </form>
      ) : (
        <p className={styles.muted}>{C.exportNeedPeriod}</p>
      )}
    </section>
  );
}

function Detail({
  r,
  action,
  deleteAction,
  status,
  cursor,
  followup,
  today,
  noteAction,
  nextAction,
  noteDeleteAction,
  conversion,
  convertAction,
  clientPanel,
  search,
}: Pick<
  InquiriesViewProps,
  "action" | "deleteAction" | "status" | "cursor" | "followup" | "today" | "noteAction" | "nextAction" | "noteDeleteAction" | "conversion" | "convertAction" | "clientPanel"
> & {
  r: AdminPublicInquiry;
  /** 찾기 조건(삭제 뒤 같은 찾기 결과로 돌아가게, QA-ADM-A5-SEARCH-01 O1) */
  search?: { q: string | null; from: string | null; to: string | null };
}) {
  const rows: [string, ReactNode][] = [
    ["접수 번호", r.refCode],
    ["접수 시각", kstDateTime(r.createdAt)],
    ["업체명", <UserText key="c">{r.companyName}</UserText>],
    ["담당자", <UserText key="n">{r.contactName}</UserText>],
    ["연락처", <UserText key="p">{r.phone}</UserText>],
    ["서비스", r.serviceLabels.join(", ")],
  ];
  if (r.otherService) rows.push(["기타 서비스", <UserText key="o">{r.otherService}</UserText>]);
  rows.push(["요청 내용", <UserText key="m" block>{r.message}</UserText>]);
  if (r.desiredTimeline) rows.push(["희망 일정", <UserText key="t">{r.desiredTimeline}</UserText>]);
  if (r.budgetRange) rows.push(["예산", <UserText key="b">{r.budgetRange}</UserText>]);
  if (r.referenceUrl)
    rows.push([
      "참고 URL",
      <span key="u">
        <UserText>{r.referenceUrl}</UserText>
        <span className={`${styles.muted} ${ad.urlNote}`}>{C.urlNote}</span>
      </span>,
    ]);
  // ADM-D3: 판 이름을 눌러 그 판의 동의 원문을 본다
  rows.push([
    "개인정보 동의",
    <span key="cv">
      {kstDateTime(r.privacyConsentAt)} (<Link href={`/admin/inquiries/consent#${encodeURIComponent(r.consentVersion)}`}>{r.consentVersion}</Link>)
    </span>,
  ]);
  if (r.statusChangedAt) rows.push(["상태 바꾼 시각", kstDateTime(r.statusChangedAt)]);

  return (
    <div className={ad.detailBox}>
      <dl className={ad.detailList}>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {/* 상태가 바뀌면 새 폼으로(화면이 보던 상태 expectedStatus 가 새 값이 되게) */}
      <ActionForm key={`${r.id}-${r.status}`} action={action} submitLabel={C.statusSubmit} pendingLabel={C.statusPending}>
        <input type="hidden" name="id" value={r.id} />
        <input type="hidden" name="expectedStatus" value={r.status} />
        <div className={styles.field}>
          <label htmlFor="inq-status">{C.statusLabel}</label>
          <select id="inq-status" name="status" defaultValue={r.status}>
            {INQ_STATUS_ORDER.map((s) => (
              <option key={s} value={s}>
                {INQ_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </div>
      </ActionForm>
      {/* ADM-A1 다음 연락일·상담 메모(상태 바꾸기 아래, 삭제 위) */}
      {followup !== undefined && today && noteAction && nextAction && (
        <InquiryFollowupPanel
          inquiryId={r.id}
          followup={followup}
          today={today}
          noteAction={noteAction}
          nextAction={nextAction}
          noteDeleteAction={noteDeleteAction}
        />
      )}
      {/* CLIENT-PROGRESS-01 이 신청의 결과물별 프로젝트(단계·자료함 관리)로 가기 */}
      <section className={ad.followupBlock} aria-labelledby="inq-projects">
        <h3 id="inq-projects" className={ad.followupHeading}>
          의뢰 진행
        </h3>
        <p className={styles.muted}>고른 서비스마다 의뢰 진행 건이 만들어져 있습니다. 단계·필요 문서·작업 결과물은 의뢰 진행에서 관리합니다.</p>
        <p>
          <Link href={`/admin/projects?inquiry=${r.id}`} className={styles.secondaryButton}>
            의뢰 진행 보기
          </Link>
        </p>
      </section>
      {clientPanel}
      {/* ADM-A2 업무실로 옮기기(메모 아래, 삭제 위) */}
      {convertAction && (
        <InquiryConvertPanel
          inquiryId={r.id}
          companyName={r.companyName}
          defaultTitle={`${r.companyName} · ${r.serviceLabels.join(", ")}`.slice(0, 200)}
          conversion={conversion === null ? null : (conversion ?? undefined)}
          action={convertAction}
        />
      )}
      {/* 상세 칸 맨 아래 위험 동작(2단계 확인). 고른 상담이 바뀌면 확인 영역을 닫은 새 상태로 */}
      <DeleteInquiry key={r.id} id={r.id} refCode={r.refCode} status={status} cursor={cursor} search={search} action={deleteAction} />
    </div>
  );
}
