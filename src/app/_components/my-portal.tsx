import Image from "next/image";
import Link from "next/link";
import type { MyInquiry } from "@/features/client-accounts/server";
import type { ClientFeedbackItem, ClientFeedbackProject, ReviewState } from "@/features/client-progress/feedback";
import type { ProgressProject } from "@/features/client-progress/server";
import { AuthHtmlDark } from "./auth-html-dark";
import { ClientCard, ClientShell } from "./client-shell";
import cs from "./client-shell.module.css";
import type { FormState } from "./form-state";
import { MyDeleteAccount } from "./my-delete";
import { MyForm } from "./my-form";
import m from "./my-portal.module.css";
import { CaseConsentSection, type CaseConsentActions } from "./nadaum-brand/case-consent";
import s from "./nadaum-brand/nadaum.module.css";
import { kstDate } from "./nadaum-brand/progress-model";
import p from "./nadaum-brand/progress.module.css";
import { ProgressResult, type OpenFile } from "./nadaum-brand/progress-view";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;
export type MyActions = { review: Action; cancelReview: Action; comment: Action; deleteComment: Action };
type SignOut = () => Promise<void>;

/** 글자 수 한도(서버 FEEDBACK_TEXT_MAX·DB 와 같다) */
const TEXT_MAX = 1000;
export const MY_COPY = {
  inviteFailed: "로그인했지만 새 초대는 연결하지 못했습니다.",
  approveNote: "「확인했어요」는 자료를 보셨다는 표시이며 계약상 효력은 없습니다.",
} as const;
const STATE_LABELS: Record<ReviewState, string> = { none: "확인 전", approved: "확인했어요", stale: "자료가 바뀜, 다시 확인", revise: "수정 요청함" };

/** 열람할 수 없을 때의 안내 카드(정지·연결 0건 / 업무 계정 / 오류) */
export function MyNotice({ kind, signOutAction, deleteAccount }: { kind: "empty" | "staff" | "error"; signOutAction: SignOut; deleteAccount?: Action }) {
  const c = {
    empty: deleteAccount
      ? { title: "연결된 의뢰가 없습니다", lead: "현재 고객 계정에 연결된 의뢰가 없습니다. 담당자에게 문의하거나 접수번호로 별도 조회해 주세요." }
      : { title: "현재 열람 가능한 의뢰가 없습니다", lead: "계정이 일시 정지되었거나 연결된 의뢰가 해제되었습니다. 담당자에게 문의하시거나 접수번호로 별도 조회해 주세요." },
    staff: { title: "고객 전용 화면입니다", lead: "현재 업무·관리자 계정으로 로그인되어 있습니다. 고객 데이터는 표시되지 않으며, 업무 화면으로 이동해 주세요." },
    error: { title: "의뢰를 불러오지 못했습니다", lead: "잠시 후 다시 시도해 주세요. 계속되면 담당자에게 문의해 주세요." },
  }[kind];
  return (
    <ClientShell>
      <ClientCard title={c.title} lead={c.lead}>
        {kind === "empty" && deleteAccount && <MyDeleteAccount action={deleteAccount} />}
        <div className={cs.buttons}>
          {kind === "staff" ? (
            <>
              <Link href="/workspace" prefetch={false} className={`${cs.btn} ${cs.primary}`}>
                업무실로 이동
              </Link>
              <Link href="/admin" prefetch={false} className={cs.btn}>
                관리자 화면으로 이동
              </Link>
            </>
          ) : (
            <Link href="/progress" prefetch={false} className={`${cs.btn} ${cs.primary}`}>
              접수번호 + 4자리로 조회하기
            </Link>
          )}
          <SignOutForm action={signOutAction} />
        </div>
      </ClientCard>
    </ClientShell>
  );
}

function SignOutForm({ action }: { action: SignOut }) {
  return (
    <form action={action} className={m.signOut}>
      <button type="submit" className={m.ghost}>
        로그아웃
      </button>
    </form>
  );
}

