"use client";

import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { SCOPE_KEYS, SCOPE_LABELS, type CaseScope } from "@/features/showcase/contract";
import type { CaseConsentRequest, ClientCaseFail, MyCaseConsent } from "@/features/showcase/server";
import c from "./case-consent.module.css";

type Loaded = { ok: true; textVersion: string; requests: CaseConsentRequest[]; consents: MyCaseConsent[] };
/** 서버 동작(src/app/(brand)/progress/actions.ts → Backend FLOW-B-IMPL-01 계약 함수) */
export type CaseConsentActions = {
  load: (refCode: string, last4: string) => Promise<Loaded | ClientCaseFail>;
  give: (refCode: string, last4: string, requestId: string, scope: CaseScope, textVersion: string) => Promise<{ ok: true } | ClientCaseFail>;
  withdraw: (refCode: string, last4: string, consentId: string) => Promise<{ ok: true } | ClientCaseFail>;
};

export const CONSENT_COPY = {
  alert: "결과물 공개 동의 요청이 도착했습니다. 완성된 프로젝트의 공개 모습을 미리 보시고, 원하시는 공개 범위만 골라 동의하거나 거절·철회하실 수 있습니다.",
  scopeLegend: "공개해도 되는 범위(요청받은 항목만, 빼기만 할 수 있습니다)",
  note: (v: string) => `동의한 내용(판 ${v})이 수정되면 기존 동의는 자동 무효 처리되며 다시 확인을 받습니다. 연락처·문의 원문은 절대 공개되지 않습니다.`,
  give: "선택한 범위로 공개 동의하기",
  preview: "공개될 모습 미리보기",
  myHead: "내 공개 동의",
  done: "동의 완료됨 · 관리자 확인 후 공개",
  published: "공개 중",
  withdraw: "공개 동의 철회 (즉시 비공개)",
  confirm: "철회하면 공개 중인 사례가 바로 내려가고 공개 사진이 지워집니다.",
  confirmYes: "철회하기",
  cancel: "취소",
  busy: "처리 중…",
  lost: "처리하지 못했습니다. 연결이 끊겼거나 로그인이 풀렸을 수 있습니다. 화면을 새로 고친 뒤 다시 시도해 주세요.",
} as const;

/** 요청받은 칸만 고객이 고를 수 있고, 요청 안 한 칸은 늘 false(늘리기 불가) */
export function clampScope(requested: CaseScope, picked: Partial<CaseScope>): CaseScope {
  return Object.fromEntries(SCOPE_KEYS.map((k) => [k, requested[k] === true && picked[k] === true])) as CaseScope;
}

/**
 * FLOW-B-FE-01 고객 /progress 결과물 공개 동의 카드(AGY 1안 화면 ④).
 * 조회를 마친 뒤에만 열리고, 열린 요청·내 동의가 없으면 아무것도 그리지 않는다. 못 읽어도 진행 조회 화면은 그대로 둔다.
 * 철회는 브라우저 확인창 대신 화면 안 두 단계(누르면 확인 줄이 나온다).
 */
