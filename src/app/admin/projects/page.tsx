import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { isUuid, listRequestProjects, type RequestProject } from "@/features/admin/request-projects";
import { isProjectKind, isStage, PROJECT_KIND_LABELS, PROJECT_KINDS, STAGE_LABELS, STAGES } from "@/features/client-progress/contract";
import { AppNav } from "../../_components/app-nav";
import styles from "../../ui.module.css";
import { AdminHeader, adminMetadata, kstDateTime, requireAdminOr404 } from "../admin-parts";
import { projectsHref, StageBadge, type ProjectsQuery as Q } from "./project-parts";
import pr from "./projects.module.css";

export const generateMetadata = () => adminMetadata("의뢰 진행");

const NOTICE = "고객이 신청한 결과물(웹사이트·프로그램·앱·이미지·영상·음악 등)마다 프로젝트 하나입니다. 이름을 누르면 단계·자료함·중간 결과를 관리합니다. 화면을 열 때마다 열람 기록이 남습니다.";

/** CLIENT-PROGRESS-01 신청 프로젝트 목록(관리자, AGY 1안): KPI 8칸·검색·종류 칩·진행 종료만·표/카드 */
export default function AdminProjectsPage({ searchParams }: PageProps<"/admin/projects">) {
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
          <Body searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}


