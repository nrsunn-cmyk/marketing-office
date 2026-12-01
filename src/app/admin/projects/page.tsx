import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { isUuid, listRequestProjects } from "@/features/admin/request-projects";
import { isProjectKind, isStage, PROJECT_KIND_LABELS, PROJECT_KINDS, STAGE_LABELS, STAGES, type Stage } from "@/features/client-progress/contract";
import { AppNav } from "../../_components/app-nav";
import styles from "../../ui.module.css";
import { AdminHeader, adminMetadata, kstDateTime, requireAdminOr404, TableWrap } from "../admin-parts";
import ad from "../admin.module.css";

export const generateMetadata = () => adminMetadata("신청 프로젝트");

const NOTICE = "고객이 신청한 결과물(웹사이트·프로그램·앱·이미지·영상·음악 등)마다 프로젝트 하나입니다. 프로젝트 이름을 누르면 단계·자료함·중간 결과를 관리합니다. 화면을 열 때마다 열람 기록이 남습니다.";

/** CLIENT-PROGRESS-01 P2 신청 프로젝트 목록(관리자). 단계·종류·신청(상담)으로 거른다 */
export default function AdminProjectsPage({ searchParams }: PageProps<"/admin/projects">) {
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
          <Body searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

function href(q: { stage?: string | null; kind?: string | null; inquiry?: string | null }): string {
  const p = new URLSearchParams();
  if (q.stage) p.set("stage", q.stage);
  if (q.kind) p.set("kind", q.kind);
  if (q.inquiry) p.set("inquiry", q.inquiry);
  const s = p.toString();
  return s ? `/admin/projects?${s}` : "/admin/projects";
}

async function Body({ searchParams }: { searchParams: PageProps<"/admin/projects">["searchParams"] }) {
  await requireAdminOr404();
  const sp = await searchParams;
  const stage = isStage(sp.stage) ? sp.stage : null;
  const kind = isProjectKind(sp.kind) ? sp.kind : null;
  const inquiry = isUuid(sp.inquiry) ? sp.inquiry : null;
  const r = await listRequestProjects({ stage, kind, inquiryId: inquiry });
  if (!r.ok && r.code === "NOT_FOUND") notFound();
  const all = r.ok ? Object.values(r.data.counts).reduce((a, b) => a + (b ?? 0), 0) : 0;
  const stageTabs: Array<Stage | null> = [null, ...STAGES, "stopped"];
  return (
    <>
      <AdminHeader current="/admin/projects" title="신청 프로젝트" lead="고객 신청 건을 결과물별 프로젝트로 나눠 7단계로 관리합니다." notice={NOTICE} />
      {!r.ok ? (
        <p className={styles.error} role="alert">
          {r.message}
        </p>
      ) : (
        <>
          <nav aria-label="단계별 보기">
            <ul className={ad.quick}>
              {stageTabs.map((s) => {
                const n = s ? (r.data.counts[s] ?? 0) : all;
                const active = s === stage;
                return (
                  <li key={s ?? "all"}>
                    <Link href={href({ stage: s, kind, inquiry })} className={`${ad.tab} ${active ? ad.tabActive : ""}`} aria-current={active ? "page" : undefined}>
                      {s ? STAGE_LABELS[s] : "전체"} {n}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <form className={ad.filters} action="/admin/projects" role="search" aria-label="프로젝트 거르기">
            {stage ? <input type="hidden" name="stage" value={stage} /> : null}
            {inquiry ? <input type="hidden" name="inquiry" value={inquiry} /> : null}
            <div className={styles.field}>
              <label htmlFor="pj-kind">종류</label>
              <select id="pj-kind" name="kind" defaultValue={kind ?? ""}>
                <option value="">모든 종류</option>
                {PROJECT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {PROJECT_KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className={styles.secondaryButton}>
              거르기
            </button>
          </form>
          {r.data.stale > 0 ? (
            <p className={styles.warnNotice} role="note">
              3일 넘게 단계가 그대로인 진행 중 프로젝트가 {r.data.stale}개 있습니다.
            </p>
          ) : null}
          {inquiry ? (
            <p>
              이 신청의 프로젝트만 보고 있습니다. <Link href={href({ stage, kind })}>모든 신청 보기</Link>
            </p>
          ) : null}
          {r.data.items.length === 0 ? (
            <p className={styles.muted}>해당하는 프로젝트가 없습니다.</p>
          ) : (
            <TableWrap label="신청 프로젝트 목록">
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">접수번호</th>
                    <th scope="col">회사</th>
                    <th scope="col">종류</th>
                    <th scope="col">프로젝트</th>
                    <th scope="col">현재 단계</th>
                    <th scope="col">필요 문서</th>
                    <th scope="col">자료</th>
                    <th scope="col">단계 바뀐 때</th>
                  </tr>
                </thead>
                <tbody>
                  {r.data.items.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <Link href={href({ inquiry: p.inquiryId })}>{p.refCode}</Link>
                      </td>
                      <td className={ad.wrapCell}>{p.companyName}</td>
                      <td>{PROJECT_KIND_LABELS[p.kind]}</td>
                      <td className={ad.wrapCell}>
                        <Link href={`/admin/projects/${p.id}`}>{p.title}</Link>
                      </td>
                      <td>{STAGE_LABELS[p.stage]}</td>
                      <td className={ad.num}>{p.docsTotal ? `${p.docsReceived}/${p.docsTotal}` : "—"}</td>
                      <td className={ad.num}>{p.itemsTotal}</td>
                      <td>{kstDateTime(p.stageChangedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </>
      )}
    </>
  );
}
