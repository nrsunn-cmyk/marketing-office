"use client";

import { startTransition, useActionState, useId, useState, type FormEvent } from "react";
import { EMPTY_FORM_STATE, type FormState } from "../../_components/form-state";
import { useHydrated } from "../../_components/use-hydrated";
import pr from "./projects.module.css";

/** FLOW-C3 1안: 확인 체크를 해야 보내기 단추가 켜진다. 막혀 있으면 체크·단추를 그리지 않는다 */
export function ClientNoticeForm({
  projectId,
  phoneMasked,
  blocked,
  disabled = false,
  action,
}: {
  projectId: string;
  phoneMasked: string;
  blocked: string | null;
  /** 이용 종료 차단(NOTICE-WITHDRAWN-FE): 서버도 막지만 체크·단추를 꺼진 채로 보여 준다 */
  disabled?: boolean;
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
}) {
  const [state, formAction, pending] = useActionState(action, EMPTY_FORM_STATE);
  const [checked, setChecked] = useState(false);
  const hydrated = useHydrated();
  const id = useId();
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setChecked(false); // 확인은 한 번 보내기에만 쓴다(다시 보내려면 다시 체크)
    startTransition(() => formAction(fd));
  }
  return (
    <>
      {state.message && (
        <p className={state.ok ? pr.noticeOk : pr.noticeErr} role={state.ok ? "status" : "alert"}>
          {state.message}
          {state.ok ? "" : " 자동으로 다시 보내지 않습니다."}
        </p>
      )}
      {blocked ? (
        <p className={pr.noticeErr} role="alert">
          <strong>발송할 수 없습니다.</strong> {blocked}
        </p>
      ) : (
        <form onSubmit={submit} action={formAction} className={pr.noticeForm}>
          <input type="hidden" name="projectId" value={projectId} />
          <label className={pr.noticeCheck} htmlFor={`${id}-ok`}>
            <input id={`${id}-ok`} type="checkbox" checked={checked && !disabled} disabled={disabled} onChange={(e) => setChecked(e.target.checked)} />
            <span>
              <strong>[전송 전 확인]</strong> 수신 번호({phoneMasked})와 문자 내용, 건당 비용 발생(자동 재발송 없음)을 확인했습니다.
            </span>
          </label>
          <button type="submit" className={pr.noticeBtn} disabled={disabled || !checked || pending || !hydrated}>
            {pending ? "보내는 중…" : "고객에게 진행 문자 보내기 (수동 1회)"}
          </button>
        </form>
      )}
    </>
  );
}
