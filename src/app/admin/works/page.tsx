import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SCOPE_KEYS, SCOPE_LABELS } from "@/features/showcase/contract";
import { listRequestProjects } from "@/features/admin/request-projects";
import { adminGetCase, adminListCases, publicCaseImageUrl, type AdminCaseDetail } from "@/features/showcase/server";
import { ActionForm } from "../../_components/action-form";
import { AppNav } from "../../_components/app-nav";
import { CATEGORY_CARD } from "../../_components/nadaum-brand/portfolio-data";
import styles from "../../ui.module.css";
import { ADMIN_PURPOSE, AdminHeader, adminMetadata, kstDateTime, requireAdminOr404 } from "../admin-parts";
import { publishCaseAction, requestConsentAction, saveCaseAction, uploadCaseImageAction, withdrawCaseAction, withdrawConsentAction } from "./actions";
import { CaseEditor, type EditorCase, type ProjectOption } from "./case-editor";
import { FILTERS, matchFilter, projectOptions, STATUS_LABEL, type FilterKey } from "./works-filter";
import w from "./works.module.css";

export const generateMetadata = () => adminMetadata("결과물 공개");

/**
 * FLOW-B-FE-01 관리자 「③ 결과물 공개」(AGY 1안 화면 ③). 왼쪽 사례 목록(상태 필터) / 오른쪽 편집·동의 요청·공개·내리기.
 * 공개 전환은 지금 판에 맞는 유효 동의가 있을 때만(DB 가 다시 확인). 화면을 열면 쓰이지 않는 사진 정리가 같이 돈다(서버 함수).
 * shortcut: '완료 의뢰에서 초안 만들기'의 의뢰 고르기는 아직 없다(새 초안은 의뢰 연결 없이), 의뢰 진행 화면 버튼은 다음 묶음.
 */
