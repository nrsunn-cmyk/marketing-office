"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { DOC_STATUS_LABELS, PROJECT_KIND_LABELS, STAGE_LABELS } from "@/features/client-progress/contract";
import type { ProgressFileLinkResult, ProgressItem, ProgressLookupResult, ProgressProject } from "@/features/client-progress/server";
import { PROGRESS } from "./brand-copy";
import { CaseConsentSection, type CaseConsentActions } from "./case-consent";
import { cleanLookupInput, countProjects, kstDate, orderProjects, refFromSearch, safeLink, stageChip, stageSteps, stoppedTrail } from "./progress-model";
import { useHydrated } from "../use-hydrated";
import p from "./progress.module.css";

/** 서버 동작(src/app/(brand)/progress/actions.ts → Backend lookupProgressFromRequest) */
export type ProgressLookup = (refCode: string, last4: string) => Promise<ProgressLookupResult>;
/** 서버 동작(progressFileAction → Backend progressFileLinkFromRequest). 5분짜리 받기 링크 */
export type ProgressFileLink = (refCode: string, last4: string, itemId: string) => Promise<ProgressFileLinkResult>;
/** 결과 화면이 파일 하나를 받을 때 부르는 함수(조회에 쓴 접수번호·뒤 4자리를 안에 담고 있다) */
export type OpenFile = (itemId: string) => Promise<ProgressFileLinkResult>;

type FailReason = Extract<ProgressLookupResult, { ok: false }>["reason"];
type Status =
  | { kind: "idle" }
  | { kind: "pending" }
  | { kind: "failed"; reason: FailReason; message: string }
  | { kind: "done"; result: Extract<ProgressLookupResult, { ok: true }> };

/**
 * 고객 진행 조회(CLIENT-PROGRESS-FRONT-01) — 1안 글래스 타임라인 카드(주인님 2026-12-01 13:10 확정,
 * AGY Design/client-progress-20261201/CLIENT-PROGRESS-P3-HANDOFF.md 2절).
 * - 글래스 조회 카드: 제목·설명 + 접수번호·연락처 뒤 4자리·조회 단추 한 줄(휴대폰 한 칸씩) + 안내 두 줄
 * - 접수번호·뒤 4자리는 화면에서 먼저 모양만 보고, 맞을 때만 서버에 묻는다. 실패 문구는 서버 것 그대로(이유 구분 없음),
 *   잠금(rate_limited)만 노란 경고 상자로 구분한다.
 * - 결과: 신청 요약 바 + 결과물별 와이드 카드(진행 중 → 완료 → 진행 종료). 고객 공개로 표시한 자료·소식만 온다(서버 계약).
 */
