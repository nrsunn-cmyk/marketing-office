"use client";

import { startTransition, useActionState, useId, useState, type FormEvent } from "react";
import { EMPTY_FORM_STATE, type FormState } from "./form-state";
import m from "./my-portal.module.css";
import { useHydrated } from "./use-hydrated";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

/** AGY flow-d-client-delete 1안 문구(주인님 2026-12-12 확정). 보존 기간은 처리방침 확정 전이라 적지 않는다 */
export const DELETE_COPY = {
  title: "계정 관리 · 회원 탈퇴",
  lead: "더 이상 고객 포털 계정을 사용하지 않으실 때 직접 탈퇴할 수 있습니다.",
  open: "회원 탈퇴 열기",
  close: "탈퇴 영역 접기",
  warnTitle: "탈퇴 전 꼭 확인해 주세요 (되돌릴 수 없습니다)",
  warn: [
    "계정을 탈퇴하면 즉시 로그아웃되며 복구할 수 없습니다.",
    "기존 의뢰·의견·동의 기록은 삭제되지 않고 남습니다.",
    "포트폴리오 공개 동의는 탈퇴와 별개로 따로 철회해야 비공개로 전환됩니다.",
  ],
  email: "현재 로그인한 이메일 확인",
  password: "비밀번호 재확인 (10분 이내 본인 재인증)",
  confirm: "[필수] 탈퇴는 되돌릴 수 없으며, 의뢰·의견·동의 기록이 남고 공개 동의는 따로 철회해야 함을 확인했습니다.",
  submit: "고객 계정 영구 탈퇴하기",
  left: "고객 계정 탈퇴가 완료되었습니다.",
} as const;

/** /my 맨 아래 탈퇴 구역. 평소 접혀 있고, 서버 동작은 성공하면 /my/login?left=1 로 보낸다(808f922 계약) */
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
