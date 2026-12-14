import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getInquiryConversion } from "@/features/admin/inquiry-convert";
import { getRequestProject, type ProjectItem, type ProjectUpdate, type RequestProjectDetail } from "@/features/admin/request-projects";
import {
  DOC_STATUS_LABELS,
  DOC_STATUSES,
  isItemKind,
  ITEM_KIND_LABELS,
  ITEM_KINDS,
  LIMITS,
  nextStage,
  PROJECT_KIND_LABELS,
  PROJECT_KINDS,
  STAGE_LABELS,
  STAGES,
  type ItemKind,
  type Stage,
} from "@/features/client-progress/contract";
import { ActionForm } from "../../../_components/action-form";
import { AppNav } from "../../../_components/app-nav";
import styles from "../../../ui.module.css";
import { HIDDEN_PURGE_CONFIRM, PURGE_REASON_MAX } from "@/features/admin/purge";
import { purgeHiddenItemAction } from "../../accounts/actions";
import { AdminHeader, adminMetadata, formatBytes, kstDateTime, requireAdminOr404 } from "../../admin-parts";
import { DangerZone } from "../../danger-zone";
import {
  adminFileUrlAction,
  beginUploadAction,
  finishUploadAction,
  hideRecordAction,
  removeFileAction,
  saveItemAction,
  saveProjectAction,
  saveUpdateAction,
  setStageAction,
  unhideRecordAction,
} from "../actions";
import { ClientNoticeCard } from "../client-notice-card";
import { ItemFileControls } from "../item-file";
import { projectsHref, StageBadge, StageStepper } from "../project-parts";
import pr from "../projects.module.css";
import { workLinkOf } from "../work-link";

export const generateMetadata = () => adminMetadata("의뢰 진행 관리");

const NOTICE = "여기서 바꾼 단계와 「고객에게 보이기」로 표시한 자료·기록은 고객 진행 조회 화면에 그대로 보입니다. 내부 메모·내부용 자료는 고객에게 보이지 않습니다.";

