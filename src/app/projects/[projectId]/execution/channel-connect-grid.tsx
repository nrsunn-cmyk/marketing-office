"use client";

import { useId, useState } from "react";
import type { FormState } from "../../../_components/form-state";
import { ActionForm } from "../../../_components/action-form";
import type { ChannelConnectionView } from "@/features/execution/channels";
import styles from "../../../ui.module.css";
import s from "./execution.module.css";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

/**
 * DEC24-CHANNEL-UI-01 — 외부 채널 연결 설정 1안 「글래스 카드 그리드 + 인라인 설정」(주인님 2026-12-01 선택).
 * 기준: AGY Design/dec24-channel-connect-20261201/DEC24-CONCEPT1-HANDOFF.md, 문구·보안 Design/p4-execution/DEC24-CHANNEL-INPUT-UX-HANDOFF.md.
 * 서버에 아직 없는 값(허용 범위·외부 계정 ID·성과 자동 수집·외부 실행 정지 여부)은 Backend DEC24-DATA-GAP.md 대로 자리만 두고 꺼 둔다.
 * 키·비밀값은 화면에 다시 보이지 않는다(저장 뒤 비노출, 교체할 때만 빈 칸).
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
    notConnected: "연결 안 됨",
    held: "외부 실행 정지됨",
    readonly: "연결됨 (읽기 전용)",
    active: "연결됨 (실행 가능)",
    keySaved: "키 등록됨 · 화면 비노출",
    error: "연결 확인 필요",
    manual: "수동 게시",
  },
  panelTitle: (name: string) => `${name} 설정`,
  tistoryNote: "티스토리는 API 연결 없이 실행 대기열에서 수동 게시 기록으로 운영합니다. 연결할 키가 없습니다.",
  fields: {
    alias: "계정 별칭",
    aliasHint: "사람이 알아볼 이름입니다. 예: 나다움 공식 검색광고 (1~60자)",
    externalId: "외부 계정 ID",
    endpoint: "실행 연동 주소 (POST Endpoint / Webhook)",
    metrics: "성과 수집 주소 (GET Metrics, 선택)",
    keyNew: "API 키 / 시크릿 (필수)",
    keyReplace: "API 키 / 시크릿 교체 (바꿀 때만 입력)",
    keyHint: "저장한 키는 보안상 화면에 다시 표시하지 않습니다.",
    scope: "허용 범위",
    scopeRead: "읽기 전용 (성과 수집만 · 권장 시작)",
    scopeExec: "실행 허용 (게시·집행 포함, 주인님 승인 필요)",
    monthly: "월 예산 상한 (원)",
    monthlyHint: "이번 달 누적 집행액이 이 금액을 넘으면 자동 차단됩니다.",
    perRun: "1건 최대 집행액 (원)",
    perRunHint: "단일 실행 요청이 이 금액을 넘으면 승인 전 차단됩니다.",
    collect: "성과 자동 수집",
    collectDaily: "하루 1회 (권장)",
    collectOff: "끄기 (수동 입력만 사용)",
  },
  /** 서버에 아직 칸이 없어 꺼 둔 항목 안내(Backend DEC24-DATA-GAP). 사실 그대로: 지금은 연결하면 실행까지 열린다 */
  pending: {
    externalId: "준비 중: 외부 계정 ID 칸은 서버 준비 후 사용할 수 있습니다.",
    scope: "준비 중: 허용 범위 선택은 서버 준비 후 사용할 수 있습니다. 지금은 연결하면 실행까지 가능하니 예산 한도를 꼭 넣어 주세요.",
    collect: "준비 중: 자동 수집은 서버 준비 후 켤 수 있습니다. 지금은 실행 화면의 「성과 가져오기」나 수동 입력으로 기록합니다.",
  },
  budgetRequired: "유료 채널은 월 예산 상한과 1건 최대 집행액을 1원 이상으로 넣어야 저장할 수 있습니다.",
  budgetOver: "1건 최대 집행액이 월 예산 상한보다 클 수 없습니다.",
  save: "연결 저장",
  disconnectSummary: "연결 끊기 (키 폐기)",
  disconnectWarn: "연결을 끊으면 저장된 키가 즉시 폐기됩니다.",
  disconnectConfirm: "연결 끊기 확인",
} as const;

type ChannelKey = keyof typeof DEC24_COPY.channels;
const CHANNEL_KEYS = Object.keys(DEC24_COPY.channels) as ChannelKey[];

