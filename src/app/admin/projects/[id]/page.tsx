import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getRequestProject, type ProjectItem, type ProjectUpdate, type RequestProjectDetail } from "@/features/admin/request-projects";
import {
  DOC_STATUS_LABELS,
  DOC_STATUSES,
  ITEM_KIND_LABELS,
  ITEM_KINDS,
  LIMITS,
  nextStage,
  PROJECT_KIND_LABELS,
  PROJECT_KINDS,
  STAGE_LABELS,
  STAGES,
} from "@/features/client-progress/contract";
import { ActionForm } from "../../../_components/action-form";
import { AppNav } from "../../../_components/app-nav";
import styles from "../../../ui.module.css";
import { AdminHeader, adminMetadata, kstDateTime, requireAdminOr404 } from "../../admin-parts";
import { adminFileUrlAction, beginUploadAction, finishUploadAction, hideRecordAction, removeFileAction, saveItemAction, saveProjectAction, saveUpdateAction, setStageAction } from "../actions";
import { ItemFileControls } from "../item-file";
import { StageBar } from "../project-parts";
import pr from "../projects.module.css";

export const generateMetadata = () => adminMetadata("신청 프로젝트 관리");

const NOTICE = "여기서 바꾼 단계와 「고객에게 보이기」로 표시한 자료·기록은 고객 진행 조회 화면에 그대로 보입니다. 내부 메모는 고객에게 보이지 않습니다.";

/** CLIENT-PROGRESS-01 P2 프로젝트별 관리: 현재 단계 등록·수정, 자료함, 중간 결과 기록 */
export default function AdminProjectPage({ params }: PageProps<"/admin/projects/[id]">) {
  return (
    <>
      <AppNav />
      <main className={`${styles.page} ${styles.wide} ${styles.touchPage}`}>
        <Suspense
          fallback={
            <p className={styles.muted} role="status">
              불러오는 중…
            </p>
          }
        >
          <Body params={params} />
        </Suspense>
      </main>
    </>
  );
}

async function Body({ params }: { params: PageProps<"/admin/projects/[id]">["params"] }) {
  await requireAdminOr404();
  const { id } = await params;
  const r = await getRequestProject(id);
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
    <>
      <AdminHeader current="/admin/projects" title={p.title} lead={`${p.refCode} · ${p.companyName} · ${PROJECT_KIND_LABELS[p.kind]}`} notice={NOTICE} />
      <p>
        <Link href="/admin/projects">신청 프로젝트 목록</Link> · <Link href={`/admin/projects?inquiry=${p.inquiryId}`}>이 신청의 다른 프로젝트</Link> ·{" "}
        <Link href={`/admin/inquiries?id=${p.inquiryId}`}>신청서(공개 상담) 보기</Link>
      </p>
      <StagePanel p={p} />
      <ItemsPanel p={p} />
      <UpdatesPanel p={p} />
      <ProjectPanel p={p} />
    </>
  );
}

