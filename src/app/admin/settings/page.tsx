import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getAdminInquiryIntake, INTAKE_PAUSED_MESSAGE_MAX } from "@/features/admin/batch1";
import { ActionForm } from "../../_components/action-form";
import { AppNav } from "../../_components/app-nav";
import styles from "../../ui.module.css";
import { AdminHeader, adminMetadata, kstDateTime, requireAdminOr404 } from "../admin-parts";
import ad from "../admin.module.css";
import { setIntakeAction } from "../batch1-actions";
import { getNotifySettings, listNotifyOutbox } from "@/features/admin/notify";
import { saveNotifySettingsAction } from "../notify-actions";
import { NotifySettingsSection } from "./notify-settings";
import { getAdminBusinessInfo } from "@/features/business-info/server";
import { saveBusinessInfoAction } from "../business-info-actions";
import { BusinessInfoSection } from "./business-info-section";

export const generateMetadata = () => adminMetadata("접수 설정");

const NOTICE = "홈페이지 상담 접수를 잠시 끄거나 다시 켭니다. 끄는 동안 새 상담은 저장되지 않고, 홈페이지에 안내 문구와 대체 연락처가 보입니다. 바꾼 기록은 활동 기록에 남습니다.";

/** ADMIN-BATCH1-UI-01 관리자 ⑦ 상담 접수 켜기·끄기 + 대체 연락처(ADM-A4). 관리자가 아니면 404 */
export default function AdminSettingsPage() {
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
          <Settings />
        </Suspense>
      </main>
    </>
  );
}

async function Settings() {
  await requireAdminOr404();
  const [r, notify, recent, biz] = await Promise.all([getAdminInquiryIntake(), getNotifySettings(), listNotifyOutbox(5), getAdminBusinessInfo()]);
  if ((!r.ok && r.code === "NOT_FOUND") || (!notify.ok && notify.code === "NOT_FOUND")) notFound();

  return (
    <>
      <AdminHeader current="/admin/settings" title="접수 설정" lead="홈페이지 상담 폼의 접수 여부와, 접수를 쉴 때 보여 줄 대체 연락처를 정합니다." notice={NOTICE} />
      {!r.ok ? (
        <p className={styles.error} role="alert">
          {r.message}
        </p>
      ) : (
        <section className={styles.section} aria-labelledby="intake-now">
          <h2 id="intake-now" className={styles.subtitle}>
            지금 상태:{" "}
            <span className={r.data.enabled ? ad.stateOn : ad.stateOff}>{r.data.enabled ? "접수 중" : "접수 쉬는 중"}</span>
          </h2>
          <p className={styles.muted}>마지막 변경 {kstDateTime(r.data.updatedAt)}</p>
          {/* key: 저장 뒤 새 판(revision)으로 폼을 다시 그려 숨은 판 번호와 기본값을 맞춘다 */}
          <ActionForm key={r.data.revision} action={setIntakeAction} submitLabel="설정 저장" pendingLabel="저장 중…">
            <input type="hidden" name="revision" value={r.data.revision} />
            <fieldset className={ad.choice}>
              <legend>상담 접수</legend>
              <label>
                <input type="radio" name="enabled" value="on" defaultChecked={r.data.enabled} /> 켜기(홈페이지에서 상담을 받습니다)
              </label>
              <label>
                <input type="radio" name="enabled" value="off" defaultChecked={!r.data.enabled} /> 끄기(새 상담을 받지 않습니다)
              </label>
            </fieldset>
            <div className={styles.field}>
              <label htmlFor="intake-phone">대표 전화번호</label>
              <input id="intake-phone" name="fallbackPhone" type="tel" inputMode="tel" autoComplete="off" maxLength={40} defaultValue={r.data.fallbackPhone ?? ""} />
            </div>
            <div className={styles.field}>
              <label htmlFor="intake-email">대표 이메일</label>
              <input id="intake-email" name="fallbackEmail" type="email" inputMode="email" autoComplete="off" maxLength={254} defaultValue={r.data.fallbackEmail ?? ""} />
            </div>
            <p className={styles.muted}>접수를 끌 때는 대표 전화번호나 이메일을 하나 이상 넣어야 합니다.</p>
            <div className={styles.field}>
              <label htmlFor="intake-message">안내 문구(선택, {INTAKE_PAUSED_MESSAGE_MAX}자 이하)</label>
              <textarea id="intake-message" name="pausedMessage" maxLength={INTAKE_PAUSED_MESSAGE_MAX} defaultValue={r.data.pausedMessage ?? ""} placeholder="예: 12월 1일까지 상담 접수를 쉽니다. 급한 문의는 아래 연락처로 주세요." />
            </div>
          </ActionForm>
        </section>
      )}
      {/* ADM-A3 새 상담 알림(주인님 결정: 메일 Resend, 카카오톡·문자 솔라피) */}
      <NotifySettingsSection settings={notify.ok ? notify.data : null} recent={recent.ok ? recent.data : null} action={saveNotifySettingsAction} />
      {/* BUSINESS-INFO-ADMIN-01 공개 바닥글 사업자 정보(주인님 6번 지시) */}
      <BusinessInfoSection info={biz.ok ? biz.data : null} action={saveBusinessInfoAction} />
    </>
  );
}