async function Body({ searchParams }: { searchParams: PageProps<"/admin/projects">["searchParams"] }) {
  await requireAdminOr404();
  const sp = await searchParams;
  const stage = isStage(sp.stage) ? sp.stage : null;
  const kind = isProjectKind(sp.kind) ? sp.kind : null;
  const inquiry = isUuid(sp.inquiry) ? sp.inquiry : null;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 80) : "";
  const stale = sp.stale === "1";
  const r = await listRequestProjects({ stage, kind, inquiryId: inquiry, query: q || null });
  if (!r.ok && r.code === "NOT_FOUND") notFound();
  const base: Q = { stage, kind, inquiry, q: q || null, stale };
  return (
    <div className={pr.surface}>
      <AdminHeader current="/admin/projects" title="의뢰 진행" lead="고객 신청 건을 결과물별 프로젝트로 나눠 7단계로 관리합니다." notice={NOTICE} />
      {!r.ok ? (
        <p className={styles.error} role="alert">
          {r.message}
        </p>
      ) : (
        <>
          <nav aria-label="단계별 보기">
            <ul className={pr.kpis}>
              {STAGES.map((s, i) => (
                <li key={s}>
                  <Link href={projectsHref({ ...base, stage: stage === s ? null : s, stale: false })} className={stage === s ? pr.kpiActive : pr.kpi} aria-current={stage === s ? "page" : undefined}>
                    <span>
                      {i + 1}. {STAGE_LABELS[s]}
                    </span>
                    <strong>{r.data.counts[s] ?? 0}</strong>
                  </Link>
                </li>
              ))}
              <li>
                <Link href={projectsHref({ ...base, stage: null, stale: !stale })} className={stale ? pr.kpiActive : pr.kpiStale} aria-current={stale ? "page" : undefined}>
                  <span>3일+ 정체</span>
                  <strong>{r.data.stale}</strong>
                </Link>
              </li>
            </ul>
          </nav>

          <form className={pr.toolbar} action="/admin/projects" role="search" aria-label="프로젝트 찾기">
            {stage ? <input type="hidden" name="stage" value={stage} /> : null}
            {kind ? <input type="hidden" name="kind" value={kind} /> : null}
            {inquiry ? <input type="hidden" name="inquiry" value={inquiry} /> : null}
            <label htmlFor="pj-q" className={styles.srOnly}>
              접수번호·회사명·프로젝트명 찾기
            </label>
            <input id="pj-q" name="q" type="search" className={pr.search} maxLength={80} defaultValue={q} placeholder="접수번호·회사명·프로젝트명" />
            <button type="submit" className={pr.btnPrimary}>
              찾기
            </button>
            <Link href={projectsHref({ ...base, stage: stage === "stopped" ? null : "stopped", stale: false })} className={stage === "stopped" ? pr.chipActive : pr.chip} aria-current={stage === "stopped" ? "page" : undefined}>
              진행 종료만
            </Link>
          </form>

          <nav aria-label="종류별 보기">
            <ul className={pr.chips}>
              <li>
                <Link href={projectsHref({ ...base, kind: null })} className={kind ? pr.chip : pr.chipActive} aria-current={kind ? undefined : "page"}>
                  모든 종류
                </Link>
              </li>
              {PROJECT_KINDS.map((k) => (
                <li key={k}>
                  <Link href={projectsHref({ ...base, kind: kind === k ? null : k })} className={kind === k ? pr.chipActive : pr.chip} aria-current={kind === k ? "page" : undefined}>
                    {PROJECT_KIND_LABELS[k]}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {inquiry ? (
            <p className={pr.muted}>
              이 신청의 프로젝트만 보고 있습니다. <Link href={projectsHref({ ...base, inquiry: null })}>모든 신청 보기</Link>
            </p>
          ) : null}

          <ProjectRows items={stale ? r.data.items.filter((p) => p.stale) : r.data.items} />
        </>
      )}
    </div>
  );
}

function ProjectRows({ items }: { items: RequestProject[] }) {
  if (items.length === 0) return <p className={pr.muted}>해당하는 프로젝트가 없습니다.</p>;
  const docs = (p: RequestProject) => (p.docsTotal ? `${p.docsReceived}/${p.docsTotal}` : "—");
  return (
    <>
      <div className={`${pr.card} ${pr.desktopOnly}`} role="region" aria-label="의뢰 진행 목록" tabIndex={0}>
        <table className={pr.table}>
          <thead>
            <tr>
              <th scope="col">접수번호</th>
              <th scope="col">회사</th>
              <th scope="col">종류</th>
              <th scope="col">프로젝트</th>
              <th scope="col">현재 단계</th>
              <th scope="col" className={pr.nowrap}>자료·문서</th>
              <th scope="col">단계 바뀐 때</th>
              <th scope="col">관리</th>
            </tr>
          </thead>
          <tbody>
            {items.map((p) => (
              <tr key={p.id}>
                <td>
                  <Link className={pr.ref} href={projectsHref({ inquiry: p.inquiryId })}>
                    {p.refCode}
                  </Link>
                </td>
                <td>{p.companyName}</td>
                <td>{PROJECT_KIND_LABELS[p.kind]}</td>
                <td>
                  {p.title} {p.stale ? <span className={pr.badgeWarn}>3일+ 정체</span> : null}
                </td>
                <td>
                  <StageBadge stage={p.stage} />
                </td>
                <td>
                  {p.itemsTotal} · {docs(p)}
                </td>
                <td className={pr.meta}>{kstDateTime(p.stageChangedAt)}</td>
                <td>
                  <Link href={`/admin/projects/${p.id}`} className={`${pr.btn} ${pr.btnCell}`} aria-label={`${p.title} 관리`}>
                    관리
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className={pr.cards} aria-label="의뢰 진행 목록">
        {items.map((p) => (
          <li key={p.id} className={pr.card}>
            <p className={pr.rowLine}>
              <span className={pr.ref}>{p.refCode}</span>
              <StageBadge stage={p.stage} />
              {p.stale ? <span className={pr.badgeWarn}>3일+ 정체</span> : null}
            </p>
            <p>
              <Link href={`/admin/projects/${p.id}`}>{p.title}</Link>
            </p>
            <p className={pr.meta}>
              {p.companyName} · {PROJECT_KIND_LABELS[p.kind]} · 자료 {p.itemsTotal} · 필요 문서 {docs(p)} · {kstDateTime(p.stageChangedAt)}
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