export function ProgressView({ lookup, fileLink, consent }: { lookup?: ProgressLookup; fileLink?: ProgressFileLink; consent?: CaseConsentActions }) {
  const hydrated = useHydrated(); // 준비 전 제출은 브라우저가 값을 주소(GET)에 붙여 보낸다: 개인정보라 막는다(PRIVACY-PREHYDRATE-01)
  const refInput = useRef<HTMLInputElement>(null);
  const [errors, setErrors] = useState<{ ref?: true; last4?: true }>({});
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  // 결과를 받은 그 조회 값(파일 받기에 다시 쓴다). 입력칸을 고쳐도 지금 보이는 결과의 값은 바뀌지 않는다
  const [creds, setCreds] = useState<{ refCode: string; last4: string } | null>(null);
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
      setStatus(r.ok ? { kind: "done", result: r } : { kind: "failed", reason: r.reason, message: r.message });
      setCreds(r.ok ? { refCode: v.refCode, last4: v.last4 } : null);
    } catch {
      setStatus({ kind: "failed", reason: "error", message: "진행 상황을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." });
    }
  }

  const describe = (field: "ref" | "last4", hint?: string) => {
    const ids = [hint, errors[field] ? `pg-${field}-err` : undefined].filter(Boolean).join(" ");
    return { "aria-invalid": errors[field] ? true : undefined, "aria-describedby": ids || undefined };
  };
  const locked = status.kind === "failed" && status.reason === "rate_limited";

  return (
    <>
      <section className={p.lookupCard} aria-labelledby="pg-title">
        <div className={p.lookupHead}>
          <span className={p.kicker}>{PROGRESS.eyebrow}</span>
          <h1 id="pg-title" className={p.title}>
            {PROGRESS.title}
          </h1>
          <p className={p.desc}>{PROGRESS.desc}</p>
        </div>
        <form className={p.lookupForm} onSubmit={onSubmit} noValidate aria-label={PROGRESS.title}>
          <div className={p.field}>
            <label htmlFor="pg-ref">{PROGRESS.labels.ref}</label>
            <input
              id="pg-ref"
              name="ref"
              ref={refInput}
              className={p.input}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={40}
              placeholder={PROGRESS.placeholders.ref}
              {...describe("ref", `${uid}-ref-hint`)}
            />
            {errors.ref && (
              <p id="pg-ref-err" className={p.fieldError}>
                {PROGRESS.errors.ref}
              </p>
            )}
          </div>
          <div className={p.field}>
            <label htmlFor="pg-last4">{PROGRESS.labels.last4}</label>
            <input
              id="pg-last4"
              name="last4"
              className={p.input}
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
          <div className={p.actionCell}>
            <button type="submit" className={p.submit} disabled={!hydrated} aria-disabled={status.kind === "pending" ? true : undefined}>
              {status.kind === "pending" ? PROGRESS.pending : PROGRESS.submit}
            </button>
          </div>
        </form>
        <ul className={p.hints}>
          <li id={`${uid}-ref-hint`}>{PROGRESS.hints.ref}</li>
          <li>{PROGRESS.lockHint}</li>
        </ul>
      </section>

      {/* 안내 영역은 늘 두고 글만 바꾼다(실패: 오류 상자, 잠금: 경고 상자) */}
      <div role="status" aria-live="polite" aria-atomic="true">
        {status.kind === "failed" && (
          <div className={`${p.alert} ${locked ? p.alertLocked : p.alertError}`} data-reason={status.reason}>
            <span className={p.alertIco} aria-hidden="true">
              !
            </span>
            <p>{status.message}</p>
          </div>
        )}
      </div>

      {status.kind === "done" && <ProgressResult result={status.result} openFile={fileLink && creds ? (id) => fileLink(creds.refCode, creds.last4, id) : undefined} />}
      {/* FLOW-B-FE-01: 조회를 마친 뒤 결과물 공개 동의 요청·내 동의(없으면 그리지 않음) */}
      {status.kind === "done" && consent && creds && <CaseConsentSection key={`${creds.refCode}|${creds.last4}`} refCode={creds.refCode} last4={creds.last4} actions={consent} />}
    </>
  );
}

/** 조회 결과: 신청 요약 바 + 결과물별 와이드 카드(진행 중 → 완료 → 진행 종료) */
export function ProgressResult({ result, openFile }: { result: Extract<ProgressLookupResult, { ok: true }>; openFile?: OpenFile }) {
  const c = countProjects(result.projects);
  const received = kstDate(result.receivedAt);
  const C = PROGRESS.counts;
  return (
    <section className={p.result} aria-labelledby="pg-result-title">
      <div className={p.summary}>
        <div className={p.summaryLeft}>
          <h2 id="pg-result-title" className={p.resultTitle}>
            {PROGRESS.resultTitle(result.companyName)}
          </h2>
          <span className={p.ref}>
            <span className={p.sr}>{PROGRESS.labels.ref} </span>
            {result.refCode}
          </span>
          {received && (
            <span className={p.meta}>
              {PROGRESS.receivedAt} {received}
            </span>
          )}
        </div>
        <p className={p.counts}>
          <span>
            {C.total} <b>{`${c.total}${C.unit}`}</b>
          </span>
          <span aria-hidden="true"> · </span>
          <span>
            {C.active} <b className={p.countActive}>{c.active}</b>
          </span>
          <span aria-hidden="true"> · </span>
          <span>
            {C.completed} <b className={p.countDone}>{c.completed}</b>
          </span>
          <span aria-hidden="true"> · </span>
          <span>
            {C.stopped} <b className={p.countStopped}>{c.stopped}</b>
          </span>
        </p>
      </div>
      {result.projects.length === 0 ? (
        <p className={p.empty}>{PROGRESS.empty}</p>
      ) : (
        <div className={p.cards}>
          {orderProjects(result.projects).map((pr) => (
            <ProjectCard key={pr.id} project={pr} openFile={openFile} />
          ))}
        </div>
      )}
    </section>
  );
}

