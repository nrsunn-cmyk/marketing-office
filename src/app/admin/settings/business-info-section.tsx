import type { AdminBusinessInfo } from "@/features/business-info/server";
import { ActionForm } from "../../_components/action-form";
import type { FormState } from "../../_components/form-state";
import styles from "../../ui.module.css";
import { kstDateTime } from "../admin-parts";
import ad from "../admin.module.css";

/**
 * BUSINESS-INFO-ADMIN-01 「공개 사업자 정보」(접수 설정 화면). 주인님 6번 지시: 임시 기본값으로 시작해 관리자가 직접 고쳐 저장.
 * 공개를 켠 뒤에만 공개 바닥글(AGY FOOTER-PROVIDER-HANDOFF)에 보인다. 임시 등록번호로는 공개할 수 없다(DB 가 막는다).
 * 폼에 key 를 주지 않는다: 저장 성공 안내가 남도록(알림 설정과 같은 방식). 숨은 판 번호는 value 로 새 값이 들어간다.
 */
export function BusinessInfoSection({ info, action }: { info: AdminBusinessInfo | null; action: (prev: FormState, fd: FormData) => Promise<FormState> }) {
  return (
    <section className={styles.section} aria-labelledby="business-info">
      <h2 id="business-info" className={styles.subtitle}>
        공개 사업자 정보{" "}
        {info && <span className={info.published ? ad.stateOn : ad.stateOff}>{info.published ? "공개 중" : "공개 전"}</span>}
      </h2>
      <p className={styles.muted}>공개 홈·작업물·진행 조회와 처리방침·약관 화면의 바닥글에 보이는 사업자 정보입니다. 공개를 켜야 바닥글에 보입니다.</p>
      {!info ? (
        <p className={styles.error} role="alert">
          사업자 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.
        </p>
      ) : (
        <>
          {info.provisional && (
            <p className={styles.muted} role="status">
              지금은 임시 값입니다. 실제 사업자등록번호를 넣어야 공개를 켤 수 있습니다.
            </p>
          )}
          <p className={styles.muted}>마지막 변경 {kstDateTime(info.updatedAt)}</p>
          <ActionForm action={action} submitLabel="사업자 정보 저장" pendingLabel="저장 중…">
            <input type="hidden" name="revision" value={info.revision} />
            <div className={styles.field}>
              <label htmlFor="biz-company">상호</label>
              <input id="biz-company" name="companyName" required maxLength={100} autoComplete="organization" defaultValue={info.companyName} />
            </div>
            <div className={styles.field}>
              <label htmlFor="biz-ceo">대표자</label>
              <input id="biz-ceo" name="ceoName" required maxLength={50} autoComplete="off" defaultValue={info.ceoName} />
            </div>
            <div className={styles.field}>
              <label htmlFor="biz-number">사업자등록번호(숫자 10자리)</label>
              <input id="biz-number" name="businessNumber" required maxLength={12} inputMode="numeric" autoComplete="off" placeholder="000-00-00000" defaultValue={info.businessNumber} />
            </div>
            <div className={styles.field}>
              <label htmlFor="biz-address">사업장 주소</label>
              <input id="biz-address" name="address" required maxLength={200} autoComplete="street-address" defaultValue={info.address} />
            </div>
            <div className={styles.field}>
              <label htmlFor="biz-phone">문의 전화(선택)</label>
              <input id="biz-phone" name="phone" type="tel" inputMode="tel" maxLength={20} autoComplete="off" defaultValue={info.phone ?? ""} />
            </div>
            <div className={styles.field}>
              <label htmlFor="biz-email">문의 이메일(선택)</label>
              <input id="biz-email" name="email" type="email" inputMode="email" maxLength={254} autoComplete="off" defaultValue={info.email ?? ""} />
            </div>
            <p className={styles.muted}>빈 연락처는 바닥글에서 항목째 빠집니다.</p>
            <fieldset className={ad.choice}>
              <legend>바닥글 공개</legend>
              <label>
                <input type="checkbox" name="published" defaultChecked={info.published} /> 공개 화면 바닥글에 보이기
              </label>
            </fieldset>
          </ActionForm>
        </>
      )}
    </section>
  );
}
