import Link from "next/link";
import type { NotifyRow, NotifySettings } from "@/features/admin/notify";
import { ActionForm } from "../../_components/action-form";
import type { FormState } from "../../_components/form-state";
import styles from "../../ui.module.css";
import { kstDateTime } from "../admin-parts";
import ad from "../admin.module.css";
import { NOTIFY_CHANNEL_NAME, NOTIFY_STATUS, maskList, maskRecipient, type BadgeTone } from "./notify-mask";
import n from "./notify.module.css";

/**
 * ADM-A3 「새 상담 알림」 설정(접수 설정 화면 아래). 주인님 결정: 메일 Resend, 카카오톡·문자 솔라피.
 * 키는 화면에서 넣지 않는다(Vercel 환경 변수). 여기서는 채널 켜기·받는 사람만 정하고, 키가 있는지 「준비됨/키 없음」만 보여 준다.
 * 폼에 key 를 주지 않는다: 판 번호로 폼을 다시 만들면 저장 성공 안내가 사라진다(QA-ADM-A3-NOTIFY-01 D2).
 *   숨은 판 번호는 value 로 새 값이 들어가고, 저장에 성공하면 ActionForm 이 입력을 새 기본값으로 맞춘다.
 * NOTIFY-SETTINGS-1(1안 r2): 경고 띠 + 3채널 카드 + 왼쪽 받는 사람·저장 / 오른쪽 최근 이력 5건.
 *   조용한 시간·테스트 발송은 서버 계약이 없어 1차에서 뺐다. 저장 동작(notify-actions.ts)은 그대로.
 */
export function NotifySettingsSection({
  settings,
  recent,
  action,
}: {
  settings: NotifySettings | null;
  /** 최근 알림(최대 5건). 못 읽으면 null — 설정 폼은 그대로 보인다 */
  recent: NotifyRow[] | null;
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
}) {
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
        <>
          <SendBanner settings={settings} />
          {/* D1(WCAG 2.4.3): 이력은 폼 뒤에 두어 초점이 입력 → 저장 → 이력 링크 순서로 간다. 폼은 display:contents 로 바깥 grid 에 녹여 1안 배치를 유지한다 */}
          <div className={n.layout}>
            <ActionForm action={action} submitLabel="알림 설정 저장" pendingLabel="저장 중…" className={n.form}>
              <input type="hidden" name="revision" value={settings.revision} />
              <fieldset className={n.channels}>
                <legend>보낼 채널</legend>
                <Channel name="emailEnabled" label="메일(Resend)" on={settings.emailEnabled} ready={settings.ready.email} target={maskList("email", settings.emailTo)} />
                <Channel name="smsEnabled" label="문자(솔라피)" on={settings.smsEnabled} ready={settings.ready.sms} target={maskList("phone", settings.phoneTo)} />
                <Channel name="kakaoEnabled" label="카카오 알림톡(솔라피)" on={settings.kakaoEnabled} ready={settings.ready.kakao} target={maskList("phone", settings.phoneTo)} />
              </fieldset>
              <div className={n.fields2}>
                <div className={styles.field}>
                  <label htmlFor="notify-email-to">받는 이메일(줄바꿈 또는 쉼표로 구분, 5개까지)</label>
                  <textarea id="notify-email-to" name="emailTo" rows={2} defaultValue={settings.emailTo.join("\n")} />
                </div>
                <div className={styles.field}>
                  <label htmlFor="notify-phone-to">받는 휴대전화 번호(카카오톡·문자 공용, 줄바꿈 또는 쉼표로 구분, 5개까지)</label>
                  <textarea id="notify-phone-to" name="phoneTo" rows={2} inputMode="tel" defaultValue={settings.phoneTo.join("\n")} />
                </div>
              </div>
              <p className={n.readonlyRow}>
                알림 속 관리자 화면 주소는 Vercel 환경 변수(<code>NOTIFY_ADMIN_URL</code>)로 관리합니다. 여기서는 바꾸지 않습니다.
              </p>
              <p className={styles.muted}>
                카카오톡과 문자를 둘 다 켜면 같은 번호로 두 번 갑니다. 카카오톡만 켜도 카카오톡이 안 되면 솔라피가 문자로 대신 보냅니다. 키가 없는 채널은 켜 두어도 보내지 않고 기다립니다. 키를 넣으면 그때부터 보냅니다. 마지막 변경 {kstDateTime(settings.updatedAt || null)}
              </p>
            </ActionForm>
            <RecentPanel rows={recent} />
          </div>
        </>
      )}
    </section>
  );
}

