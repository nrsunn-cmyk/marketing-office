"use client";

import { startTransition, useActionState, useId, useState, type FormEvent } from "react";
import { EMPTY_FORM_STATE, type FormState } from "./form-state";
import { DELETE_COPY } from "./my-delete-copy";
import m from "./my-portal.module.css";
import { useHydrated } from "./use-hydrated";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

/** /my 맨 아래 탈퇴 구역. 평소 접혀 있고, 서버 동작(clientWithdrawAction, a0d0557)은 성공하면 /my/login?left=1 로 보낸다 */
export function MyDeleteAccount({ action }: { action: Action }) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(action, EMPTY_FORM_STATE);
  const hydrated = useHydrated();
  const id = useId();
  const err = state.errors ?? {};
  // 오류가 나면 접지 못하게 펼쳐 둔다
  const shown = open || Object.keys(err).length > 0 || !!state.message;
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); // 오류 때 쓴 값을 남긴다
    const fd = new FormData(e.currentTarget);
    startTransition(() => formAction(fd));
  }
  const note = (k: string) =>
    err[k] && (
      <span id={`${id}-${k}-err`} className={m.err} role="alert">
        {err[k]}
      </span>
    );
  const described = (k: string) => (err[k] ? `${id}-${k}-err` : undefined);
  return (
    <section className={m.danger} aria-labelledby={`${id}-h`}>
      <div className={m.dangerHead}>
        <div>
          <h2 id={`${id}-h`} className={m.head}>
            {DELETE_COPY.title}
          </h2>
          <p className={m.muted}>{DELETE_COPY.lead}</p>
        </div>
        <button type="button" className={m.ghost} aria-expanded={shown} aria-controls={`${id}-body`} onClick={() => setOpen(!shown)}>
          {shown ? DELETE_COPY.close : DELETE_COPY.open}
        </button>
      </div>
      <div id={`${id}-body`} hidden={!shown} className={m.dangerBody}>
        <div className={m.dangerAlert}>
          <strong>{DELETE_COPY.warnTitle}</strong>
          <ul>
            {DELETE_COPY.warn.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
        <form action={formAction} onSubmit={submit} className={m.dangerForm} noValidate>
          <label className={m.label} htmlFor={`${id}-email`}>
            {DELETE_COPY.email}
          </label>
          <input id={`${id}-email`} name="email" type="email" autoComplete="email" required className={m.input} aria-invalid={!!err.email} aria-describedby={described("email")} />
          {note("email")}
          <label className={m.label} htmlFor={`${id}-pw`}>
            {DELETE_COPY.password}
          </label>
          <input id={`${id}-pw`} name="password" type="password" autoComplete="current-password" required className={m.input} aria-invalid={!!err.password} aria-describedby={described("password")} />
          {note("password")}
          <label className={m.check}>
            <input type="checkbox" name="confirm" value="on" aria-invalid={!!err.confirm} aria-describedby={described("confirm")} />
            <span>{DELETE_COPY.confirm}</span>
          </label>
          {note("confirm")}
          {state.message && (
            <p className={m.err} role="alert">
              {state.message}
            </p>
          )}
          <button type="submit" className={m.dangerBtn} disabled={pending || !hydrated}>
            {pending ? "처리 중…" : DELETE_COPY.submit}
          </button>
        </form>
      </div>
    </section>
  );
}