/** CLIENT-PROGRESS-01 프로젝트별 관리(AGY 1안 「글래스 커맨드 스플릿」): 헤더 카드 + 좌(중간 결과·자료함) / 우(단계·내부 메모·이력·정보) */
export default function AdminProjectPage({ params, searchParams }: PageProps<"/admin/projects/[id]">) {
  return (
    <>
      <AppNav adminConsole />
      <main className={`${styles.page} ${styles.wide} ${styles.touchPage}`}>
        <Suspense
          fallback={
            <p className={styles.muted} role="status">
              불러오는 중…
            </p>
          }
        >
          <Body params={params} searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

type View = { tab: ItemKind | null; hidden: boolean };
function viewHref(id: string, v: View, anchor = ""): string {
  const p = new URLSearchParams();
  if (v.tab) p.set("tab", v.tab);
  if (v.hidden) p.set("hidden", "1");
  const s = p.toString();
  return `/admin/projects/${id}${s ? `?${s}` : ""}${anchor}`;
}

/** 진행 종료 전 마지막 단계(재개할 때 돌아갈 곳). 없으면 신청 접수 */
function resumeStage(p: RequestProjectDetail): Stage {
  for (let i = p.stageLog.length - 1; i >= 0; i--) {
    const l = p.stageLog[i]!;
    if (l.toStage === "stopped" && l.fromStage && l.fromStage !== "stopped") return l.fromStage;
  }
  return "received";
}

/** 단계마다 마지막으로 들어간 때 */
function stageDates(p: RequestProjectDetail): Partial<Record<Stage, string>> {
  const out: Partial<Record<Stage, string>> = {};
  for (const l of p.stageLog) out[l.toStage] = l.changedAt;
  return out;
}

async function Body({ params, searchParams }: { params: PageProps<"/admin/projects/[id]">["params"]; searchParams: PageProps<"/admin/projects/[id]">["searchParams"] }) {
  await requireAdminOr404();
  const { id } = await params;
  const sp = await searchParams;
  const view: View = { tab: isItemKind(sp.tab) ? sp.tab : null, hidden: sp.hidden === "1" };
  const r = await getRequestProject(id, { includeHidden: view.hidden });
  if (!r.ok && r.code === "NOT_FOUND") notFound();
  if (!r.ok) {
    return (
      <p className={styles.error} role="alert">
        {r.message}
      </p>
    );
  }
  const p = r.data;
  return (
    <div className={pr.surface}>
      <AdminHeader current="/admin/projects" title="의뢰 진행 상세" lead={`${p.refCode} · ${p.companyName} · ${PROJECT_KIND_LABELS[p.kind]}`} notice={NOTICE} />
      <Suspense fallback={null}>
        <WorkLinkBar inquiryId={p.inquiryId} />
      </Suspense>
      <HeroCard p={p} />
      <div className={pr.split}>
        <div>
          <UpdatesCard p={p} view={view} />
          <ItemsCard p={p} view={view} />
        </div>
        <div>
          <StageCard p={p} />
          <Suspense fallback={null}>
            <ClientNoticeCard projectId={p.id} />
          </Suspense>
          <ProjectCard p={p} />
        </div>
      </div>
    </div>
  );
}

/** 업무실 제작 작업으로 가는 다리. 못 읽으면 아무것도 안 보인다(상세 화면은 그대로) */
async function WorkLinkBar({ inquiryId }: { inquiryId: string }) {
  const link = workLinkOf(await getInquiryConversion(inquiryId), inquiryId);
  if (!link) return null;
  return link.kind === "open" ? (
    <p className={pr.workLink}>
      <Link href={link.href} className={pr.btn}>
        이 의뢰의 제작 작업 열기 ↗
      </Link>
    </p>
  ) : (
    <p className={`${pr.workLink} ${styles.muted}`}>
      아직 업무실로 옮기지 않은 의뢰입니다. <Link href={link.href}>상담 신청에서 업무실로 옮기기</Link>
    </p>
  );
}

function StageForm({ p, to, label, danger = false }: { p: RequestProjectDetail; to: Stage; label: string; danger?: boolean }) {
  return (
    <ActionForm action={setStageAction} submitLabel={label} variant={danger ? "secondary" : "primary"}>
      <input type="hidden" name="id" value={p.id} />
      <input type="hidden" name="revision" value={p.revision} />
      <input type="hidden" name="stage" value={to} />
    </ActionForm>
  );
}

function HeroCard({ p }: { p: RequestProjectDetail }) {
  const next = nextStage(p.stage);
  return (
    <section className={pr.heroCard} aria-labelledby="pj-hero">
      <div className={pr.heroTop}>
        <Link href={projectsHref({})} className={pr.btn}>
          ← 목록으로
        </Link>
        <p className={pr.rowLine}>
          <span className={pr.badge}>{PROJECT_KIND_LABELS[p.kind]}</span>
          <StageBadge stage={p.stage} />
          <Link className={pr.ref} href={projectsHref({ inquiry: p.inquiryId })}>
            {p.refCode}
          </Link>
          <span className={pr.meta}>rev.{p.revision}</span>
        </p>
      </div>
      <h2 id="pj-hero" className={pr.heroTitle}>
        {p.title}
      </h2>
      <p className={pr.meta}>
        {p.companyName} · <Link className={pr.touchLink} href={`/admin/inquiries?id=${p.inquiryId}`}>상담 신청 보기</Link>
      </p>
      <div className={pr.actions}>
        {next ? <StageForm p={p} to={next} label={`다음 단계로 → ${STAGE_LABELS[next]}`} /> : null}
        {p.stage === "stopped" ? <StageForm p={p} to={resumeStage(p)} label={`진행 재개 → ${STAGE_LABELS[resumeStage(p)]}`} /> : <StageForm p={p} to="stopped" label="진행 종료" danger />}
      </div>
      <StageStepper stage={p.stage} stageDates={stageDates(p)} />
    </section>
  );
}

// ── 좌측 ① 중간 결과 기록 ──
function UpdateFields({ p, up, prefix }: { p: RequestProjectDetail; up?: ProjectUpdate; prefix: string }) {
  const stageDefault = up?.stage ?? (p.stage === "stopped" ? "received" : p.stage);
  const attachable = p.items.filter((i) => !i.hidden);
  return (
    <>
      <div className={pr.inline}>
        <div className={styles.field}>
          <label htmlFor={`${prefix}-stage`}>단계</label>
          <select id={`${prefix}-stage`} name="stage" defaultValue={stageDefault}>
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label htmlFor={`${prefix}-title`}>제목</label>
          <input id={`${prefix}-title`} name="title" required maxLength={LIMITS.updateTitle} defaultValue={up?.title ?? ""} />
        </div>
      </div>
      <div className={styles.field}>
        <label htmlFor={`${prefix}-body`}>설명</label>
        <textarea id={`${prefix}-body`} name="body" rows={3} maxLength={LIMITS.updateBody} defaultValue={up?.body ?? ""} />
      </div>
      {attachable.length > 0 ? (
        <fieldset>
          <legend>자료함에서 붙이기(고객에게는 「고객에게 보이기」 자료만 보임)</legend>
          <ul className={pr.checkList}>
            {attachable.map((it) => (
              <li key={it.id}>
                <label>
                  <input type="checkbox" name="itemIds" value={it.id} defaultChecked={up?.itemIds.includes(it.id) ?? false} /> {it.title}
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      ) : null}
      <label>
        <input type="checkbox" name="clientVisible" defaultChecked={up?.clientVisible ?? false} /> 고객에게 보이기
      </label>
    </>
  );
}

function HideToggle({ p, type, id, revision, hidden }: { p: RequestProjectDetail; type: "item" | "update"; id: string; revision: number; hidden: boolean }) {
  return (
    <ActionForm action={hidden ? unhideRecordAction : hideRecordAction} submitLabel={hidden ? "숨김 해제" : "숨기기"} variant="secondary">
      <input type="hidden" name="projectId" value={p.id} />
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="revision" value={revision} />
    </ActionForm>
  );
}

function VisibleBadge({ on, hidden }: { on: boolean; hidden?: boolean }) {
  if (hidden) return <span className={pr.badgeStopped}>숨김</span>;
  return on ? <span className={pr.badgeOk}>고객 공개</span> : <span className={pr.badgeStopped}>내부 전용</span>;
}

function UpdatesCard({ p, view }: { p: RequestProjectDetail; view: View }) {
  const title = (id: string) => p.items.find((i) => i.id === id)?.title ?? "";
  return (
    <section className={pr.card} aria-labelledby="pj-updates" id="updates">
      <h2 id="pj-updates">중간 결과 기록 {p.updates.filter((u) => !u.hidden).length}건</h2>
      <details className={pr.panel} open={p.updates.length === 0}>
        <summary>+ 중간 결과 등록</summary>
        <ActionForm action={saveUpdateAction} submitLabel="중간 결과 등록">
          <input type="hidden" name="projectId" value={p.id} />
          <UpdateFields p={p} prefix="up-new" />
        </ActionForm>
      </details>
      {p.updates.map((up) => (
        <details key={up.id} className={pr.panel}>
          <summary>
            <span className={pr.badge}>{STAGE_LABELS[up.stage]}</span>
            <span>{up.title}</span>
            <VisibleBadge on={up.clientVisible} hidden={up.hidden} />
            <span className={pr.meta}>
              {kstDateTime(up.createdAt)} · rev.{up.revision}
            </span>
          </summary>
          {up.body ? <p className={styles.pre}>{up.body}</p> : null}
          {up.itemIds.length ? <p className={pr.meta}>붙인 자료: {up.itemIds.map(title).join(", ")}</p> : null}
          {up.hidden ? null : (
            <ActionForm action={saveUpdateAction} submitLabel="수정 저장" variant="secondary">
              <input type="hidden" name="projectId" value={p.id} />
              <input type="hidden" name="updateId" value={up.id} />
              <input type="hidden" name="revision" value={up.revision} />
              <UpdateFields p={p} up={up} prefix={`up-${up.id}`} />
            </ActionForm>
          )}
          <HideToggle p={p} type="update" id={up.id} revision={up.revision} hidden={up.hidden} />
        </details>
      ))}
      {p.hiddenUpdates > 0 || view.hidden ? (
        <p>
          <Link href={viewHref(p.id, { ...view, hidden: !view.hidden }, "#updates")} className={pr.btn}>
            {view.hidden ? "숨긴 것 감추기" : `숨긴 기록 ${p.hiddenUpdates}건 보기`}
          </Link>
        </p>
      ) : null}
    </section>
  );
}

// ── 좌측 ② 프로젝트 자료함 ──
function ItemFields({ it, prefix }: { it?: ProjectItem; prefix: string }) {
  return (
    <>
      <div className={pr.inline}>
        <div className={styles.field}>
          <label htmlFor={`${prefix}-kind`}>종류</label>
          <select id={`${prefix}-kind`} name="kind" defaultValue={it?.kind ?? "required_doc"}>
            {ITEM_KINDS.map((k) => (
              <option key={k} value={k}>
                {ITEM_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label htmlFor={`${prefix}-title`}>이름</label>
          <input id={`${prefix}-title`} name="title" required maxLength={LIMITS.itemTitle} defaultValue={it?.title ?? ""} />
        </div>
      </div>
      <div className={pr.inline}>
        <div className={styles.field}>
          <label htmlFor={`${prefix}-stage`}>단계</label>
          <select id={`${prefix}-stage`} name="stage" defaultValue={it?.stage ?? ""}>
            <option value="">정하지 않음</option>
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label htmlFor={`${prefix}-doc`}>필요 문서 상태</label>
          <select id={`${prefix}-doc`} name="docStatus" defaultValue={it?.docStatus ?? "requested"}>
            {DOC_STATUSES.map((d) => (
              <option key={d} value={d}>
                {DOC_STATUS_LABELS[d]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className={styles.field}>
        <label htmlFor={`${prefix}-link`}>링크(https://…, 파일 대신 쓸 때)</label>
        <input id={`${prefix}-link`} name="linkUrl" type="url" maxLength={LIMITS.linkUrl} defaultValue={it?.linkUrl ?? ""} />
      </div>
      <div className={styles.field}>
        <label htmlFor={`${prefix}-desc`}>설명</label>
        <textarea id={`${prefix}-desc`} name="description" rows={2} maxLength={LIMITS.itemDescription} defaultValue={it?.description ?? ""} />
      </div>
      <label>
        <input type="checkbox" name="clientVisible" defaultChecked={it?.clientVisible ?? false} /> 고객에게 보이기
      </label>
    </>
  );
}

function DocBadge({ s }: { s: ProjectItem["docStatus"] }) {
  if (!s) return null;
  const cls = s === "requested" ? pr.badgeWarn : s === "received" ? pr.badgeInfo : pr.badgeOk;
  return <span className={cls}>{DOC_STATUS_LABELS[s]}</span>;
}

function ItemsCard({ p, view }: { p: RequestProjectDetail; view: View }) {
  const list = p.items.filter((i) => !view.tab || i.kind === view.tab);
  const count = (k: ItemKind | null) => p.items.filter((i) => !i.hidden && (!k || i.kind === k)).length;
  return (
    <section className={pr.card} aria-labelledby="pj-items" id="items">
      <h2 id="pj-items">프로젝트 자료함 {count(null)}개</h2>
      <nav aria-label="자료 종류">
        <ul className={pr.workTabs}>
          {[null, ...ITEM_KINDS].map((k) => (
            <li key={k ?? "all"}>
              <Link href={viewHref(p.id, { ...view, tab: k }, "#items")} className={view.tab === k ? pr.chipActive : pr.chip} aria-current={view.tab === k ? "page" : undefined}>
                {k ? ITEM_KIND_LABELS[k] : "전체"} {count(k)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <details className={pr.panel} open={p.items.length === 0}>
        <summary>+ 자료 등록(먼저 이름을 만들고, 그 자료에 파일을 올립니다)</summary>
        <ActionForm action={saveItemAction} submitLabel="자료 등록">
          <input type="hidden" name="projectId" value={p.id} />
          <ItemFields prefix="it-new" />
        </ActionForm>
      </details>
      {list.length === 0 ? <p className={pr.muted}>이 종류의 자료가 없습니다.</p> : null}
      {list.map((it) => (
        <details key={it.id} className={pr.panel}>
          <summary>
            <span className={pr.badge}>{ITEM_KIND_LABELS[it.kind]}</span>
            <span>{it.title}</span>
            <DocBadge s={it.docStatus} />
            <VisibleBadge on={it.clientVisible} hidden={it.hidden} />
            <span className={pr.meta}>{it.hasFile ? `파일 ${it.fileName ?? ""}` : it.linkUrl ? "링크" : "파일 없음"}</span>
          </summary>
          {it.linkUrl ? (
            <p>
              <a className={pr.touchLink} href={it.linkUrl} target="_blank" rel="noopener noreferrer nofollow">
                링크 열기 ↗
              </a>
            </p>
          ) : null}
          {it.description ? <p className={styles.pre}>{it.description}</p> : null}
          {it.hidden ? null : (
            <>
              <ItemFileControls
                projectId={p.id}
                itemId={it.id}
                revision={it.revision}
                fileName={it.fileName}
                fileBytes={it.fileBytes}
                begin={beginUploadAction}
                finish={finishUploadAction}
                fileUrl={adminFileUrlAction}
              />
              {it.hasFile ? (
                <ActionForm action={removeFileAction} submitLabel="파일 떼기" variant="secondary">
                  <input type="hidden" name="projectId" value={p.id} />
                  <input type="hidden" name="itemId" value={it.id} />
                  <input type="hidden" name="revision" value={it.revision} />
                </ActionForm>
              ) : null}
              <ActionForm action={saveItemAction} submitLabel="수정 저장" variant="secondary">
                <input type="hidden" name="projectId" value={p.id} />
                <input type="hidden" name="itemId" value={it.id} />
                <input type="hidden" name="revision" value={it.revision} />
                <ItemFields it={it} prefix={`it-${it.id}`} />
              </ActionForm>
            </>
          )}
          <HideToggle p={p} type="item" id={it.id} revision={it.revision} hidden={it.hidden} />
          {it.hidden ? <HiddenItemPurge p={p} it={it} /> : null}
        </details>
      ))}
      {p.hiddenItems > 0 || view.hidden ? (
        <p>
          <Link href={viewHref(p.id, { ...view, hidden: !view.hidden }, "#items")} className={pr.btn}>
            {view.hidden ? "숨긴 것 감추기" : `숨긴 자료 ${p.hiddenItems}개 보기`}
          </Link>
        </p>
      ) : null}
    </section>
  );
}

// ADM-B2-PURGE-01 숨긴 자료 영구 삭제(AGY 1안 위험 구역). 숨긴 자료에만 보인다(숨김이 선행 조건)
function HiddenItemPurge({ p, it }: { p: RequestProjectDetail; it: ProjectItem }) {
  const attached = p.updates.filter((u) => u.itemIds.includes(it.id)).length;
  return (
    <DangerZone
      summary="위험 구역 · 숨긴 파일 영구 삭제 (2단계 확인)"
      blocker={it.hidden ? null : "먼저 숨김 처리한 자료만 영구 삭제할 수 있습니다."}
      cells={[
        { label: "저장소 원본 파일", value: it.hasFile ? (it.fileName ?? "파일") : "없음", ...(it.hasFile ? { sub: formatBytes(it.fileBytes ?? 0) } : {}) },
        { label: "연결된 중간 결과 첨부", value: `${attached}건`, sub: "기록은 남고 이 자료 연결만 빠집니다" },
        { label: "보존되는 활동 기록", value: "그대로 보존", sub: "자료를 만들고 고친 관리자 열람 기록" },
      ]}
      confirmLabel={`확인을 위해 「${HIDDEN_PURGE_CONFIRM}」라고 입력하세요`}
      confirmExpected={HIDDEN_PURGE_CONFIRM}
      checks={[{ name: "irreversible", label: "자료와 저장소 원본 파일은 영구 파기되어 복구할 수 없음을 확인했습니다." }]}
      submitLabel="파일 영구 삭제 실행"
      reasonMax={PURGE_REASON_MAX}
      hidden={{ projectId: p.id, itemId: it.id }}
      action={purgeHiddenItemAction}
    />
  );
}

// ── 우측 ① 단계 직접 변경·내부 메모·이력 ──
function StageCard({ p }: { p: RequestProjectDetail }) {
  return (
    <section className={pr.card} aria-labelledby="pj-stage">
      <h2 id="pj-stage" className={pr.rowLine}>
        단계 직접 변경 <span className={pr.badgeSecret}>고객 비공개 메모</span>
      </h2>
      <ActionForm action={setStageAction} submitLabel="단계·메모 저장">
        <input type="hidden" name="id" value={p.id} />
        <input type="hidden" name="revision" value={p.revision} />
        <div className={styles.field}>
          <label htmlFor="pj-stage-sel">단계(앞뒤 자유 이동)</label>
          <select id="pj-stage-sel" name="stage" defaultValue={p.stage}>
            {[...STAGES, "stopped" as const].map((s) => (
              <option key={s} value={s}>
                {STAGE_LABELS[s]}
                {s === p.stage ? " (지금)" : ""}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label htmlFor="pj-stage-note">내부 메모(고객에게 안 보임)</label>
          <textarea id="pj-stage-note" name="note" rows={2} maxLength={LIMITS.stageNote} />
        </div>
      </ActionForm>
      <h3 className={pr.divider}>단계 변경 이력 {p.stageLog.length}건</h3>
      <ol className={pr.timeline}>
        {[...p.stageLog].reverse().map((l, i) => (
          <li key={i}>
            <p className={pr.meta}>
              {kstDateTime(l.changedAt)} · {l.changedByEmail ?? "자동(접수)"}
            </p>
            <p>
              {l.fromStage ? `${STAGE_LABELS[l.fromStage]} → ` : ""}
              <strong>{STAGE_LABELS[l.toStage]}</strong>
            </p>
            {l.note ? <p className={pr.muted}>{l.note}</p> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

// ── 우측 ② 프로젝트 정보·더하기 ──
function ProjectCard({ p }: { p: RequestProjectDetail }) {
  const kindSelect = (id: string, value: string) => (
    <div className={styles.field}>
      <label htmlFor={id}>종류</label>
      <select id={id} name="kind" defaultValue={value}>
        {PROJECT_KINDS.map((k) => (
          <option key={k} value={k}>
            {PROJECT_KIND_LABELS[k]}
          </option>
        ))}
      </select>
    </div>
  );
  return (
    <section className={pr.card} aria-labelledby="pj-edit">
      <h2 id="pj-edit">프로젝트 정보</h2>
      <ActionForm action={saveProjectAction} submitLabel="이름·종류 저장" variant="secondary">
        <input type="hidden" name="id" value={p.id} />
        <input type="hidden" name="revision" value={p.revision} />
        {kindSelect("pj-kind", p.kind)}
        <div className={styles.field}>
          <label htmlFor="pj-title">이름</label>
          <input id="pj-title" name="title" required maxLength={LIMITS.projectTitle} defaultValue={p.title} />
        </div>
      </ActionForm>
      <h3 className={pr.divider}>이 신청에 프로젝트 더하기</h3>
      <ActionForm action={saveProjectAction} submitLabel="프로젝트 더하기" variant="secondary">
        <input type="hidden" name="inquiryId" value={p.inquiryId} />
        {kindSelect("pj-new-kind", "website")}
        <div className={styles.field}>
          <label htmlFor="pj-new-title">이름</label>
          <input id="pj-new-title" name="title" required maxLength={LIMITS.projectTitle} />
        </div>
      </ActionForm>
    </section>
  );
}
