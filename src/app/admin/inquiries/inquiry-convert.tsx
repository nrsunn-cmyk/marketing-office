import Link from "next/link";
import type { InquiryConversion } from "@/features/admin/inquiry-convert";
import { ActionForm } from "../../_components/action-form";
import type { FormState } from "../../_components/form-state";
import styles from "../../ui.module.css";
import { kstDateTime } from "../admin-parts";
import ad from "../admin.module.css";
import { INQ_COPY as C } from "./inquiry-copy";

/**
 * ADM-A2 상담 상세 칸 「업무실로 옮기기」. 옮긴 뒤에는 만든 고객·프로젝트 링크만 보인다.
 * 폼에 key 를 주지 않는다(성공 안내 유지). 옮기면 폼이 사라지므로 안내는 공용 안내 영역으로 넘어간다(ActionForm flash).
 */
export function InquiryConvertPanel({
  inquiryId,
  companyName,
  defaultTitle,
  conversion,
  action,
}: {
  inquiryId: string;
  companyName: string;
  defaultTitle: string;
  /** 옮긴 결과(아직이면 null, 못 불러오면 undefined) */
  conversion: InquiryConversion | null | undefined;
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
}) {
  return (
    <section className={ad.followupBlock} aria-labelledby="inq-convert">
      <h3 id="inq-convert" className={ad.followupHeading}>
        {C.convertHeading}
      </h3>
      {/* QA-ADMIN-PURPOSE-01 P1: 의뢰 진행(고객이 보는 것)과 업무실 제작 프로젝트가 다르다는 것을 늘 보인다 */}
      <p className={styles.muted}>{C.convertScope}</p>
      {conversion === undefined ? (
        <p className={styles.error} role="alert">
          {C.convertLoadError}
        </p>
      ) : conversion ? (
        <>
          <p>{C.convertedAt(kstDateTime(conversion.convertedAt), conversion.convertedBy)}</p>
          <p className={ad.pager}>
            <Link href={`/clients/${conversion.clientId}`} className={styles.secondaryButton}>
              {C.convertClientLink}
            </Link>
            <Link href={`/projects/${conversion.projectId}`} className={styles.secondaryButton}>
              {C.convertProjectLink}
            </Link>
          </p>
        </>
      ) : (
        <ActionForm action={action} submitLabel={C.convertSubmit} pendingLabel={C.convertPending} variant="secondary">
          <input type="hidden" name="id" value={inquiryId} />
          <p className={styles.muted}>{C.convertHint}</p>
          <div className={styles.field}>
            <label htmlFor="inq-cv-client">{C.convertClientName}</label>
            <input id="inq-cv-client" name="clientName" maxLength={200} defaultValue={companyName} />
          </div>
          <div className={styles.field}>
            <label htmlFor="inq-cv-title">{C.convertProjectTitle}</label>
            <input id="inq-cv-title" name="projectTitle" maxLength={200} defaultValue={defaultTitle} />
          </div>
        </ActionForm>
      )}
    </section>
  );
}
