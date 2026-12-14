import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { isLegalKind, LEGAL_BODY_MAX, LEGAL_KINDS, LEGAL_TITLE_MAX, listLegalDrafts, type LegalDraft, type LegalKind } from "@/features/legal/server";
import { ActionForm } from "../../_components/action-form";
import { AppNav } from "../../_components/app-nav";
import styles from "../../ui.module.css";
import { AdminHeader, adminMetadata, kstDateTime, requireAdminOr404 } from "../admin-parts";
import { publishLegalDocAction, saveLegalDraftAction } from "./actions";
import l from "./legal.module.css";

export const generateMetadata = () => adminMetadata("약관·처리방침");

const LABEL: Record<LegalKind, { name: string; where: string }> = {
  terms: { name: "이용약관", where: "홈페이지 이용약관 화면과 고객 가입 화면에 보입니다." },
  policy: { name: "개인정보 처리방침", where: "홈페이지 개인정보 처리방침 화면에 보입니다." },
  privacy: { name: "가입 개인정보 동의", where: "고객이 가입할 때 동의하는 문구입니다. 이용약관과 이 문구를 모두 게시해야 고객이 가입할 수 있습니다." },
};
const NOTICE = "초안을 저장해도 공개되지 않습니다. 게시한 판은 고치거나 지울 수 없고, 내용을 바꾸려면 새 판을 게시합니다.";

/** LEGAL-ADMIN-01 약관·개인정보 문안 고치기와 게시. 관리자가 아니면 404 */
export default function AdminLegalPage({ searchParams }: PageProps<"/admin/legal">) {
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
          <Legal searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

async function Legal({ searchParams }: Pick<PageProps<"/admin/legal">, "searchParams">) {
  await requireAdminOr404();
  const [{ doc }, r] = await Promise.all([searchParams, listLegalDrafts()]);
  if (!r.ok && r.code === "NOT_FOUND") notFound();
  const kind = isLegalKind(doc) ? doc : "terms";
  const d = r.ok ? r.data.find((x) => x.kind === kind) : null;
  return (
    <>
      <AdminHeader current="/admin/legal" title="약관·처리방침" lead="홈페이지와 고객 가입에 쓰는 문안을 고치고 게시합니다." notice={NOTICE} />
      <nav aria-label="문서 고르기" className={l.docs}>
        {LEGAL_KINDS.map((k) => (
          <Link key={k} href={`/admin/legal?doc=${k}`} className={styles.secondaryButton} aria-current={k === kind ? "page" : undefined}>
            {LABEL[k].name}
          </Link>
        ))}
      </nav>
      {d ? (
        <LegalEditor key={kind} d={d} />
      ) : (
        <p className={styles.error} role="alert">
          문안을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.
        </p>
      )}
    </>
  );
}

function LegalEditor({ d }: { d: LegalDraft }) {
  const blanks = [...new Set(`${d.title}\n${d.body}`.match(/【[^】]*】?|】/g) ?? [])];
  return (
    <>
      <section className={styles.section} aria-labelledby="legal-draft">
        <h2 id="legal-draft" className={styles.subtitle}>
          {LABEL[d.kind].name} 초안
        </h2>
        <p className={styles.muted}>
          {LABEL[d.kind].where} 마지막 저장 {kstDateTime(d.updatedAt)}
        </p>
        <ActionForm action={saveLegalDraftAction} submitLabel="초안 저장">
          <input type="hidden" name="kind" value={d.kind} />
          <input type="hidden" name="revision" value={d.revision} />
          <div className={styles.field}>
            <label htmlFor="legal-title">제목</label>
            <input id="legal-title" name="title" maxLength={LEGAL_TITLE_MAX} defaultValue={d.title} required />
          </div>
          <div className={styles.field}>
            <label htmlFor="legal-body">내용</label>
            <textarea id="legal-body" name="body" rows={24} maxLength={LEGAL_BODY_MAX} defaultValue={d.body} required aria-describedby="legal-help" />
            <p id="legal-help" className={styles.muted}>
              「제1조 (제목)」이나 「## 제목」으로 시작하는 줄은 조항 제목, 「- 」로 시작하는 줄은 목록이 됩니다.
            </p>
          </div>
        </ActionForm>
      </section>
      <section className={styles.section} aria-labelledby="legal-publish">
        <h2 id="legal-publish" className={styles.subtitle}>
          게시
        </h2>
        {blanks.length > 0 ? (
          <>
            <p className={styles.warnNotice}>아직 채우지 않은 빈칸이 {blanks.length}곳 있어 게시할 수 없습니다. 채우고 초안을 저장해 주세요.</p>
            <ul>
              {blanks.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </>
        ) : (
          <ActionForm action={publishLegalDocAction} submitLabel="게시하기" pendingLabel="게시 중…" variant="secondary">
            <input type="hidden" name="kind" value={d.kind} />
            <input type="hidden" name="revision" value={d.revision} />
            <div className={styles.field}>
              <label htmlFor="legal-date">시행일(비우면 지금부터)</label>
              <input id="legal-date" name="effectiveOn" type="date" />
            </div>
            <label className={l.check}>
              <input type="checkbox" name="confirm" /> 마지막으로 저장한 초안을 확인했고, 이 내용으로 게시합니다.
            </label>
          </ActionForm>
        )}
      </section>
      <section className={styles.section} aria-labelledby="legal-versions">
        <h2 id="legal-versions" className={styles.subtitle}>
          게시한 판
        </h2>
        {d.versions.length === 0 && <p className={styles.muted}>아직 게시하지 않았습니다.</p>}
        {d.versions.map((v) => (
          <details key={v.version} className={l.version}>
            <summary>
              {v.version} · 시행 {kstDateTime(v.effectiveAt)}
              {v.version === d.current && " · 지금 쓰는 판"}
            </summary>
            <h3>{v.title}</h3>
            <p className={l.body}>{v.body}</p>
          </details>
        ))}
      </section>
    </>
  );
}