/** FLOW-D 화면 ④ 고객 진행 포털(AGY flow-d-client-invite 1안). 진행 카드·공개 동의 카드는 /progress 것을 그대로 쓴다 */
export function MyPortal({
  displayName,
  inquiries,
  current,
  feedback,
  alert,
  signOutAction,
  openFile,
  actions,
  consent,
  deleteAccount,
}: {
  displayName: string | null;
  /** 1건 이상 */
  inquiries: MyInquiry[];
  current: MyInquiry;
  /** 못 불러오면 null(진행 현황은 그대로 보인다) */
  feedback: ClientFeedbackProject[] | null;
  alert: string | null;
  signOutAction: SignOut;
  openFile: OpenFile;
  actions: MyActions;
  consent: CaseConsentActions;
  /** 고객 직접 탈퇴(808f922 clientDeleteAccountAction). 없으면 구역을 그리지 않는다 */
  deleteAccount?: Action;
}) {
  return (
    <div className={`${s.root} ${p.screen}`}>
      <AuthHtmlDark />
      <a href="#main" className={s.skip}>
        본문으로 건너뛰기
      </a>
      <header className={s.header}>
        <div className={`${s.container} ${s.headerInner}`}>
          <Link href="/" prefetch={false} className={s.brandLogo} aria-label="NADAUM 홈으로">
            <Image src="/brand/nadaum/nadaum-logo.svg" alt="NADAUM" width={127} height={24} unoptimized loading="eager" className={s.logoImg} />
          </Link>
          <SignOutForm action={signOutAction} />
        </div>
      </header>
      <main id="main" className={`${s.container} ${p.main}`}>
        <div className={m.hello}>
          <h1 className={m.title}>{displayName ? `${displayName} 님, 안녕하세요` : "안녕하세요"}</h1>
          <p className={m.sub}>
            <span>연결된 의뢰 {inquiries.length}건</span>
            <span className={m.badge}>활성 고객 계정</span>
          </p>
        </div>
        {alert && (
          <p className={m.warn} role="status">
            {alert}
          </p>
        )}
        {inquiries.length > 1 && (
          <nav className={m.tabs} aria-label="의뢰 고르기">
            {inquiries.map((q) => (
              <Link key={q.inquiryId} href={`/my?i=${q.inquiryId}`} prefetch={false} className={m.tab} aria-current={q.inquiryId === current.inquiryId ? "page" : undefined}>
                {q.companyName} <small>{q.refCode}</small>
              </Link>
            ))}
          </nav>
        )}
        <ProgressResult key={current.inquiryId} result={{ ok: true, ...current }} openFile={openFile} />
        <div className={m.two}>
          <section className={m.panel} aria-labelledby="my-feedback">
            <h2 id="my-feedback" className={m.head}>
              의견 남기기
            </h2>
            {feedback === null ? (
              <p className={m.err} role="alert">
                의견을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.
              </p>
            ) : current.projects.length === 0 ? (
              <p className={m.muted}>작업이 시작되면 이곳에서 자료를 확인하고 의견을 남길 수 있습니다.</p>
            ) : (
              <>
                <p className={m.muted}>{MY_COPY.approveNote}</p>
                {current.projects.map((pr) => (
                  <ProjectFeedback key={pr.id} inquiryId={current.inquiryId} project={pr} feedback={feedback.find((f) => f.id === pr.id)} actions={actions} />
                ))}
              </>
            )}
          </section>
          <div className={m.consent}>
            <CaseConsentSection key={current.inquiryId} refCode={current.inquiryId} last4="" actions={consent} />
          </div>
        </div>
        {deleteAccount && <MyDeleteAccount action={deleteAccount} />}
      </main>
    </div>
  );
}