export function CaseConsentSection({ refCode, last4, actions }: { refCode: string; last4: string; actions: CaseConsentActions }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  // 못 읽으면 카드를 그리지 않는다(잠금만 문구로 알림)
  const apply = useCallback((r: Loaded | ClientCaseFail) => {
    if (r.ok) setData(r);
    else if (r.reason === "rate_limited") setMsg(r.message);
  }, []);
  const reload = useCallback(async () => apply(await actions.load(refCode, last4)), [actions, refCode, last4, apply]);

  useEffect(() => {
    let live = true;
    actions.load(refCode, last4).then((r) => live && apply(r), () => undefined);
    return () => {
      live = false;
    };
  }, [actions, refCode, last4, apply]);

  // 실패하면 이유를 남긴다: 다시 읽어 카드가 모두 사라져도 보인다(QA-FLOWD-MY-01 O3)
  const run = async (act: () => Promise<{ ok: true } | ClientCaseFail>) => {
    try {
      const r = await act();
      setMsg(r.ok ? null : r.message);
      await reload();
    } catch {
      setMsg(CONSENT_COPY.lost);
    }
  };

  if (!data || (data.requests.length === 0 && data.consents.length === 0)) return msg ? <p className={c.msg} role="alert">{msg}</p> : null;

  return (
    <section className={c.wrap} aria-label="결과물 공개 동의">
      {data.requests.length > 0 && (
        <p className={c.alert} role="status">
          {CONSENT_COPY.alert}
        </p>
      )}
      {msg && (
        <p className={c.msg} role="alert">
          {msg}
        </p>
      )}
      {data.requests.map((q) => (
        <RequestCard
          key={q.id}
          request={q}
          textVersion={data.textVersion}
          onGive={(scope) => run(() => actions.give(refCode, last4, q.id, scope, data.textVersion))}
        />
      ))}
      {data.consents.length > 0 && (
        <div>
          <h3 className={c.title}>{CONSENT_COPY.myHead}</h3>
          <ul className={c.list}>
            {data.consents.map((k) => (
              <ConsentRow
                key={k.id}
                consent={k}
                onWithdraw={() => run(() => actions.withdraw(refCode, last4, k.id))}
              />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function RequestCard({ request, textVersion, onGive }: { request: CaseConsentRequest; textVersion: string; onGive: (s: CaseScope) => Promise<void> }) {
  const [picked, setPicked] = useState<CaseScope>(request.requestedScope);
  const [busy, setBusy] = useState(false);
  const keys = SCOPE_KEYS.filter((k) => request.requestedScope[k] === true);
  const pv = request.preview;
  return (
    <div className={c.card}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          await onGive(clampScope(request.requestedScope, picked));
          setBusy(false);
        }}
      >
        <h3 className={c.title}>{pv.title}</h3>
        <fieldset className={c.scope}>
          <legend>{CONSENT_COPY.scopeLegend}</legend>
          {keys.map((k) => (
            <label key={k} className={c.check}>
              <input type="checkbox" checked={picked[k]} onChange={(e) => setPicked((cur) => ({ ...cur, [k]: e.target.checked }))} />
              {SCOPE_LABELS[k]}
            </label>
          ))}
        </fieldset>
        <p className={c.note}>{CONSENT_COPY.note(textVersion)}</p>
        <div className={c.btns}>
          <button type="submit" className={c.primary} aria-disabled={busy || undefined}>
            {busy ? CONSENT_COPY.busy : CONSENT_COPY.give}
          </button>
        </div>
      </form>
      <div className={c.preview} aria-label={CONSENT_COPY.preview}>
        {pv.coverUrl && <Image src={pv.coverUrl} alt={pv.coverAlt || pv.title} width={1280} height={800} unoptimized />}
        <div className={c.previewBody}>
          <p className={c.previewHead}>{CONSENT_COPY.preview}</p>
          <p className={c.previewTitle}>{pv.title}</p>
          <p className={c.previewLine}>{pv.tagline}</p>
        </div>
      </div>
    </div>
  );
}

function ConsentRow({ consent, onWithdraw }: { consent: MyCaseConsent; onWithdraw: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <li className={c.item}>
      <span>
        <b>{consent.caseTitle}</b>{" "}
        <span className={c.done}>{consent.status === "published" ? CONSENT_COPY.published : CONSENT_COPY.done}</span>
      </span>
      {asking ? (
        <span className={c.btns} role="group" aria-label={CONSENT_COPY.confirm}>
          <span className={c.note}>{CONSENT_COPY.confirm}</span>
          <button
            type="button"
            className={c.danger}
            aria-disabled={busy || undefined}
            onClick={async () => {
              if (busy) return;
              setBusy(true);
              await onWithdraw();
              setBusy(false);
              setAsking(false);
            }}
          >
            {busy ? CONSENT_COPY.busy : CONSENT_COPY.confirmYes}
          </button>
          <button type="button" className={c.ghost} onClick={() => setAsking(false)}>
            {CONSENT_COPY.cancel}
          </button>
        </span>
      ) : (
        <button type="button" className={c.danger} onClick={() => setAsking(true)}>
          {CONSENT_COPY.withdraw}
        </button>
      )}
    </li>
  );
}