function ProjectCard({ project, openFile }: { project: ProgressProject; openFile?: OpenFile }) {
  const titleId = `pg-proj-${project.id}`;
  const stopped = project.stage === "stopped";
  const chip = stageChip(project.stage);
  const updated = kstDate(project.stageChangedAt);
  return (
    <article className={`${p.card} ${stopped ? p.cardStopped : ""}`} aria-labelledby={titleId} data-stage={project.stage}>
      <div className={p.cardHead}>
        <div className={p.cardTitleWrap}>
          <div className={p.badges}>
            <span className={`${p.chip} ${p.chipKind}`}>{PROJECT_KIND_LABELS[project.kind] ?? project.kind}</span>
            <span className={`${p.chip} ${p[`chip_${chip.tone}`]}`}>{chip.label}</span>
          </div>
          <h3 id={titleId} className={p.cardTitle}>
            {project.title}
          </h3>
        </div>
        {updated && (
          <span className={p.meta}>
            {PROGRESS.lastUpdated} {updated}
          </span>
        )}
      </div>

      {stopped ? (
        <p className={p.stoppedTrail}>{stoppedTrail(project.stageDates)}</p>
      ) : (
        <>
          <ol className={p.stepper} aria-label={PROGRESS.stepsLabel}>
            {stageSteps(project.stage, project.stageDates).map((st, i) => (
              <li key={st.stage} className={`${p.step} ${p[st.state]}`} aria-current={st.state === "current" ? "step" : undefined} data-state={st.state}>
                <span className={p.stepTop}>
                  <span className={p.stepNum} aria-hidden="true">
                    {st.state === "done" ? "✓" : i + 1}
                  </span>
                  <span className={p.stepName}>{st.label}</span>
                </span>
                <span className={p.stepDate}>{st.date ?? PROGRESS.stepsEmptyDate}</span>
              </li>
            ))}
          </ol>
          <DetailGrid project={project} openFile={openFile} />
        </>
      )}
    </article>
  );
}

