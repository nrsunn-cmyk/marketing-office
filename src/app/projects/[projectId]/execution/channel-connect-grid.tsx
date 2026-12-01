"use client";

import { useId, useState } from "react";
import type { FormState } from "../../../_components/form-state";
import { ActionForm } from "../../../_components/action-form";
import type { ChannelConnectionView } from "@/features/execution/channels";
import type { ChannelSetting } from "@/features/execution/channel-settings";
import styles from "../../../ui.module.css";
import s from "./execution.module.css";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

/**
 * DEC24-CHANNEL-UI-01 — 외부 채널 연결 설정 1안 「글래스 카드 그리드 + 인라인 설정」(주인님 2026-12-01 선택).
 * 기준: AGY Design/dec24-channel-connect-20261201/DEC24-CONCEPT1-HANDOFF.md(A안: 업무실 토큰), 문구·보안 Design/p4-execution/DEC24-CHANNEL-INPUT-UX-HANDOFF.md.
 * 데이터: 연결(키·별칭·주소·한도)은 기존 channel_connections, 허용 범위·외부 계정 ID·자동 수집·키 등록 여부는 Backend 2218b7a listChannelSettings.
 * 키·비밀값은 화면에 다시 보이지 않는다(저장 뒤 비노출, 교체할 때만 빈 칸). 외부 계정 ID 도 가린 값만 보인다.
 */
export const DEC24_COPY = {
  heading: "외부 채널 연결 설정",
  lead: "채널을 고르면 아래에서 계정·키·예산을 바로 설정합니다. 저장한 키는 보안상 화면에 다시 표시하지 않습니다.",
  hold: "현재 외부 채널 실제 실행이 정지되어 있습니다. 설정과 키 확인만 가능하며, 실제 발송·집행은 주인님 해제 승인 후 동작합니다.",
  cardsLabel: "연결할 채널",
  channels: {
    crm: { name: "고객 관리", desc: "문의·후속 작업과 성과를 먼저 검증하는 비과금 채널", paid: false },
    search_ad: { name: "검색 광고", desc: "검색 광고 계정 연동 · 월 예산 및 1건 상한 필수 적용", paid: true },
    social_api: { name: "SNS", desc: "소셜 미디어 게시·광고 계정 연동 · 사전 승인 후 실행", paid: true },
    tistory: { name: "티스토리", desc: "블로그 수동 게시 및 성과 기록 채널", paid: false },
  },
  badge: {
    not_connected: "연결 안 됨",
    hold_blocked: "외부 실행 정지됨",
    connected_readonly: "연결됨 (읽기 전용)",
    connected_active: "연결됨 (실행 가능)",
    keySaved: "키 등록됨 · 화면 비노출",
    error: "연결 확인 필요",
    manual: "수동 게시",
  },
  panelTitle: (name: string) => `${name} 설정`,
  tistoryNote: "티스토리는 API 연결 없이 실행 대기열에서 수동 게시 기록으로 운영합니다. 연결할 키가 없습니다.",
  connTitle: "계정 · 키 · 예산",
  optTitle: "허용 범위 · 성과 수집",
  fields: {
    alias: "계정 별칭",
    aliasHint: "사람이 알아볼 이름입니다. 예: 나다움 공식 검색광고 (1~60자)",
    endpoint: "실행 연동 주소 (POST Endpoint / Webhook)",
    metrics: "성과 수집 주소 (GET Metrics, 선택)",
    keyNew: "API 키 / 시크릿 (필수)",
    keyReplace: "API 키 / 시크릿 교체 (바꿀 때만 입력)",
    keyHint: "저장한 키는 보안상 화면에 다시 표시하지 않습니다.",
    monthly: "월 예산 상한 (원)",
    monthlyHint: "이번 달 누적 집행액이 이 금액을 넘으면 자동 차단됩니다.",
    perRun: "1건 최대 집행액 (원)",
    perRunHint: "단일 실행 요청이 이 금액을 넘으면 승인 전 차단됩니다.",
    externalId: "외부 계정 ID",
    externalIdHint: (hint: string) => (hint ? `지금 저장된 값: ${hint} (가린 값). 바꿀 때만 입력하세요. 비우면 그대로 둡니다.` : "읽기 확인용입니다. 영문·숫자·- _ . @ 80자까지, 저장하면 앞뒤 일부만 보입니다."),
    scope: "허용 범위",
    scopeRead: "읽기 전용 (성과 수집만 · 권장 시작)",
    scopeExec: "실행 허용 (게시·집행 포함, 주인님 승인 필요)",
    collect: "성과 자동 수집",
    collectDaily: "하루 1회 (권장)",
    collectOff: "끄기 (수동 입력만 사용)",
  },
  /** 사실 그대로 알리는 안내(Backend 2218b7a: 실행 경로 잠금은 HOLD 후보와 순서 맞춘 뒤 별도, 매일 수집은 첫 서비스 결정 뒤) */
  notes: {
    optLocked: "허용 범위와 자동 수집은 키를 저장해 연결한 뒤 설정할 수 있습니다.",
    scope: "「읽기 전용」을 골라도 실제 실행을 막는 서버 잠금은 준비 중입니다. 지금은 외부 실행 정지가 실제 실행을 막고 있습니다.",
    collect: "「하루 1회」를 골라도 실제 자동 수집은 첫 연결 서비스가 정해진 뒤 시작합니다. 그 전에는 「성과 가져오기」나 수동 입력으로 기록합니다.",
  },
  budgetRequired: "유료 채널은 월 예산 상한과 1건 최대 집행액을 1원 이상으로 넣어야 저장할 수 있습니다.",
  budgetOver: "1건 최대 집행액이 월 예산 상한보다 클 수 없습니다.",
  execNeedsBudget: "유료 채널의 「실행 허용」은 월 예산 상한과 1건 최대 집행액을 먼저 저장해야 고를 수 있습니다.",
  save: "연결 저장",
  saveOpt: "허용 범위·수집 저장",
  disconnectSummary: "연결 끊기 (키 폐기)",
  disconnectWarn: "연결을 끊으면 저장된 키가 즉시 폐기됩니다.",
  disconnectConfirm: "연결 끊기 확인",
} as const;

