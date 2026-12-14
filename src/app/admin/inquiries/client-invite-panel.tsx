import Link from "next/link";
import type { ClientAccountRow, ClientInviteRow } from "@/features/client-accounts/server";
import { ActionForm } from "../../_components/action-form";
import type { FormState } from "../../_components/form-state";
import styles from "../../ui.module.css";
import { kstDate } from "../admin-parts";
import ad from "../admin.module.css";
import type { InviteState } from "./client-invite-actions";
import { ClientInviteForm } from "./client-invite-form";
import c from "./client-invite.module.css";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;
/** DB 상한과 같은 값(accept_client_invite·admin_create_client_invite) */
export const CLIENT_ACCOUNT_MAX = 5;

/** 만료까지 남은 날(올림). 오늘 안이면 D-1 */
export const daysLeft = (iso: string, now = Date.now()) => Math.max(0, Math.ceil((new Date(iso).getTime() - now) / 86_400_000));

/** FLOW-D D2 상담 상세 「고객 초대·계정」(AGY 1안 화면 ①, Design/flow-d-client-invite-20261210/HANDOFF-FRONT.md) */
export function ClientInvitePanel({
  inquiryId,
  data,
  createAction,
  revokeAction,
  unlinkAction,
}: {
  inquiryId: string;
  /** 못 불러오면 null */
  data: { accounts: ClientAccountRow[]; invites: ClientInviteRow[] } | null;
  createAction: (prev: InviteState, fd: FormData) => Promise<InviteState>;
  revokeAction: Action;
  unlinkAction: Action;
}) {
  const linked = (data?.accounts ?? []).filter((a) => !a.unlinkedAt);
  // NOTICE-WITHDRAWN-FE(AGY 1안): 탈퇴 계정은 연결을 끊은 뒤에도 「이용 종료」로 남겨 보인다(동작 없음, 연결 수에는 안 셈)
  const endedUnlinked = (data?.accounts ?? []).filter((a) => a.unlinkedAt && a.withdrawn);
  const open = (data?.invites ?? []).filter((v) => v.status === "open");
  const full = linked.length >= CLIENT_ACCOUNT_MAX;
  return (
    <section className={ad.followupBlock} aria-labelledby="inq-client">
      <h3 id="inq-client" className={ad.followupHeading}>
        고객 초대·계정
      </h3>
      {!data ? (
        <p className={styles.error} role="alert">
          고객 계정 정보를 불러오지 못했습니다. 잠시 후 새로 고침해 주세요.
        </p>
      ) : (
        <div className={c.grid}>
          <div className={c.card}>
            <h4 className={c.heading}>고객 계정 초대 링크 만들기</h4>
            <p className={styles.muted}>초대 링크는 관리자가 복사해 문자·카톡으로 직접 전달합니다. 시스템 자동 발송은 하지 않습니다.</p>
            {/* key: 다른 상담을 고르면 앞 상담의 1회성 링크가 남지 않게 새로 그린다 */}
            <ClientInviteForm key={inquiryId} inquiryId={inquiryId} full={full} action={createAction} />
          </div>
          <div className={c.card}>
            <div className={c.head}>
              <h4 className={c.heading}>연결된 고객 계정</h4>
              <span className={`${c.badge} ${full ? c.red : c.green}`}>{full ? `${linked.length} / ${CLIENT_ACCOUNT_MAX}개 (상한 도달)` : `${linked.length} / ${CLIENT_ACCOUNT_MAX}개 연결됨`}</span>
            </div>
            {linked.length === 0 && endedUnlinked.length === 0 ? (
              <p className={styles.muted}>연결된 고객 계정이 없습니다.</p>
            ) : (
              <ul className={c.list}>
                {linked.map((a) => (
                  <li key={a.userId} className={c.item}>
                    <div className={c.head}>
                      <bdi className={c.name}>{a.displayName || "이름 없음"}</bdi>
                      <span className={`${c.badge} ${a.suspended ? c.red : c.green}`}>{a.withdrawn ? "이용 종료" : a.suspended ? "정지" : "활성"}</span>
                    </div>
                    <p className={styles.muted}>
                      {a.emailMasked} · {kstDate(a.linkedAt)} 연결
                    </p>
                    {/* 탈퇴 계정은 정지 풀기로 되살릴 수 없다(admin_resume_account 가 거절, Backend Q3) */}
                    {!a.withdrawn && (
                      <Link href="/admin#admin-suspend" className={styles.secondaryButton}>
                        {a.suspended ? "계정 정지 풀기" : "계정 정지"}
                      </Link>
                    )}
                    <details className={ad.noteDelete}>
                      <summary>연결 끊기</summary>
                      <p className={styles.muted}>이 계정으로는 이 의뢰를 더 볼 수 없게 됩니다. 정말 끊을까요?</p>
                      <ActionForm action={unlinkAction} submitLabel="연결 끊기 확인" pendingLabel="끊는 중…" variant="secondary">
                        <input type="hidden" name="id" value={inquiryId} />
                        <input type="hidden" name="userId" value={a.userId} />
                      </ActionForm>
                    </details>
                  </li>
                ))}
                {endedUnlinked.map((a) => (
                  <li key={a.userId} className={c.item}>
                    <div className={c.head}>
                      <bdi className={c.name}>{a.displayName || "이름 없음"}</bdi>
                      <span className={`${c.badge} ${c.red}`}>이용 종료</span>
                    </div>
                    <p className={styles.muted}>
                      {a.emailMasked} · {kstDate(a.unlinkedAt)} 연결 해제됨
                    </p>
                  </li>
                ))}
              </ul>
            )}
            <h4 className={c.heading}>대기 중인 초대</h4>
            {open.length === 0 ? (
              <p className={styles.muted}>대기 중인 초대가 없습니다.</p>
            ) : (
              <ul className={c.list}>
                {open.map((v) => (
                  <li key={v.id} className={c.item}>
                    <span className={c.name}>{v.emailMasked}</span>
                    <p className={styles.muted}>D-{daysLeft(v.expiresAt)} · 틀린 이메일 5회 시도 시 자동 취소</p>
                    <ActionForm action={revokeAction} submitLabel="초대 취소" pendingLabel="취소 중…" variant="secondary">
                      <input type="hidden" name="inviteId" value={v.id} />
                    </ActionForm>
                  </li>
                ))}
              </ul>
            )}
            <p className={c.tint}>기존 접수번호 + 전화 4자리 조회 유지 — 계정을 만든 고객도 기존 /progress 경로로 계속 조회할 수 있습니다.</p>
          </div>
        </div>
      )}
    </section>
  );
}
