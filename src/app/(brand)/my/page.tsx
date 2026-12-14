import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { clientSignOutAction, clientWithdrawAction } from "@/features/client-accounts/auth-actions";
import { ACCEPT_MSG, clientSessionEmail, myClientAccount, myFeedback, myProgress, type AcceptFail } from "@/features/client-accounts/server";
import { ClientShell } from "../../_components/client-shell";
import { MY_COPY, MyNotice, MyPortal } from "../../_components/my-portal";
import { myCancelReviewAction, myCaseGiveAction, myCaseLoadAction, myCaseWithdrawAction, myCommentAction, myDeleteCommentAction, myFileAction, myReviewAction } from "./actions";

/** FLOW-D 화면 ④ 고객 진행 포털. 로그인한 고객의 개인 정보라 검색에 내보내지 않는다 */
export const metadata: Metadata = { title: "내 의뢰 | NADAUM", robots: { index: false, follow: false } };

export default function MyPage({ searchParams }: PageProps<"/my">) {
  return (
    <Suspense
      fallback={
        <ClientShell>
          <p role="status">불러오는 중…</p>
        </ClientShell>
      }
    >
      <My searchParams={searchParams} />
    </Suspense>
  );
}

async function My({ searchParams }: Pick<PageProps<"/my">, "searchParams">) {
  if (!(await clientSessionEmail())) redirect("/my/login");
  const [sp, me] = await Promise.all([searchParams, myClientAccount()]);
  const notice = (kind: "error" | "staff" | "empty") => <MyNotice kind={kind} signOutAction={clientSignOutAction} />;
  // null 은 오류: 고객으로도 업무 계정으로도 보지 않는다
  if (!me) return notice("error");
  // 정지를 먼저 본다(정지면 고객인지 업무 계정인지 알 수 없다)
  if (me.suspended) return notice("empty");
  if (!me.client) return notice("staff");

  const [progress, feedback] = await Promise.all([myProgress(), myFeedback()]);
  if (!progress.ok) return notice(progress.reason === "suspended" ? "empty" : "error");
  const current = progress.inquiries.find((q) => q.inquiryId === sp.i) ?? progress.inquiries[0];
  if (!current) return <MyNotice kind="empty" signOutAction={clientSignOutAction} deleteAccount={clientWithdrawAction} />;
  // 초대 연결만 실패하고 들어온 경우(로그인은 됨). 아는 이유만 문구로 바꾼다
  const reason = typeof sp.invite === "string" && Object.hasOwn(ACCEPT_MSG, sp.invite) ? ACCEPT_MSG[sp.invite as AcceptFail["reason"]] : null;
  return (
    <MyPortal
      displayName={me.displayName}
      inquiries={progress.inquiries}
      current={current}
      feedback={feedback.ok ? (feedback.inquiries.find((q) => q.inquiryId === current.inquiryId)?.projects ?? []) : null}
      alert={reason && `${MY_COPY.inviteFailed} ${reason}`}
      signOutAction={clientSignOutAction}
      deleteAccount={clientWithdrawAction}
      openFile={myFileAction.bind(null, current.inquiryId)}
      actions={{ review: myReviewAction, cancelReview: myCancelReviewAction, comment: myCommentAction, deleteComment: myDeleteCommentAction }}
      consent={{ load: myCaseLoadAction, give: myCaseGiveAction, withdraw: myCaseWithdrawAction }}
    />
  );
}