type ChannelKey = keyof typeof DEC24_COPY.channels;
type ApiKey = Exclude<ChannelKey, "tistory">;
const CHANNEL_KEYS = Object.keys(DEC24_COPY.channels) as ChannelKey[];

/**
 * 화면 상태(Backend channel-settings.ts displayStatus 와 같은 계산 — 그 파일은 서버 전용이라 화면에 같은 규칙을 둔다).
 * 연결 끊김·키 없음 → 연결 안 됨 / 실행 허용 → 정지면 외부 실행 정지됨, 아니면 실행 가능 / 그 밖 → 읽기 전용
 */
export function displayStatusView(st: Pick<ChannelSetting, "status" | "keySaved" | "accessScope">, held: boolean) {
  if (st.status === "disconnected" || !st.keySaved) return "not_connected" as const;
  if (st.accessScope === "execute") return held ? ("hold_blocked" as const) : ("connected_active" as const);
  return "connected_readonly" as const;
}

type Tone = "ok" | "info" | "warn" | "muted" | "key";
const TONE: Record<ReturnType<typeof displayStatusView>, Tone> = { not_connected: "muted", hold_blocked: "warn", connected_readonly: "info", connected_active: "ok" };

/** 카드 배지: 상태 하나 + 키 등록됨(+ 연결 확인 필요). 티스토리는 수동 게시 */
export function channelBadges(key: ChannelKey, st: ChannelSetting | undefined, held: boolean): { label: string; tone: Tone }[] {
  const B = DEC24_COPY.badge;
  if (key === "tistory") return [{ label: B.manual, tone: "info" }];
  if (!st) return [{ label: B.not_connected, tone: "muted" }];
  const d = displayStatusView(st, held);
  const out: { label: string; tone: Tone }[] = [{ label: B[d], tone: TONE[d] }];
  if (st.status === "error") out.push({ label: B.error, tone: "warn" });
  if (st.keySaved && d !== "not_connected") out.push({ label: B.keySaved, tone: "key" });
  return out;
}

/** 유료 채널 예산 검사(화면 편의, 최종 판단은 서버·DB) */
export function budgetProblem(paid: boolean, monthly: number, perRun: number): "required" | "over" | null {
  if (!paid) return null;
  if (!(monthly > 0) || !(perRun > 0)) return "required";
  if (perRun > monthly) return "over";
  return null;
}

