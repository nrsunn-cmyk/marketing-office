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
  const { phoneMasked, text, blocked, last } = data;
  return (
    <section className={`${pr.card} ${pr.noticeCard}`} aria-labelledby="pj-notice">
      <div className={pr.noticeHead}>
        <h2 id="pj-notice">고객에게 진행 소식 문자 보내기</h2>
        <span className={blocked ? pr.badgeDanger : pr.badgeOk}>{blocked ? "발송 차단 (조건 미충족)" : "v3 진행 알림 동의 확인됨"}</span>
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
      <p className={pr.smsBubble}>{text}</p>
      <p className={pr.meta}>수동 클릭 1회 발송(문자마다 비용 발생) · 실패 시 자동 재발송 없음</p>
      <ClientNoticeForm projectId={projectId} phoneMasked={phoneMasked} blocked={blocked} action={sendClientNoticeAction} />
    </section>
  );
}
