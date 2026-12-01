"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { DOC_STATUS_LABELS, PROJECT_KIND_LABELS } from "@/features/client-progress/contract";
import type { ProgressLookupResult, ProgressProject } from "@/features/client-progress/server";
import { PROGRESS } from "./brand-copy";
import { cleanLookupInput, kstDate, orderProjects, refFromSearch, safeLink, stageSteps } from "./progress-model";
import s from "./nadaum.module.css";
import p from "./progress.module.css";

/** 서버 동작(src/app/(brand)/progress/actions.ts → Backend lookupProgressFromRequest) */
export type ProgressLookup = (refCode: string, last4: string) => Promise<ProgressLookupResult>;

type Status = { kind: "idle" } | { kind: "pending" } | { kind: "failed"; message: string } | { kind: "done"; result: Extract<ProgressLookupResult, { ok: true }> };

/**
 * 고객 진행 조회 폼과 결과(CLIENT-PROGRESS-FRONT-01).
 * - 접수번호·연락처 뒤 4자리를 화면에서 먼저 확인하고, 모양이 맞을 때만 서버에 묻는다.
 * - 실패 이유는 서버 문구를 그대로 보인다(서버가 틀린 이유를 구분하지 않음 → 화면도 구분하지 않음).
 * - 결과에는 고객 공개로 표시한 자료·소식만 온다(서버 계약). 파일 받기 링크는 P5(서명 링크) 뒤에 붙인다.
 */
export function ProgressView({ lookup }: { lookup?: ProgressLookup }) {
  const refInput = useRef<HTMLInputElement>(null);
  const [errors, setErrors] = useState<{ ref?: true; last4?: true }>({});
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const uid = useId();

  // 접수 완료 화면의 링크(/progress?ref=ND-…)로 왔으면 접수번호 칸이 비어 있을 때만 미리 채운다(정적 화면이라 브라우저에서)
  useEffect(() => {
    const r = refFromSearch(window.location.search);
    if (r && refInput.current && !refInput.current.value) refInput.current.value = r;
  }, []);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (status.kind === "pending") return;
    const fd = new FormData(e.currentTarget);
    const v = cleanLookupInput(String(fd.get("ref") ?? ""), String(fd.get("last4") ?? ""));
    setErrors(v.errors);
    if (v.errors.ref || v.errors.last4) {
      document.getElementById(v.errors.ref ? "pg-ref" : "pg-last4")?.focus();
      return;
    }
    if (!lookup) return;
    setStatus({ kind: "pending" });
    try {
      const r = await lookup(v.refCode, v.last4);
      setStatus(r.ok ? { kind: "done", result: r } : { kind: "failed", message: r.message });
    } catch {
      setStatus({ kind: "failed", message: "진행 상황을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." });
    }
  }

  const describe = (field: "ref" | "last4", hint?: string) => {
    const ids = [hint, errors[field] ? `pg-${field}-err` : undefined].filter(Boolean).join(" ");
    return { "aria-invalid": errors[field] ? true : undefined, "aria-describedby": ids || undefined };
  };

  return (
    <>
      <form className={`${s.contactBox} ${p.lookupBox}`} onSubmit={onSubmit} noValidate aria-label={PROGRESS.title}>
        <div className={p.lookupGrid}>
          <div className={s.field}>
            <label htmlFor="pg-ref">{PROGRESS.labels.ref}</label>
            <input
              id="pg-ref"
              name="ref"
              ref={refInput}
              className={s.input}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={40}
              placeholder={PROGRESS.placeholders.ref}
              {...describe("ref", `${uid}-ref-hint`)}
            />
            <p id={`${uid}-ref-hint`} className={p.hint}>
              {PROGRESS.hints.ref}
            </p>
            {errors.ref && (
              <p id="pg-ref-err" className={p.fieldError}>
                {PROGRESS.errors.ref}
              </p>
            )}
          </div>
          <div className={s.field}>
            <label htmlFor="pg-last4">{PROGRESS.labels.last4}</label>
            <input
              id="pg-last4"
              name="last4"
              className={s.input}
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              placeholder={PROGRESS.placeholders.last4}
              {...describe("last4")}
            />
            {errors.last4 && (
              <p id="pg-last4-err" className={p.fieldError}>
                {PROGRESS.errors.last4}
              </p>
            )}
          </div>
        </div>
        <div>
          <button type="submit" className={`${s.btn} ${s.btnPrimary}`} aria-disabled={status.kind === "pending" ? true : undefined}>
            {status.kind === "pending" ? PROGRESS.pending : PROGRESS.submit}
          </button>
        </div>
        {/* 안내 영역은 늘 두고 글만 바꾼다 */}
        <div role="status" aria-live="polite" aria-atomic="true">
          {status.kind === "failed" && <p className={s.statusError}>{status.message}</p>}
        </div>
      </form>

      {status.kind === "done" && <ProgressResult result={status.result} />}
    </>
  );
}