export function ChannelConnectGrid({
  connections,
  settings = [],
  saveConnection,
  disconnectConnection,
  saveOptions,
  notConnected,
  executionHeld = false,
  initialChannel = "crm",
}: {
  connections: ChannelConnectionView[];
  settings?: ChannelSetting[];
  saveConnection?: Action;
  disconnectConnection?: Action;
  saveOptions?: Action;
  notConnected: Action;
  /** 외부 실행 정지(DEC-P4-HOLD-01). 페이지가 넘긴다 */
  executionHeld?: boolean;
  /** 처음 펼칠 채널(기본 고객 관리) */
  initialChannel?: ChannelKey;
}) {
  const C = DEC24_COPY;
  const uid = useId();
  const connMap = new Map(connections.map((c) => [c.channel as string, c]));
  const setMap = new Map(settings.map((x) => [x.channel as string, x]));
  const [selected, setSelected] = useState<ChannelKey>(initialChannel);
  const panelId = `${uid}-panel`;
  return (
    <section className={`${styles.section} ${s.exSection} ${s.dc}`} aria-labelledby="external-channels-setup">
      <h2 id="external-channels-setup" className={styles.subtitle}>
        {C.heading}
      </h2>
      <p className={styles.muted}>{C.lead}</p>
      {executionHeld ? (
        <p className={s.dcHold} role="status">
          {C.hold}
        </p>
      ) : null}

      <div className={s.dcGrid} role="group" aria-label={C.cardsLabel}>
        {CHANNEL_KEYS.map((key) => {
          const meta = C.channels[key];
          const on = selected === key;
          return (
            <button
              key={key}
              type="button"
              className={`${s.dcCard} ${on ? s.dcCardOn : ""}`}
              aria-pressed={on}
              aria-controls={panelId}
              onClick={() => setSelected(key)}
              data-channel={key}
            >
              <span className={s.dcCardName}>{meta.name}</span>
              <span className={s.dcCardDesc}>{meta.desc}</span>
              <span className={s.dcBadges}>
                {channelBadges(key, setMap.get(key), executionHeld).map((b) => (
                  <span key={b.label} className={`${s.dcBadge} ${s[`dcBadge_${b.tone}`]}`}>
                    {b.label}
                  </span>
                ))}
              </span>
            </button>
          );
        })}
      </div>

      <div id={panelId} className={s.dcPanel} role="region" aria-labelledby={`${uid}-ptitle`}>
        <h3 id={`${uid}-ptitle`} className={s.dcPanelTitle}>
          {C.panelTitle(C.channels[selected].name)}
        </h3>
        {selected === "tistory" ? (
          <p className={styles.muted}>{C.tistoryNote}</p>
        ) : (
          <ChannelForms
            key={selected}
            channel={selected}
            conn={connMap.get(selected)}
            setting={setMap.get(selected)}
            saveConnection={saveConnection ?? notConnected}
            disconnectConnection={disconnectConnection ?? notConnected}
            saveOptions={saveOptions ?? notConnected}
          />
        )}
      </div>
    </section>
  );
}

