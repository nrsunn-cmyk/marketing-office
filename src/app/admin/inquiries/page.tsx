import { notFound } from "next/navigation";
import { Suspense } from "react";
import { countAdminPublicInquiries, listAdminPublicInquiries } from "@/features/admin/server";
import { isPublicInquiryStatus } from "@/features/public-inquiries/contract";
import { AppNav } from "../../_components/app-nav";
import styles from "../../ui.module.css";
import { AdminHeader, adminMetadata, requireAdminOr404 } from "../admin-parts";
import { getInquiryConversion } from "@/features/admin/inquiry-convert";
import { getInquiryFollowup, listDueInquiries } from "@/features/admin/inquiry-notes";
import { hasInquirySearch, searchAdminPublicInquiries } from "@/features/admin/inquiry-search";
import { deleteInquiryAction, setInquiryStatusAction } from "./actions";
import { adminListClientAccounts } from "@/features/client-accounts/server";
import { createClientInviteAction, revokeClientInviteAction, unlinkClientAccountAction } from "./client-invite-actions";
import { ClientInvitePanel } from "./client-invite-panel";
import { convertInquiryAction } from "./convert-actions";
import { addInquiryNoteAction, deleteInquiryNoteAction, setNextContactAction } from "./followup-actions";
import { deleteByPhoneAction, findByPhoneAction } from "../batch1-actions";
import { BulkDeleteByPhone } from "./bulk-delete-by-phone";
import { cursorText, InquiriesView, parseInquiryCursor } from "./inquiries-view";
import { INQ_COPY, isInquiryRefCode } from "./inquiry-copy";

export const generateMetadata = () => adminMetadata(INQ_COPY.title);

const PAGE = 50;

/** 한국 날짜 오늘(YYYY-MM-DD). DB app.kst_today() 와 같은 기준 */
function kstToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** NADAUM-BRAND-CONNECT-01 관리자 ⑥ 공개 상담(나다움 홈페이지 상담 폼 접수). 관리자가 아니면 404 */
export default function AdminInquiriesPage({ searchParams }: PageProps<"/admin/inquiries">) {
  return (
    <>
      <AppNav adminConsole />
      <main className={`${styles.page} ${styles.wide} ${styles.touchPage}`}>
        <Suspense
          fallback={
            <p className={styles.muted} role="status">
              불러오는 중…
            </p>
          }
        >
          <Inquiries searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

async function Inquiries({ searchParams }: { searchParams: PageProps<"/admin/inquiries">["searchParams"] }) {
  await requireAdminOr404();
  const sp = await searchParams;
  const status = isPublicInquiryStatus(sp.status) ? sp.status : null;
  const before = parseInquiryCursor(sp.before);
  const id = typeof sp.id === "string" && /^[0-9a-f-]{36}$/i.test(sp.id) ? sp.id : null;
  // 삭제 직후 안내(NADAUM-INQUIRY-DELETE-FRONT-01): 참조 번호 형식이 맞을 때만 싣는다
  const deleted = isInquiryRefCode(sp.deleted) ? sp.deleted : null;
  // ADM-A1 「오늘 연락할 상담」 보기(due=1): 상태·쪽 대신 연락일이 오늘까지인 건(최대 200)
  const due = sp.due === "1";
  // ADM-A5 찾기 조건(주소 글자 그대로, 길이만 자른다. 검사는 서버 함수가 한다)
  const pick = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  // 검색어는 앞뒤 공백을 떼서 넘긴다: 공백만이면 조건 없음(화면 안내·탭 주소도 같은 값, QA-ADM-A5-SEARCH-01 D1)
  const search = { q: pick(sp.q, 60).trim(), from: pick(sp.from, 10), to: pick(sp.to, 10) };
  const searching = !due && hasInquirySearch(search);
  const pageList = async () => {
    if (searching) return searchAdminPublicInquiries({ ...search, status: status ?? undefined, limit: PAGE, before });
    if (!due) return listAdminPublicInquiries({ status: status ?? undefined, limit: PAGE, before });
    const d = await listDueInquiries(200);
    return d.ok ? ({ ok: true, data: { rows: d.data, next: null } } as const) : d;
  };
  const [list, counts, followup, converted, clients] = await Promise.all([
    pageList(),
    countAdminPublicInquiries(), // 상태 탭 건수(감사 기록 한 줄). 머리글 배지는 기록 없는 신규 건수 함수(ADMIN-INQUIRY-COUNT-LITE-01)
    id ? getInquiryFollowup(id) : null, // 고른 상담의 메모·다음 연락일(ADM-A1)
    id ? getInquiryConversion(id) : null, // 고른 상담을 업무실로 옮긴 결과(ADM-A2)
    id ? adminListClientAccounts(id) : null, // 고른 상담의 고객 계정·초대(FLOW-D D2)
  ]);
  if ((!list.ok && list.code === "NOT_FOUND") || (!counts.ok && counts.code === "NOT_FOUND")) notFound();
  const today = kstToday();

  return (
    <>
      <AdminHeader current="/admin/inquiries" title={INQ_COPY.title} lead={INQ_COPY.lead} notice={INQ_COPY.notice} />
      {deleted && (
        <p className={styles.notice} role="status">
          {INQ_COPY.deleted(deleted)}
        </p>
      )}
      <InquiriesView
        counts={counts.ok ? counts.data : null}
        rows={list.ok ? list.data.rows : null}
        nextCursor={list.ok ? cursorText(list.data.next) : null}
        status={due ? null : status}
        cursor={due ? null : cursorText(before)}
        selectedId={id}
        action={setInquiryStatusAction}
        deleteAction={deleteInquiryAction}
        due={due}
        followup={followup === null ? undefined : followup.ok ? followup.data : null}
        today={today}
        noteAction={addInquiryNoteAction}
        nextAction={setNextContactAction}
        noteDeleteAction={deleteInquiryNoteAction}
        conversion={converted === null ? null : converted.ok ? converted.data : undefined}
        convertAction={convertInquiryAction}
        clientPanel={
          id && clients ? (
            <ClientInvitePanel inquiryId={id} data={clients.ok ? clients.data : null} createAction={createClientInviteAction} revokeAction={revokeClientInviteAction} unlinkAction={unlinkClientAccountAction} />
          ) : null
        }
        search={search}
        listError={!list.ok && list.code === "VALIDATION" ? list.message : null}
      />
      {/* ADMIN-BATCH1-UI-01 삭제 요청 처리(ADM-F1): 목록 아래에 둔다 */}
      <BulkDeleteByPhone find={findByPhoneAction} remove={deleteByPhoneAction} />
    </>
  );
}