/** 카드 배지: 연결 여부 + 정지 + 키 등록. 서버 값만으로 계산한다(허용 범위 칸이 생기면 읽기 전용 배지를 쓴다) */
export function channelBadges(key: ChannelKey, conn: ChannelConnectionView | undefined, executionHeld: boolean): { label: string; tone: "ok" | "info" | "warn" | "muted" | "key" }[] {
  const B = DEC24_COPY.badge;
  if (key === "tistory") return [{ label: B.manual, tone: "info" }];
  if (!conn || conn.status === "disconnected") return [{ label: B.notConnected, tone: "muted" }];
  if (conn.status === "error") return [{ label: B.error, tone: "warn" }, { label: B.keySaved, tone: "key" }];
  return [executionHeld ? { label: B.held, tone: "warn" } : { label: B.active, tone: "ok" }, { label: B.keySaved, tone: "key" }];
}

/** 유료 채널 예산 검사(화면 편의, 최종 판단은 서버). 비면 0 */
export function budgetProblem(paid: boolean, monthly: number, perRun: number): "required" | "over" | null {
  if (!paid) return null;
  if (!(monthly > 0) || !(perRun > 0)) return "required";
  if (perRun > monthly) return "over";
  return null;
}

export function ChannelConnectGrid({
  connections,
  saveConnection,
  disconnectConnection,
  notConnected,
  executionHeld = false,
}: {
  connections: ChannelConnectionView[];
  saveConnection?: Action;
  disconnectConnection?: Action;
  notConnected: Action;
  /** 외부 실행 정지(DEC-P4-HOLD-01) 여부. 서버가 아직 내려주지 않아 기본 false(Backend 계약 뒤 연결) */
  executionHeld?: boolean;
}) {
  const C = DEC24_COPY;
  const uid = useId();
  const connMap = new Map(connections.map((c) => [c.channel as string, c]));
  const [selected, setSelected] = useState<ChannelKey>("crm");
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
                {channelBadges(key, connMap.get(key), executionHeld).map((b) => (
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
          <ChannelForm
            key={selected}
            channel={selected}
            conn={connMap.get(selected)}
            saveConnection={saveConnection ?? notConnected}
            disconnectConnection={disconnectConnection ?? notConnected}
          />
        )}
      </div>
    </section>
  );
}

function ChannelForm({
  channel,
  conn,
  saveConnection,
  disconnectConnection,
}: {
  channel: Exclude<ChannelKey, "tistory">;
  conn: ChannelConnectionView | undefined;
  saveConnection: Action;
  disconnectConnection: Action;
}) {
  const C = DEC24_COPY;
  const F = C.fields;
  const paid = C.channels[channel].paid;
  const connected = conn?.status === "connected" || conn?.status === "error";
  const [monthly, setMonthly] = useState<number>(conn?.monthlyBudgetWon ?? 0);
  const [perRun, setPerRun] = useState<number>(conn?.perRunLimitWon ?? 0);
  const problem = budgetProblem(paid, monthly, perRun);
  const id = (n: string) => `dc-${channel}-${n}`;
  const budgetErrId = id("budget-err");
  const num = (v: string) => {
    const n = Number(v.replace(/[^\d]/g, ""));
    return Number.isFinite(n) ? n : 0;
  };
  return (
    <>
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
            <label htmlFor={id("extid")}>{F.externalId}</label>
            <input id={id("extid")} disabled aria-describedby={id("extid-note")} placeholder="—" />
            <p id={id("extid-note")} className={styles.muted}>
              {C.pending.externalId}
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
          <div className={`${styles.field} ${s.dcWide}`}>
            <label htmlFor={id("key")}>{connected ? F.keyReplace : F.keyNew}</label>
            <input
              id={id("key")}
              name="secretKey"
              type="password"
              autoComplete="new-password"
              required={!connected}
              maxLength={500}
              aria-describedby={id("key-hint")}
            />
            <p id={id("key-hint")} className={styles.muted}>
              {F.keyHint}
            </p>
          </div>
          <fieldset className={`${s.dcFieldset} ${s.dcWide}`} disabled aria-describedby={id("scope-note")}>
            <legend>{F.scope}</legend>
            <label className={s.dcRadio}>
              <input type="radio" name="accessScopePreview" value="read_only" defaultChecked /> {F.scopeRead}
            </label>
            <label className={s.dcRadio}>
              <input type="radio" name="accessScopePreview" value="execute" /> {F.scopeExec}
            </label>
            <p id={id("scope-note")} className={s.dcPending}>
              {C.pending.scope}
            </p>
          </fieldset>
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
          <fieldset className={`${s.dcFieldset} ${s.dcWide}`} disabled aria-describedby={id("collect-note")}>
            <legend>{F.collect}</legend>
            <label className={s.dcRadio}>
              <input type="radio" name="metricsSchedulePreview" value="daily" /> {F.collectDaily}
            </label>
            <label className={s.dcRadio}>
              <input type="radio" name="metricsSchedulePreview" value="off" defaultChecked /> {F.collectOff}
            </label>
            <p id={id("collect-note")} className={s.dcPending}>
              {C.pending.collect}
            </p>
          </fieldset>
        </div>
      </ActionForm>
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