/** 실제로 밖으로 나가는 채널이 없거나, 켜 둔 채널에 키가 없으면 알린다 */
function SendBanner({ settings: s }: { settings: NotifySettings }) {
  const chans = [
    [s.emailEnabled, s.ready.email],
    [s.smsEnabled, s.ready.sms],
    [s.kakaoEnabled, s.ready.kakao],
  ] as const;
  const sending = chans.some(([on, ready]) => on && ready);
  const waiting = chans.some(([on, ready]) => on && !ready);
  if (sending && !waiting) return null;
  return (
    <div className={n.banner} role="status">
      <strong>외부 발송 기본 꺼짐 · 환경 키 확인 필요</strong>
      <p>
        {sending ? "켜 둔 채널 중 키가 없는 채널은 키를 넣을 때까지 보내지 않고 기다립니다." : "지금은 밖으로 나가는 알림이 없습니다. 채널을 켜고, 키는 Vercel 환경 변수로 넣어야 보냅니다."}
      </p>
    </div>
  );
}

function Badge({ tone, children }: { tone: BadgeTone; children: string }) {
  return <span className={`${n.badge} ${n[tone]}`}>{children}</span>;
}

function Channel({ name, label, on, ready, target }: { name: string; label: string; on: boolean; ready: boolean; target: string }) {
  return (
    <div className={n.card} data-on={on}>
      <div className={n.cardHead}>
        <strong>{label}</strong>
        <Badge tone={on ? "ok" : "off"}>{on ? "켜짐" : "꺼짐"}</Badge>
      </div>
      <p className={n.meta}>
        환경 키 <Badge tone={ready ? "ok" : "off"}>{ready ? "준비됨" : "키 없음"}</Badge>
      </p>
      <p className={n.meta}>받는 사람 {target}</p>
      <label className={n.toggle}>
        <input type="checkbox" role="switch" name={name} defaultChecked={on} />
        <span>
          보내기<span className={ad.srOnly}> {label}</span>
        </span>
      </label>
    </div>
  );
}

/** 오른쪽 최근 이력(받는 사람은 가림). 원문과 다시 보내기는 운영 상태 화면 */
function RecentPanel({ rows }: { rows: NotifyRow[] | null }) {
  return (
    <aside className={n.recent} aria-labelledby="notify-recent">
      <h3 id="notify-recent">최근 발송 이력</h3>
      {rows === null ? (
        <p className={styles.error} role="alert">
          최근 알림을 불러오지 못했습니다. 설정 저장은 그대로 할 수 있습니다.
        </p>
      ) : rows.length === 0 ? (
        <p className={styles.muted}>아직 보낸 알림이 없습니다.</p>
      ) : (
        <ul className={n.recentList}>
          {rows.map((r) => (
            <li key={r.id}>
              <div className={n.recentHead}>
                <strong>
                  {NOTIFY_CHANNEL_NAME[r.channel]} · {r.refCode}
                </strong>
                <Badge tone={NOTIFY_STATUS[r.status].tone}>{NOTIFY_STATUS[r.status].label}</Badge>
              </div>
              <p className={n.meta}>
                {maskRecipient(r.channel, r.recipient)} · {kstDateTime(r.sentAt ?? r.createdAt)}
              </p>
              {/* 오류 원문은 제공자 응답 본문이라 받는 사람이 섞일 수 있어 여기서는 빼고, 운영 상태 화면에서 본다 */}
              {r.lastError && <p className={n.meta}>실패 이유는 운영 상태에서 확인</p>}
            </li>
          ))}
        </ul>
      )}
      <p className={n.meta}>
        전체 기록과 다시 보내기는 <Link href="/admin/ops">운영 상태</Link>에서 합니다.
      </p>
    </aside>
  );
}