function ProjectFeedback({ inquiryId, project, feedback, actions }: { inquiryId: string; project: ProgressProject; feedback: ClientFeedbackProject | undefined; actions: MyActions }) {
  const titles = new Map(project.items.map((i) => [i.id, i.title]));
  const items = (feedback?.items ?? []).filter((i) => titles.has(i.id) && (i.reviewable || i.reviews.length > 0));
  const comments = feedback?.comments ?? [];
  const stopped = project.stage === "stopped"; // DB 도 멈춘 의뢰의 의견을 거절한다
  const bodyId = `my-c-${project.id}`;
  return (
    <div className={m.project}>
      <h3 className={m.projectTitle}>{project.title}</h3>
      {items.length > 0 && (
        <ul className={m.list}>
          {items.map((i) => (
            <ItemReview key={i.id} inquiryId={inquiryId} item={i} title={titles.get(i.id)!} open={!stopped} actions={actions} />
          ))}
        </ul>
      )}
      {comments.length > 0 && (
        <ul className={m.list} aria-label={`${project.title} 의견`}>
          {comments.map((k) => (
            <li key={k.id} className={m.row}>
              <p className={m.meta}>
                <b>{k.author === "admin" ? "나다움" : "나"}</b> {kstDate(k.createdAt)}
                {k.itemId && titles.has(k.itemId) ? ` · ${titles.get(k.itemId)}` : ""}
              </p>
              <p className={m.body}>{k.deleted || k.body === null ? "지운 의견입니다." : k.body}</p>
              {k.canDelete && <MyForm action={actions.deleteComment} label="지우기" tone="ghost" hidden={{ inquiryId, commentId: k.id }} />}
            </li>
          ))}
        </ul>
      )}
      {stopped ? (
        <p className={m.muted}>진행이 멈춘 의뢰라 의견을 받을 수 없습니다.</p>
      ) : (
        <MyForm action={actions.comment} label="의견 보내기" ariaLabel={`${project.title} 의견 보내기`} tone="ghost" hidden={{ inquiryId, projectId: project.id }}>
          <label htmlFor={bodyId} className={m.label}>
            나다움에 남길 의견
          </label>
          <textarea id={bodyId} name="body" rows={3} maxLength={TEXT_MAX} required className={m.textarea} />
        </MyForm>
      )}
    </div>
  );
}

function ItemReview({ inquiryId, item, title, open, actions }: { inquiryId: string; item: ClientFeedbackItem; title: string; open: boolean; actions: MyActions }) {
  const state = item.state ?? "none";
  const hidden = { inquiryId, itemId: item.id, revision: item.revision };
  const noteId = `my-n-${item.id}`;
  return (
    <li className={m.row}>
      <p className={m.rowHead}>
        <b>{title}</b>
        {item.reviewable && (
          <span className={m.state} data-state={state}>
            {STATE_LABELS[state]}
          </span>
        )}
      </p>
      {item.reviews.map((r) => (
        <div key={r.id} className={m.review}>
          <p className={m.meta}>
            {kstDate(r.createdAt)} {r.action === "revise" ? "수정 요청" : "확인"}
            {r.cancelled ? " (취소함)" : r.acked ? " · 나다움이 확인함" : ""}
          </p>
          {r.note && !r.cancelled && <p className={m.body}>{r.note}</p>}
          {open && r.canCancel && <MyForm action={actions.cancelReview} label="취소" ariaLabel={`${title} ${r.action === "revise" ? "수정 요청" : "확인"} 취소`} tone="ghost" hidden={{ inquiryId, reviewId: r.id }} />}
        </div>
      ))}
      {open && item.reviewable && (
        <>
          {state !== "approved" && <MyForm action={actions.review} label="확인했어요" ariaLabel={`${title} 확인했어요`} hidden={{ ...hidden, intent: "approve" }} />}
          <details className={m.more}>
            <summary>수정 요청하기</summary>
            <MyForm action={actions.review} label="수정 요청 보내기" ariaLabel={`${title} 수정 요청 보내기`} tone="ghost" hidden={{ ...hidden, intent: "revise" }}>
              <label htmlFor={noteId} className={m.label}>
                고칠 내용
              </label>
              <textarea id={noteId} name="note" rows={3} maxLength={TEXT_MAX} required className={m.textarea} />
            </MyForm>
          </details>
        </>
      )}
    </li>
  );
}