function ChannelForms({
  channel,
  conn,
  setting,
  saveConnection,
  disconnectConnection,
  saveOptions,
}: {
  channel: ApiKey;
  conn: ChannelConnectionView | undefined;
  setting: ChannelSetting | undefined;
  saveConnection: Action;
  disconnectConnection: Action;
  saveOptions: Action;
}) {
  const C = DEC24_COPY;
  const F = C.fields;
  const paid = C.channels[channel].paid;
  const connected = conn?.status === "connected" || conn?.status === "error";
  const keySaved = setting?.keySaved ?? connected;
  const [monthly, setMonthly] = useState<number>(conn?.monthlyBudgetWon ?? 0);
  const [perRun, setPerRun] = useState<number>(conn?.perRunLimitWon ?? 0);
  const problem = budgetProblem(paid, monthly, perRun);
  const savedBudgetOk = budgetProblem(paid, setting?.monthlyBudgetWon ?? 0, setting?.perRunLimitWon ?? 0) === null;
  const [scope, setScope] = useState<"read_only" | "execute">(setting?.accessScope ?? "read_only");
  const execBlocked = scope === "execute" && !savedBudgetOk;
  const id = (n: string) => `dc-${channel}-${n}`;
  const budgetErrId = id("budget-err");
  const execErrId = id("exec-err");
  const num = (v: string) => {
    const n = Number(v.replace(/[^\d]/g, ""));
    return Number.isFinite(n) ? n : 0;
  };
  return (
    <>
      <h4 className={s.dcSubTitle}>{C.connTitle}</h4>
      <ActionForm action={saveConnection} submitLabel={C.save} blocked={problem !== null} blockedReasonId={problem ? budgetErrId : undefined}>
        <input type="hidden" name="channel" value={channel} />
        <div className={s.dcForm}>
          <div className={styles.field}>
            <label htmlFor={id("alias")}>{F.alias}</label>
            <input id={id("alias")} name="accountLabel" defaultValue={conn?.accountLabel ?? ""} required maxLength={60} aria-describedby={id("alias-hint")} />
            <p id={id("alias-hint")} className={styles.muted}>
              {F.aliasHint}
            </p>
          </div>
          <div className={styles.field}>
            <label htmlFor={id("key")}>{connected ? F.keyReplace : F.keyNew}</label>
            <input id={id("key")} name="secretKey" type="password" autoComplete="new-password" required={!connected} maxLength={500} aria-describedby={id("key-hint")} />
            <p id={id("key-hint")} className={styles.muted}>
              {F.keyHint}
            </p>
          </div>
          <div className={styles.field}>
            <label htmlFor={id("ep")}>{F.endpoint}</label>
            <input id={id("ep")} name="endpointUrl" type="url" defaultValue={conn?.endpointUrl ?? ""} placeholder="https://..." required maxLength={500} />
          </div>
          <div className={styles.field}>
            <label htmlFor={id("mp")}>{F.metrics}</label>
            <input id={id("mp")} name="metricsUrl" type="url" defaultValue={conn?.metricsUrl ?? ""} placeholder="https://..." maxLength={500} />
          </div>
          <div className={styles.field}>
            <label htmlFor={id("mb")}>{F.monthly}</label>
            <input
              id={id("mb")}
              name="monthlyBudgetWon"
              type="number"
              inputMode="numeric"
              min={paid ? 1 : 0}
              required={paid}
              value={monthly}
              onChange={(e) => setMonthly(num(e.target.value))}
              aria-invalid={problem ? true : undefined}
              aria-describedby={`${id("mb-hint")}${problem ? ` ${budgetErrId}` : ""}`}
            />
            <p id={id("mb-hint")} className={styles.muted}>
              {F.monthlyHint}
            </p>
          </div>
          <div className={styles.field}>
            <label htmlFor={id("pr")}>{F.perRun}</label>
            <input
              id={id("pr")}
              name="perRunLimitWon"
              type="number"
              inputMode="numeric"
              min={paid ? 1 : 0}
              required={paid}
              value={perRun}
              onChange={(e) => setPerRun(num(e.target.value))}
              aria-invalid={problem ? true : undefined}
              aria-describedby={`${id("pr-hint")}${problem ? ` ${budgetErrId}` : ""}`}
            />
            <p id={id("pr-hint")} className={styles.muted}>
              {F.perRunHint}
            </p>
          </div>
          {problem ? (
            <p id={budgetErrId} className={`${s.dcAlert} ${s.dcWide}`} role="alert">
              {problem === "required" ? C.budgetRequired : C.budgetOver}
            </p>
          ) : null}
        </div>
      </ActionForm>

      <h4 className={s.dcSubTitle}>{C.optTitle}</h4>
      {!keySaved ? (
        <p className={s.dcPending}>{C.notes.optLocked}</p>
      ) : (
        <ActionForm action={saveOptions} submitLabel={C.saveOpt} variant="secondary" blocked={execBlocked} blockedReasonId={execBlocked ? execErrId : undefined}>
          <input type="hidden" name="channel" value={channel} />
          <div className={s.dcForm}>
            <div className={`${styles.field} ${s.dcWide}`}>
              <label htmlFor={id("extid")}>{F.externalId}</label>
              <input id={id("extid")} name="externalAccountId" maxLength={80} autoComplete="off" spellCheck={false} placeholder={setting?.externalAccountHint || ""} aria-describedby={id("extid-hint")} />
              <p id={id("extid-hint")} className={styles.muted}>
                {F.externalIdHint(setting?.externalAccountHint ?? "")}
              </p>
            </div>
            <fieldset className={`${s.dcFieldset} ${s.dcWide}`} aria-describedby={id("scope-note")}>
              <legend>{F.scope}</legend>
              <label className={s.dcRadio}>
                <input type="radio" name="accessScope" value="read_only" checked={scope === "read_only"} onChange={() => setScope("read_only")} /> {F.scopeRead}
              </label>
              <label className={s.dcRadio}>
                <input
                  type="radio"
                  name="accessScope"
                  value="execute"
                  checked={scope === "execute"}
                  onChange={() => setScope("execute")}
                  aria-describedby={execBlocked ? execErrId : undefined}
                />{" "}
                {F.scopeExec}
              </label>
              <p id={id("scope-note")} className={s.dcPending}>
                {C.notes.scope}
              </p>
              {execBlocked ? (
                <p id={execErrId} className={s.dcAlert} role="alert">
                  {C.execNeedsBudget}
                </p>
              ) : null}
            </fieldset>
            <fieldset className={`${s.dcFieldset} ${s.dcWide}`} aria-describedby={id("collect-note")}>
              <legend>{F.collect}</legend>
              <label className={s.dcRadio}>
                <input type="radio" name="metricsSchedule" value="daily" defaultChecked={setting?.metricsSchedule === "daily"} /> {F.collectDaily}
              </label>
              <label className={s.dcRadio}>
                <input type="radio" name="metricsSchedule" value="off" defaultChecked={setting?.metricsSchedule !== "daily"} /> {F.collectOff}
              </label>
              <p id={id("collect-note")} className={s.dcPending}>
                {C.notes.collect}
              </p>
            </fieldset>
          </div>
        </ActionForm>
      )}

      {connected ? (
        <details className={s.exFold}>
          <summary>{C.disconnectSummary}</summary>
          <ActionForm action={disconnectConnection} submitLabel={C.disconnectConfirm} variant="secondary">
            <input type="hidden" name="channel" value={channel} />
            <p className={styles.muted}>{C.disconnectWarn}</p>
          </ActionForm>
        </details>
      ) : null}
    </>
  );
}