/** 조회 결과: 신청 머리말 + 작업(프로젝트)마다 카드 한 장 */
export function ProgressResult({ result }: { result: Extract<ProgressLookupResult, { ok: true }> }) {
  return (
    <section className={p.result} aria-labelledby="pg-result-title">
      <header className={p.resultHead}>
        <h2 id="pg-result-title" className={p.resultTitle}>
          {PROGRESS.resultTitle(result.companyName)}
        </h2>
        <p className={p.meta}>
          {PROGRESS.labels.ref} <strong>{result.refCode}</strong>
          {kstDate(result.receivedAt) && (
            <>
              {" · "}
              {PROGRESS.receivedAt} {kstDate(result.receivedAt)}
            </>
          )}
        </p>
      </header>
      {result.projects.length === 0 ? (
        <p className={s.statusPreview}>{PROGRESS.empty}</p>
      ) : (
        <div className={p.cards}>
          {orderProjects(result.projects).map((pr) => (
            <ProjectCard key={pr.id} project={pr} />
          ))}
        </div>
      )}
    </section>
  );
}

function ProjectCard({ project }: { project: ProgressProject }) {
  const titleId = `pg-proj-${project.id}`;
  const steps = stageSteps(project.stage, project.stageDates);
  const docs = project.items.filter((i) => i.kind === "required_doc");
  const others = project.items.filter((i) => i.kind !== "required_doc");
  const itemTitle = new Map(project.items.map((i) => [i.id, i.title]));
  return (
    <article className={p.card} aria-labelledby={titleId}>
      <div className={p.cardHead}>
        <span className={p.kind}>{PROJECT_KIND_LABELS[project.kind] ?? project.kind}</span>
        <h3 id={titleId} className={p.cardTitle}>
          {project.title}
        </h3>
        {project.stage === "stopped" && <span className={p.stopped}>{PROGRESS.stopped}</span>}
      </div>

      <ol className={p.steps} aria-label={PROGRESS.stepsLabel}>
        {steps.map((st) => (
          <li key={st.stage} className={`${p.step} ${p[st.state]}`} aria-current={st.state === "current" ? "step" : undefined} data-state={st.state}>
            <span className={p.stepLabel}>{st.label}</span>
            {st.date && <span className={p.stepDate}>{st.date}</span>}
          </li>
        ))}
      </ol>

      {project.updates.length > 0 && (
        <div className={p.block}>
          <h4 className={p.blockTitle}>{PROGRESS.updatesTitle}</h4>
          <ul className={p.list}>
            {project.updates.map((u) => (
              <li key={u.id} className={p.update}>
                <p className={p.updateHead}>
                  <strong>{u.title}</strong>
                  {kstDate(u.createdAt) && <span className={p.date}>{kstDate(u.createdAt)}</span>}
                </p>
                {u.body && <p className={p.body}>{u.body}</p>}
                {u.itemIds.some((id) => itemTitle.has(id)) && (
                  <p className={p.attached}>
                    {PROGRESS.attached}: {u.itemIds.flatMap((id) => (itemTitle.has(id) ? [itemTitle.get(id)] : [])).join(", ")}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {docs.length > 0 && (
        <div className={p.block}>
          <h4 className={p.blockTitle}>{PROGRESS.docsTitle}</h4>
          <ul className={p.list}>
            {docs.map((d) => (
              <li key={d.id} className={p.item}>
                <span>{d.title}</span>
                {d.docStatus && (
                  <span className={p.docStatus} data-doc-status={d.docStatus}>
                    {DOC_STATUS_LABELS[d.docStatus]}
                  </span>
                )}
                {d.description && <p className={p.body}>{d.description}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {others.length > 0 && (
        <div className={p.block}>
          <h4 className={p.blockTitle}>{PROGRESS.itemsTitle}</h4>
          <ul className={p.list}>
            {others.map((it) => {
              const href = safeLink(it.linkUrl);
              return (
                <li key={it.id} className={p.item}>
                  {href ? (
                    <a href={href} target="_blank" rel="noopener noreferrer" className={p.link}>
                      {it.title} <span className={p.sr}>{PROGRESS.newWindow}</span>
                    </a>
                  ) : (
                    <span>{it.title}</span>
                  )}
                  {it.hasFile && (
                    <span className={p.file}>
                      {PROGRESS.fileReady}: {it.fileName ?? it.title} {PROGRESS.fileLater}
                    </span>
                  )}
                  {it.description && <p className={p.body}>{it.description}</p>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </article>
  );
}
