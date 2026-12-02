"use client";

import { startTransition, useActionState, useId, useState, type FormEvent, type ReactNode } from "react";
import { EMPTY_FORM_STATE, type FormState } from "../_components/form-state";
import { useHydrated } from "../_components/use-hydrated";
import ad from "./admin.module.css";

/**
 * ADM-B2-PURGE-01 AGY 1안(ADM-B2-DELETE-CONCEPT1-HANDOFF 3절): 접힌 인라인 위험 구역 2단계.
 * - 펼치면 영향 범위 3칸 → (계정) 보관용 내보내기 → 사유·확인 문구·체크박스 → 최종 단추.
 * - 최종 단추 4조건: ① 선행 조건(30일·숨김) ② 사유 ③ 확인 문구 정확 일치 ④ 체크박스 전부. 서버가 같은 검사를 다시 한다.
 * - 자바스크립트가 붙기 전에는 단추를 막는다(hydration 전 폼 전송 방지). 실패 사유는 role=alert, 입력은 남긴다.
 */
export interface DangerCell {
  label: string;
  value: string;
  sub?: string;
}
export interface DangerCheck {
  name: string;
  label: string;
  /** 미리 충족(예: 거래 기록 0건) — 체크박스 대신 안내 문장을 보인다 */
  autoNote?: string;
}

export function confirmMatches(input: string, expected: string, caseInsensitive: boolean): boolean {
  const a = input.trim();
  const b = expected.trim();
  return a !== "" && (caseInsensitive ? a.toLowerCase() === b.toLowerCase() : a === b);
}

export function DangerZone({
  summary,
  blocker,
  cells,
  exportSlot,
  confirmLabel,
  confirmExpected,
  confirmCaseInsensitive = false,
  checks,
  submitLabel,
  pendingLabel = "삭제하는 중…",
  reasonMax,
  hidden,
  action,
}: {
  summary: string;
  /** 선행 조건이 안 맞으면 그 이유(경고 배지). null 이면 충족 */
  blocker: string | null;
  cells: DangerCell[];
  exportSlot?: ReactNode;
  confirmLabel: string;
  confirmExpected: string;
  confirmCaseInsensitive?: boolean;
  checks: DangerCheck[];
  submitLabel: string;
  pendingLabel?: string;
  reasonMax: number;
  hidden: Record<string, string>;
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
}) {
  const [state, formAction, pending] = useActionState(action, EMPTY_FORM_STATE);
  const hydrated = useHydrated();
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState("");
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const uid = useId();
  const locked = blocker !== null;
  const ready =
    !locked &&
    reason.trim() !== "" &&
    confirmMatches(confirm, confirmExpected, confirmCaseInsensitive) &&
    checks.every((c) => c.autoNote || checked[c.name]);

  function submit(event: FormEvent<HTMLFormElement>) {
    // React 19 의 <form action> 자동 비우기를 피해 실패 때 적은 값을 남긴다
    event.preventDefault();
    if (!ready || pending) return;
    startTransition(() => formAction(new FormData(event.currentTarget)));
  }

  return (
    <details className={ad.dangerZone}>
      <summary className={ad.dangerSummary}>{summary}</summary>
      <div className={ad.dangerBody}>
        {/* 실행 성공 뒤에는 화면이 새로 그려져 「이미 영구 삭제한 계정」 잠금이 생긴다. 성공 안내 하나만 보이게 배지를 숨긴다(Tester QA-ADM-B2-PURGE-01 관찰 1) */}
        {state.ok ? null : (
          <p className={locked ? ad.badgeWait : ad.badgeReady} role="status">
            {locked ? blocker : "선행 조건 충족 · 아래 항목을 모두 채우면 실행할 수 있습니다."}
          </p>
        )}
        <dl className={ad.dangerCells}>
          {cells.map((c) => (
            <div key={c.label} className={ad.dangerCell}>
              <dt>{c.label}</dt>
              <dd>
                <strong>{c.value}</strong>
                {c.sub ? <span className={ad.subLine}>{c.sub}</span> : null}
              </dd>
            </div>
          ))}
        </dl>
        {exportSlot}
        {state.ok && state.message ? (
          <p className={ad.dangerDone} role="status">
            {state.message}
          </p>
        ) : (
          <form onSubmit={submit} action={formAction} noValidate className={ad.dangerForm}>
            {Object.entries(hidden).map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
            <div className={ad.dangerField}>
              <label htmlFor={`${uid}-reason`}>삭제 사유(감사 기록에 남습니다, {reasonMax}자 이하)</label>
              <input
                id={`${uid}-reason`}
                name="reason"
                type="text"
                autoComplete="off"
                maxLength={reasonMax}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                disabled={locked || pending}
              />
            </div>
            <div className={ad.dangerField}>
              <label htmlFor={`${uid}-confirm`}>{confirmLabel}</label>
              <input
                id={`${uid}-confirm`}
                name="confirm"
                type="text"
                autoComplete="off"
                spellCheck={false}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                disabled={locked || pending}
              />
            </div>
            {checks.map((c) =>
              c.autoNote ? (
                <p key={c.name} className={ad.subLine}>
                  <input type="hidden" name={c.name} value="on" />
                  {c.autoNote}
                </p>
              ) : (
                <label key={c.name} className={ad.dangerCheck}>
                  <input
                    type="checkbox"
                    name={c.name}
                    checked={!!checked[c.name]}
                    onChange={(e) => setChecked((v) => ({ ...v, [c.name]: e.target.checked }))}
                    disabled={locked || pending}
                  />
                  <span>{c.label}</span>
                </label>
              ),
            )}
            {state.message && !state.ok ? (
              <p className={ad.deleteError} role="alert">
                {state.message}
              </p>
            ) : null}
            <button type="submit" className={ad.dangerSolid} disabled={!hydrated || !ready || pending}>
              {pending ? pendingLabel : submitLabel}
            </button>
          </form>
        )}
      </div>
    </details>
  );
}
