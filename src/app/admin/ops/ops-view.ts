import type { AdminOpsStatus } from "@/features/admin/batch1";

/**
 * ADMIN-BATCH1-UI-01 운영 상태판(ADM-C1) 항목 만들기. 화면은 이 목록을 그대로 그린다(시험하기 쉽게 순수 함수).
 * tone: ok(정상) · warn(살펴볼 것) · danger(바로 고칠 것) · info(참고)
 */
export type OpsTone = "ok" | "warn" | "danger" | "info";
export interface OpsItem {
  key: string;
  label: string;
  value: string;
  note: string;
  tone: OpsTone;
}

const KST = 9 * 60 * 60 * 1000;
const when = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + KST).toISOString().slice(0, 16).replace("T", " ") : "기록 없음");
const n = (v: number) => v.toLocaleString("ko-KR");

export function opsItems(s: AdminOpsStatus): OpsItem[] {
  const sg = s.inquirySigning;
  const signing: OpsItem =
    !sg.dbKeyPresent || !sg.appKeyPresent
      ? {
          key: "signing",
          label: "상담 서명 키",
          value: "키 없음",
          note: !sg.dbKeyPresent && !sg.appKeyPresent ? "DB와 서버(Vercel) 모두 키가 없습니다. 상담 접수가 되지 않습니다." : !sg.dbKeyPresent ? "DB에 키가 없습니다. 상담 접수가 되지 않습니다." : "서버(Vercel) 환경 변수에 키가 없습니다. 상담 접수가 되지 않습니다.",
          tone: "danger",
        }
      : sg.keysMatch
        ? { key: "signing", label: "상담 서명 키", value: "일치", note: "DB 키와 서버(Vercel) 키가 같습니다.", tone: "ok" }
        : { key: "signing", label: "상담 서명 키", value: "불일치", note: "DB 키와 서버(Vercel) 키가 다릅니다. 상담 접수가 모두 거절됩니다. 두 키를 같은 값으로 맞춰 주세요.", tone: "danger" };

  const ik = s.inquiryIntake;
  const intake: OpsItem = ik.enabled
    ? { key: "intake", label: "상담 접수", value: "접수 중", note: `마지막 변경 ${when(ik.updatedAt)}`, tone: "ok" }
    : {
        key: "intake",
        label: "상담 접수",
        value: "쉬는 중",
        note: ik.hasFallback ? "홈페이지에 대체 연락처가 보입니다." : "대체 연락처가 없습니다. 접수 설정에서 넣어 주세요.",
        tone: ik.hasFallback ? "warn" : "danger",
      };

  const pi = s.publicInquiries;
  const inquiries: OpsItem = {
    key: "inquiries",
    label: "공개 상담",
    value: `신규 ${n(pi.new)}건`,
    note: `전체 ${n(pi.total)}건 · 마지막 접수 ${when(pi.lastReceivedAt)}`,
    tone: pi.new > 0 ? "warn" : "info",
  };

  const cr = s.scheduleRunner;
  const runner: OpsItem = !cr.installed
    ? { key: "runner", label: "예약 실행기", value: "설치 안 됨", note: "이 DB에는 예약 실행기(pg_cron)가 없습니다.", tone: "info" }
    : !cr.active
      ? { key: "runner", label: "예약 실행기", value: "꺼짐", note: `마지막 실행 ${when(cr.lastRunAt)}. 예약 작업이 돌지 않습니다.`, tone: "danger" }
      : {
          key: "runner",
          label: "예약 실행기",
          value: cr.failed24h > 0 ? `24시간 실패 ${n(cr.failed24h)}회` : "정상",
          note: `마지막 실행 ${when(cr.lastRunAt)}${cr.lastStatus ? ` · 결과 ${cr.lastStatus}` : ""}`,
          tone: cr.failed24h > 0 ? "warn" : "ok",
        };

  const sc = s.schedules;
  const schedules: OpsItem = {
    key: "schedules",
    label: "예약 작업",
    value: sc.overdue10min > 0 ? `10분 넘게 밀림 ${n(sc.overdue10min)}건` : `대기 ${n(sc.waiting)}건`,
    note: `대기 ${n(sc.waiting)}건 · 지금 실행할 것 ${n(sc.due)}건`,
    tone: sc.overdue10min > 0 ? "warn" : "info",
  };

  const ac = s.accounts;
  const accounts: OpsItem = {
    key: "accounts",
    label: "계정",
    value: `가입 ${n(ac.users)}명`,
    note: `관리자 ${n(ac.admins)}명 · 가입 대기(허용 명단) ${n(ac.allowlistPending)}명`,
    tone: ac.admins === 0 ? "danger" : "info",
  };

  const migrations: OpsItem = s.migrations
    ? { key: "migrations", label: "DB 버전", value: `${n(s.migrations.count)}개`, note: `최신 ${s.migrations.latest ?? "없음"}`, tone: "info" }
    : { key: "migrations", label: "DB 버전", value: "확인 불가", note: "이 DB에는 migration 기록 표가 없습니다.", tone: "info" };

  return [signing, intake, inquiries, runner, schedules, accounts, migrations];
}

/** 맨 위 한 줄 요약: 바로 고칠 것 → 살펴볼 것 → 정상 */
export function opsSummary(items: OpsItem[]): { tone: OpsTone; text: string } {
  const danger = items.filter((i) => i.tone === "danger");
  if (danger.length) return { tone: "danger", text: `바로 고칠 것 ${danger.length}개: ${danger.map((i) => i.label).join(", ")}` };
  const warn = items.filter((i) => i.tone === "warn");
  if (warn.length) return { tone: "warn", text: `살펴볼 것 ${warn.length}개: ${warn.map((i) => i.label).join(", ")}` };
  return { tone: "ok", text: "모두 정상입니다." };
}
