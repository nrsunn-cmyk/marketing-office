"use client";

import { startTransition, useActionState, useEffect, useRef, type FormEvent, type ReactNode } from "react";
import { EMPTY_FORM_STATE, type FormState } from "./form-state";
import m from "./my-portal.module.css";
import { useHydrated } from "./use-hydrated";

/** /my 의 작은 폼 하나(ActionForm 과 같은 동작, 어두운 고객 화면 모양). 실패하면 쓴 글을 남기고 성공하면 비운다 */
export function MyForm({
  action,
  label,
  ariaLabel,
  tone = "primary",
  hidden,
  children,
}: {
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  label: string;
  /** 같은 이름의 단추가 여러 개일 때 무엇의 단추인지 */
  ariaLabel?: string;
  tone?: "primary" | "ghost";
  hidden: Record<string, string | number>;
  children?: ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, EMPTY_FORM_STATE);
  const hydrated = useHydrated();
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => formAction(fd));
  }
  return (
    <form ref={ref} action={formAction} onSubmit={submit} className={m.form}>
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {children}
      <button type="submit" className={tone === "primary" ? m.primary : m.ghost} disabled={pending || !hydrated} aria-label={ariaLabel}>
        {pending ? "처리 중…" : label}
      </button>
      {state.message && (
        <p className={state.ok ? m.ok : m.err} role={state.ok ? "status" : "alert"}>
          {state.message}
        </p>
      )}
    </form>
  );
}
