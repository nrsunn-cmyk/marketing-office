import type { NotifySettings } from "@/features/admin/notify";
import { ActionForm } from "../../_components/action-form";
import type { FormState } from "../../_components/form-state";
import styles from "../../ui.module.css";
import { kstDateTime } from "../admin-parts";
import ad from "../admin.module.css";

/**
 * ADM-A3 「새 상담 알림」 설정(접수 설정 화면 아래). 주인님 결정: 메일 Resend, 카카오톡·문자 솔라피.
 * 키는 화면에서 넣지 않는다(Vercel 환경 변수). 여기서는 채널 켜기·받는 사람만 정하고, 키가 있는지 「준비됨/키 없음」만 보여 준다.
 * 폼에 key 를 주지 않는다: 판 번호로 폼을 다시 만들면 저장 성공 안내가 사라진다(QA-ADM-A3-NOTIFY-01 D2).
 *   숨은 판 번호는 value 로 새 값이 들어가고, 저장에 성공하면 ActionForm 이 입력을 새 기본값으로 맞춘다.
 */
export function NotifySettingsSection({ settings, action }: { settings: NotifySettings | null; action: (prev: FormState, fd: FormData) => Promise<FormState> }) {
  return (
    <section className={styles.section} aria-labelledby="notify-settings">
      <h2 id="notify-settings" className={styles.subtitle}>
        새 상담 알림
      </h2>
      <p className={styles.muted}>
        홈페이지로 새 상담이 들어오면 메일·카카오 알림톡·문자로 알려 줍니다. 알림에는 접수 번호·서비스·접수 시각만 담고 이름·연락처·요청 내용은 담지 않습니다.
      </p>
      {!settings ? (
        <p className={styles.error} role="alert">
          알림 설정을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.
        </p>
      ) : (
        <ActionForm action={action} submitLabel="알림 설정 저장" pendingLabel="저장 중…">
          <input type="hidden" name="revision" value={settings.revision} />
          <fieldset className={ad.choice}>
            <legend>보낼 채널</legend>
            <Channel name="emailEnabled" label="메일(Resend)" on={settings.emailEnabled} ready={settings.ready.email} />
            <Channel name="kakaoEnabled" label="카카오 알림톡(솔라피)" on={settings.kakaoEnabled} ready={settings.ready.kakao} />
            <Channel name="smsEnabled" label="문자(솔라피)" on={settings.smsEnabled} ready={settings.ready.sms} />
          </fieldset>
          <div className={styles.field}>
            <label htmlFor="notify-email-to">받는 이메일(줄마다 하나, 5개까지)</label>
            <textarea id="notify-email-to" name="emailTo" rows={2} defaultValue={settings.emailTo.join("\n")} />
          </div>
          <div className={styles.field}>
            <label htmlFor="notify-phone-to">받는 휴대전화 번호(카카오톡·문자 공용, 줄마다 하나, 5개까지)</label>
            <textarea id="notify-phone-to" name="phoneTo" rows={2} defaultValue={settings.phoneTo.join("\n")} />
          </div>
          <p className={styles.muted}>
            카카오톡과 문자를 둘 다 켜면 같은 번호로 두 번 갑니다. 카카오톡만 켜도 카카오톡이 안 되면 솔라피가 문자로 대신 보냅니다. 키가 없는 채널은 켜 두어도 보내지 않고 기다립니다. 키를 넣으면 그때부터 보냅니다. 마지막 변경 {kstDateTime(settings.updatedAt || null)}
          </p>
        </ActionForm>
      )}
    </section>
  );
}

function Channel({ name, label, on, ready }: { name: string; label: string; on: boolean; ready: boolean }) {
  return (
    <label>
      <input type="checkbox" name={name} defaultChecked={on} /> {label} <span className={ready ? ad.stateOn : ad.stateOff}>{ready ? "준비됨" : "키 없음"}</span>
    </label>
  );
}