/** 카드 아래 두 칸: 왼쪽 작업 소식(공개 중간 결과·붙인 자료), 오른쪽 보내 주실 자료(필요 문서 상태)·자료 */
function DetailGrid({ project, openFile }: { project: ProgressProject; openFile?: OpenFile }) {
  const byId = new Map(project.items.map((i) => [i.id, i]));
  const docs = project.items.filter((i) => i.kind === "required_doc");
  const others = project.items.filter((i) => i.kind !== "required_doc");
  return (
    <div className={p.detailGrid}>
      <div className={p.panel}>
        <h4 className={p.panelTitle}>
          <span>{PROGRESS.updatesTitle}</span>
          <span className={p.panelCount}>{`${project.updates.length}${PROGRESS.counts.unit}`}</span>
        </h4>
        {project.updates.length === 0 ? (
          <p className={p.panelEmpty}>{PROGRESS.updatesEmpty}</p>
        ) : (
          <ul className={p.list}>
            {project.updates.map((u) => {
              const attached = u.itemIds.flatMap((id) => {
                const it = byId.get(id);
                return it ? [it] : [];
              });
              return (
                <li key={u.id} className={p.update}>
                  <div className={p.updateTop}>
                    <span className={`${p.chip} ${p.chipKind}`}>{STAGE_LABELS[u.stage]}</span>
                    {kstDate(u.createdAt) && <span className={p.date}>{kstDate(u.createdAt)}</span>}
                  </div>
                  <p className={p.updateTitle}>{u.title}</p>
                  {u.body && <p className={p.body}>{u.body}</p>}
                  {attached.length > 0 && (
                    <div className={p.attachRow} aria-label={PROGRESS.attached}>
                      {attached.map((it) => (
                        <ItemLink key={it.id} item={it} openFile={openFile} />
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className={p.panel}>
        <h4 className={p.panelTitle}>
          <span>{PROGRESS.docsTitle}</span>
          <span className={p.panelCount}>{`${docs.length}${PROGRESS.counts.unit}`}</span>
        </h4>
        {docs.length === 0 ? (
          <p className={p.panelEmpty}>{PROGRESS.docsEmpty}</p>
        ) : (
          <ul className={p.list}>
            {docs.map((d) => (
              <li key={d.id} className={p.docRow}>
                <span className={p.docInfo}>
                  <strong>{d.title}</strong>
                  {d.description && <small>{d.description}</small>}
                </span>
                {d.docStatus && (
                  <span className={`${p.chip} ${p[`doc_${d.docStatus}`]}`} data-doc-status={d.docStatus}>
                    {DOC_STATUS_LABELS[d.docStatus]}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {others.length > 0 && (
          <>
            <h4 className={`${p.panelTitle} ${p.panelTitleSub}`}>
              <span>{PROGRESS.itemsTitle}</span>
              <span className={p.panelCount}>{`${others.length}${PROGRESS.counts.unit}`}</span>
            </h4>
            <ul className={p.list}>
              {others.map((it) => (
                <li key={it.id} className={p.docRow}>
                  <span className={p.docInfo}>
                    <ItemLink item={it} openFile={openFile} />
                    {it.description && <small>{it.description}</small>}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

/** 자료 하나: 링크면 새 창 「↗ 제목」, 파일이면 받기 단추, 둘 다 없으면 제목만 */
function ItemLink({ item, openFile }: { item: ProgressItem; openFile?: OpenFile }) {
  if (item.hasFile) return <FileButton item={item} openFile={openFile} />;
  const href = safeLink(item.linkUrl);
  if (!href) return <span className={p.itemText}>{item.title}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={p.attach}>
      <span aria-hidden="true">↗ </span>
      {item.title} <span className={p.sr}>{PROGRESS.newWindow}</span>
    </a>
  );
}

/**
 * 자료 파일 받기(P5). 누를 때마다 서버에서 5분짜리 받기 링크를 받아 바로 연다(파일 이름은 서버가 붙인다).
 * 실패하면 그 자료 아래에 서버 문구를 보인다. 받기 함수가 없으면(미리보기 등) 이름과 준비 중 안내만.
 */
function FileButton({ item, openFile }: { item: ProgressItem; openFile?: OpenFile }) {
  const [state, setState] = useState<{ kind: "idle" } | { kind: "pending" } | { kind: "failed"; message: string }>({ kind: "idle" });
  const name = item.fileName ?? item.title;
  if (!openFile) {
    return (
      <span className={p.itemText}>
        {PROGRESS.fileReady}: {name} {PROGRESS.fileLater}
      </span>
    );
  }
  async function onClick() {
    if (!openFile || state.kind === "pending") return;
    setState({ kind: "pending" });
    try {
      const r = await openFile(item.id);
      if (r.ok) {
        setState({ kind: "idle" });
        window.location.assign(r.url);
      } else setState({ kind: "failed", message: r.message });
    } catch {
      setState({ kind: "failed", message: PROGRESS.downloadFailed });
    }
  }
  const errId = `pg-file-err-${item.id}`;
  return (
    <span className={p.fileWrap}>
      <button
        type="button"
        className={p.attach}
        onClick={onClick}
        aria-disabled={state.kind === "pending" ? true : undefined}
        aria-describedby={state.kind === "failed" ? errId : undefined}
        data-file-item={item.id}
      >
        {state.kind === "pending" ? PROGRESS.downloading : `${PROGRESS.download}: ${name}`}
      </button>
      {state.kind === "failed" && (
        <span id={errId} role="alert" className={p.fieldError}>
          {state.message}
        </span>
      )}
    </span>
  );
}