export default function AdminWorksPage({ searchParams }: PageProps<"/admin/works">) {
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

const href = (q: { f?: string; id?: string }) => {
  const p = new URLSearchParams();
  if (q.f && q.f !== "all") p.set("f", q.f);
  if (q.id) p.set("id", q.id);
  const s = p.toString();
  return `/admin/works${s ? `?${s}` : ""}`;
};

async function Body({ searchParams }: { searchParams: PageProps<"/admin/works">["searchParams"] }) {
  await requireAdminOr404();
  const sp = await searchParams;
  const f = (FILTERS.find((x) => x.key === sp.f)?.key ?? "all") as FilterKey;
  const id = typeof sp.id === "string" ? sp.id : null;
  const r = await adminListCases();
  if (!r.ok && r.code === "NOT_FOUND") notFound();
  const [detail, projectList] = await Promise.all([id && id !== "new" ? adminGetCase(id) : null, id ? listRequestProjects({ limit: 300 }) : null]);
  const projects = projectList?.ok ? projectOptions(projectList.data.items) : [];
  const shown = r.ok ? r.data.filter((c) => matchFilter(c, f)) : [];
  return (
    <>
      <AdminHeader current="/admin/works" title="결과물 공개" lead="완성 사례를 고객 동의를 받아 공개 포트폴리오에 올립니다." notice={ADMIN_PURPOSE["/admin/works"]} />
      {!r.ok ? (
        <p className={styles.error} role="alert">
          {r.message}
        </p>
      ) : (
        <div className={w.split}>
          <section aria-labelledby="cases-title">
            <h2 id="cases-title" className={styles.srOnly}>
              사례 목록
            </h2>
            <nav className={w.filters} aria-label="상태별 보기">
              {FILTERS.map((x) => (
                <Link key={x.key} href={href({ f: x.key })} className={`${styles.pill} ${f === x.key ? styles.pillInfo : styles.pillNeutral}`} aria-current={f === x.key ? "page" : undefined}>
                  {x.label}
                </Link>
              ))}
            </nav>
            <p>
              <Link href={href({ f, id: "new" })} className={styles.secondaryButton}>
                + 새 사례 초안 만들기
              </Link>
            </p>
            {shown.length === 0 ? (
              <p className={styles.muted}>이 상태의 사례가 없습니다.</p>
            ) : (
              <ul className={w.list}>
                {shown.map((c) => (
                  <li key={c.id}>
                    <Link href={href({ f, id: c.id })} className={`${w.item} ${c.id === id ? w.itemOn : ""}`} aria-current={c.id === id ? "true" : undefined}>
                      <b>{c.title}</b>
                      <br />
                      <span className={styles.muted}>
                        {STATUS_LABEL[c.status]} · {CATEGORY_CARD[c.category].label} · 판 {c.revision}
                        {c.status === "draft" && (c.hasValidConsent ? " · 동의 있음" : " · 동의 없음")}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-label="사례 편집·동의·공개">
            {id === "new" ? (
              <CaseEditor key="new" value={EMPTY} imageBase={publicCaseImageUrl("")} projects={projects} save={saveCaseAction} upload={uploadCaseImageAction} />
            ) : detail && !detail.ok ? (
              <p className={styles.error} role="alert">
                {detail.message}
              </p>
            ) : detail?.ok ? (
              <Inspector c={detail.data} projects={projects} />
            ) : (
              <p className={styles.muted}>왼쪽에서 사례를 고르거나 새 초안을 만드세요.</p>
            )}
          </section>
        </div>
      )}
    </>
  );
}

const EMPTY: EditorCase = {
  id: null, revision: 1, slug: "", projectId: null, category: "website", title: "", tagline: "", summary: "", industry: null, period: null,
  deliverables: [], liveUrl: null, presetServices: [], presetOther: null, coverKey: null, coverAlt: null, galleryKeys: [], locked: false,
};

function Inspector({ c, projects }: { c: AdminCaseDetail; projects: readonly ProjectOption[] }) {
  const value: EditorCase = {
    id: c.id, revision: c.revision, slug: c.slug, projectId: c.projectId, category: c.category, title: c.title, tagline: c.tagline, summary: c.summary,
    industry: c.industry, period: c.period, deliverables: c.deliverables, liveUrl: c.liveUrl, presetServices: c.presetServices, presetOther: c.presetOther,
    coverKey: c.coverKey, coverAlt: c.coverAlt, galleryKeys: c.galleryKeys, locked: c.status === "published",
  };
  const openReq = c.requests.find((q) => q.status === "open" && q.previewRevision === c.revision);
  const live = c.consents.filter((k) => !k.withdrawnAt);
  const canPublish = c.status !== "published" && c.hasValidConsent;
  return (
    <>
      <p>
        상태 <b>{STATUS_LABEL[c.status]}</b> · 판 {c.revision} · 고친 때 {kstDateTime(c.updatedAt)}
        {c.status === "published" && (
          <>
            {" · "}
            <Link href={`/works/${c.slug}`} target="_blank" rel="noopener noreferrer">
              공개 화면 보기 ↗
            </Link>
          </>
        )}
      </p>
      <CaseEditor key={`${c.id}-${c.revision}`} value={value} imageBase={publicCaseImageUrl("")} projects={projects} save={saveCaseAction} upload={uploadCaseImageAction} />

      <div className={w.box}>
        <h3>고객 공개 동의</h3>
        {openReq && <p className={styles.notice}>판 {openReq.previewRevision} 동의 요청이 고객 답을 기다리는 중입니다(마감 {kstDateTime(openReq.expiresAt)}).</p>}
        {live.length > 0 && (
          <ul className={styles.list}>
            {live.map((k) => (
              <li key={k.id}>
                판 {k.previewRevision} 동의({k.method === "client_self" ? "고객 직접" : "관리자 기록"}, {kstDateTime(k.consentedAt)}):{" "}
                {SCOPE_KEYS.filter((s) => k.scope?.[s]).map((s) => SCOPE_LABELS[s]).join(", ") || "범위 없음"}
                <ActionForm action={withdrawConsentAction} submitLabel="이 동의 철회" variant="secondary">
                  <input type="hidden" name="consent_id" value={k.id} />
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
        {c.status !== "published" && (
          <ActionForm action={requestConsentAction} submitLabel="고객에게 공개 동의 요청 걸기" variant="secondary" blocked={!c.projectId} blockedReasonId={c.projectId ? undefined : "consent-why"}>
            <input type="hidden" name="id" value={c.id} />
            {!c.projectId && (
              <p id="consent-why" className={styles.muted}>
                먼저 위 「연결할 의뢰」를 골라 초안을 저장해 주세요. 동의 요청은 그 의뢰의 고객에게 갑니다.
              </p>
            )}
            <fieldset className={w.fields}>
              <legend>고객에게 요청할 공개 범위(고객은 줄이기만 할 수 있습니다)</legend>
              <div className={w.checks}>
                {SCOPE_KEYS.map((s) => (
                  <label key={s} className={w.check}>
                    <input type="checkbox" name={s} defaultChecked={s === "show_images"} />
                    {SCOPE_LABELS[s]}
                    {s === "show_images" && " (공개하려면 필요)"}
                  </label>
                ))}
              </div>
            </fieldset>
          </ActionForm>
        )}
      </div>

      <div className={w.box}>
        <h3>공개</h3>
        {c.status === "published" ? (
          <p className={styles.muted}>공개 중입니다. 홈 작업물과 /works 에 나옵니다.</p>
        ) : (
          <ActionForm action={publishCaseAction} submitLabel="공개 전환" blocked={!canPublish} blockedReasonId={canPublish ? undefined : "publish-why"}>
            <input type="hidden" name="id" value={c.id} />
            <input type="hidden" name="revision" value={c.revision} />
            {!canPublish && (
              <p id="publish-why" className={styles.muted}>
                유효 동의 필요: 지금 판({c.revision})에 맞는 고객 동의가 있어야 공개할 수 있습니다.
              </p>
            )}
          </ActionForm>
        )}
      </div>

      {c.status === "published" && (
        <div className={`${w.box} ${w.danger}`}>
          <h3>즉시 내리기 (철회)</h3>
          <ActionForm action={withdrawCaseAction} submitLabel="즉시 내리기 (철회)" variant="secondary">
            <input type="hidden" name="id" value={c.id} />
            <label className={styles.field}>
              내리는 이유(선택, 기록에만)
              <input name="note" maxLength={200} />
            </label>
          </ActionForm>
        </div>
      )}
    </>
  );
}