function StagePanel({ p }: { p: RequestProjectDetail }) {
  const next = nextStage(p.stage);
  return (
    <section className={pr.block} aria-labelledby="pj-stage">
      <h2 id="pj-stage">현재 단계: {STAGE_LABELS[p.stage]}</h2>
      <StageBar stage={p.stage} />
      <ActionForm action={setStageAction} submitLabel="단계 저장">
        <input type="hidden" name="id" value={p.id} />
        <input type="hidden" name="revision" value={p.revision} />
        <div className={pr.inline}>
          <div className={styles.field}>
            <label htmlFor="pj-stage-sel">바꿀 단계</label>
            <select id="pj-stage-sel" name="stage" defaultValue={next ?? p.stage}>
              {[...STAGES, "stopped" as const].map((s) => (
                <option key={s} value={s}>
                  {STAGE_LABELS[s]}
                  {s === p.stage ? " (지금)" : s === next ? " (다음)" : ""}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.field}>
            <label htmlFor="pj-stage-note">메모(내부용, 고객에게 안 보임)</label>
            <input id="pj-stage-note" name="note" maxLength={LIMITS.stageNote} />
          </div>
        </div>
      </ActionForm>
      <details className={pr.record}>
        <summary>단계 이력 {p.stageLog.length}건</summary>
        <ol className={styles.steps}>
          {p.stageLog.map((l, i) => (
            <li key={i}>
              <span>
                {kstDateTime(l.changedAt)} · {l.fromStage ? `${STAGE_LABELS[l.fromStage]} → ` : ""}
                {STAGE_LABELS[l.toStage]}
              </span>
              {l.note ? <span className={styles.muted}>{l.note}</span> : null}
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}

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

function ItemsPanel({ p }: { p: RequestProjectDetail }) {
  return (
    <section className={pr.block} aria-labelledby="pj-items">
      <h2 id="pj-items">자료함 {p.items.length}개</h2>
      <p className={styles.muted}>필요 문서·이미지·작업 결과물을 등록합니다. 필요 문서는 「요청함 → 받음 → 확인함」으로 표시합니다.</p>
      {ITEM_KINDS.map((k) => {
        const list = p.items.filter((i) => i.kind === k);
        if (list.length === 0) return null;
        return (
          <div key={k}>
            <h3>
              {ITEM_KIND_LABELS[k]} {list.length}개
            </h3>
            {list.map((it) => (
              <details key={it.id} className={pr.record}>
                <summary>
                  {it.title}
                  {it.docStatus ? ` · ${DOC_STATUS_LABELS[it.docStatus]}` : ""}
                  {it.stage ? ` · ${STAGE_LABELS[it.stage]}` : ""}
                  {it.hasFile ? " · 파일 있음" : it.linkUrl ? " · 링크" : ""} · {it.clientVisible ? "고객에게 보임" : "내부용"}
                </summary>
                {it.linkUrl ? (
                  <p>
                    <a href={it.linkUrl} target="_blank" rel="noopener noreferrer nofollow">
                      링크 열기
                    </a>
                  </p>
                ) : null}
                {it.description ? <p className={styles.pre}>{it.description}</p> : null}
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
                <ActionForm action={saveItemAction} submitLabel="자료 고치기" variant="secondary">
                  <input type="hidden" name="projectId" value={p.id} />
                  <input type="hidden" name="itemId" value={it.id} />
                  <input type="hidden" name="revision" value={it.revision} />
                  <ItemFields it={it} prefix={`it-${it.id}`} />
                </ActionForm>
                <ActionForm action={hideRecordAction} submitLabel="이 자료 숨기기" variant="secondary">
                  <input type="hidden" name="projectId" value={p.id} />
                  <input type="hidden" name="type" value="item" />
                  <input type="hidden" name="id" value={it.id} />
                  <input type="hidden" name="revision" value={it.revision} />
                </ActionForm>
              </details>
            ))}
          </div>
        );
      })}
      <details className={pr.record} open={p.items.length === 0}>
        <summary>자료 등록</summary>
        <ActionForm action={saveItemAction} submitLabel="자료 등록">
          <input type="hidden" name="projectId" value={p.id} />
          <ItemFields prefix="it-new" />
        </ActionForm>
      </details>
    </section>
  );
}

function UpdateFields({ p, up, prefix }: { p: RequestProjectDetail; up?: ProjectUpdate; prefix: string }) {
  const stageDefault = up?.stage ?? (p.stage === "stopped" ? "received" : p.stage);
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
        <label htmlFor={`${prefix}-body`}>내용</label>
        <textarea id={`${prefix}-body`} name="body" rows={3} maxLength={LIMITS.updateBody} defaultValue={up?.body ?? ""} />
      </div>
      {p.items.length > 0 ? (
        <fieldset>
          <legend>붙일 자료(고객에게는 「고객에게 보이기」 자료만 보임)</legend>
          <ul className={pr.checkList}>
            {p.items.map((it) => (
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

function UpdatesPanel({ p }: { p: RequestProjectDetail }) {
  const title = (id: string) => p.items.find((i) => i.id === id)?.title ?? "";
  return (
    <section className={pr.block} aria-labelledby="pj-updates">
      <h2 id="pj-updates">중간 결과 기록 {p.updates.length}건</h2>
      <details className={pr.record} open={p.updates.length === 0}>
        <summary>중간 결과 등록</summary>
        <ActionForm action={saveUpdateAction} submitLabel="중간 결과 등록">
          <input type="hidden" name="projectId" value={p.id} />
          <UpdateFields p={p} prefix="up-new" />
        </ActionForm>
      </details>
      {p.updates.map((up) => (
        <details key={up.id} className={pr.record}>
          <summary>
            {kstDateTime(up.createdAt)} · {STAGE_LABELS[up.stage]} · {up.title} · {up.clientVisible ? "고객에게 보임" : "내부용"}
          </summary>
          {up.body ? <p className={styles.pre}>{up.body}</p> : null}
          {up.itemIds.length ? <p className={styles.muted}>붙인 자료: {up.itemIds.map(title).join(", ")}</p> : null}
          <ActionForm action={saveUpdateAction} submitLabel="기록 고치기" variant="secondary">
            <input type="hidden" name="projectId" value={p.id} />
            <input type="hidden" name="updateId" value={up.id} />
            <input type="hidden" name="revision" value={up.revision} />
            <UpdateFields p={p} up={up} prefix={`up-${up.id}`} />
          </ActionForm>
          <ActionForm action={hideRecordAction} submitLabel="이 기록 숨기기" variant="secondary">
            <input type="hidden" name="projectId" value={p.id} />
            <input type="hidden" name="type" value="update" />
            <input type="hidden" name="id" value={up.id} />
            <input type="hidden" name="revision" value={up.revision} />
          </ActionForm>
        </details>
      ))}
    </section>
  );
}

function ProjectPanel({ p }: { p: RequestProjectDetail }) {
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
    <section className={pr.block} aria-labelledby="pj-edit">
      <h2 id="pj-edit">프로젝트 정보</h2>
      <ActionForm action={saveProjectAction} submitLabel="이름·종류 저장" variant="secondary">
        <input type="hidden" name="id" value={p.id} />
        <input type="hidden" name="revision" value={p.revision} />
        <div className={pr.inline}>
          {kindSelect("pj-kind", p.kind)}
          <div className={styles.field}>
            <label htmlFor="pj-title">이름</label>
            <input id="pj-title" name="title" required maxLength={LIMITS.projectTitle} defaultValue={p.title} />
          </div>
        </div>
      </ActionForm>
      <h3>이 신청에 프로젝트 더하기</h3>
      <ActionForm action={saveProjectAction} submitLabel="프로젝트 더하기" variant="secondary">
        <input type="hidden" name="inquiryId" value={p.inquiryId} />
        <div className={pr.inline}>
          {kindSelect("pj-new-kind", "website")}
          <div className={styles.field}>
            <label htmlFor="pj-new-title">이름</label>
            <input id="pj-new-title" name="title" required maxLength={LIMITS.projectTitle} />
          </div>
        </div>
      </ActionForm>
    </section>
  );
}
