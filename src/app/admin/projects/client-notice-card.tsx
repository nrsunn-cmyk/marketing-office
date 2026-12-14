import { previewClientNotice, type ClientNoticePreview } from "@/features/admin/client-notice";
import { kstDateTime } from "../admin-parts";
import { sendClientNoticeAction } from "./actions";
import { ClientNoticeForm } from "./client-notice-form";
import pr from "./projects.module.css";

const LAST: Record<string, string> = { pending: "대기", sending: "보내는 중", sent: "보냄", failed: "실패" };

/** FLOW-C3 「고객에게 진행 소식 문자 보내기」(AGY 1안). 미리보기를 못 읽으면 카드를 그리지 않는다 */
export async function ClientNoticeCard({ projectId }: { projectId: string }) {
  const r = await previewClientNotice(projectId);
  return r.ok ? <ClientNoticeView projectId={projectId} data={r.data} /> : null;
}

export function ClientNoticeView({ projectId, data }: { projectId: string; data: ClientNoticePreview }) {
  const { phoneMasked, text, blocked, blockCode, activeAccounts, last } = data;
  // NOTICE-WITHDRAWN-FE(AGY flow-c3-withdraw-notice 1안): 연결 계정이 모두 탈퇴(해제 이력 포함)면 차단 배너·비활성. 다른 차단 사유는 기존 그대로
  const withdrawn = blockCode === "WITHDRAWN";
  const badge = withdrawn ? "발송 차단 (이용 종료)" : blocked ? "발송 차단 (조건 미충족)" : activeAccounts > 0 ? "발송 가능 (활성 계정 존재)" : "v3 진행 알림 동의 확인됨";
  return (
    <section className={`${pr.card} ${pr.noticeCard}`} aria-labelledby="pj-notice">
      {withdrawn && (
        <div className={pr.noticeBlocked} role="status">
          <strong>진행 안내 문자 발송이 차단되었습니다</strong>
          <p>이 상담에 연결된 고객 계정이 모두 탈퇴(이용 종료)하여 진행 안내 문자 미리보기와 발송이 자동 차단되었습니다.</p>
        </div>
      )}
      <div className={pr.noticeHead}>
        <h2 id="pj-notice">고객에게 진행 소식 문자 보내기</h2>
        <span className={blocked ? pr.badgeDanger : pr.badgeOk}>{badge}</span>
      </div>
      <p className={pr.meta}>관리자가 미리보기를 확인한 뒤 수동으로 1회 발송합니다. 별도 전화번호 저장 및 자동 재발송은 하지 않습니다.</p>
      <p className={pr.noticeMeta}>
        <span>수신(마스킹): {phoneMasked} (별도 번호 저장 없음)</span>
        {last && (
          <span>
            마지막 발송: {kstDateTime(last.at)} · {LAST[last.status] ?? last.status}
          </span>
        )}
      </p>
      <p className={withdrawn ? `${pr.smsBubble} ${pr.smsBubbleOff}` : pr.smsBubble} aria-disabled={withdrawn || undefined}>
        {text}
      </p>
      <p className={pr.meta}>수동 클릭 1회 발송(문자마다 비용 발생) · 실패 시 자동 재발송 없음</p>
      <ClientNoticeForm projectId={projectId} phoneMasked={phoneMasked} blocked={withdrawn ? null : blocked} disabled={withdrawn} action={sendClientNoticeAction} />
      {withdrawn && (
        <details className={pr.noticeRule}>
          <summary>차단 기준 및 이력 (읽기 전용)</summary>
          <p>· 연결 계정(해제된 탈퇴 이력 포함)이 모두 탈퇴한 상담은 미리보기·발송이 자동 차단됩니다.</p>
          <p>· 기존 동의 기록(v3)과 이전 발송 이력은 감사 기록으로 보존됩니다.</p>
        </details>
      )}
    </section>
  );
}
