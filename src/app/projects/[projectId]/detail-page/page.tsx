import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { getDetailPageContext } from "@/features/detail-page/server";
import { AppNav } from "../../../_components/app-nav";
import styles from "../../../ui.module.css";
import { ReferenceForm } from "./reference-form";

export const metadata = { title: "상세페이지 참고 자료 · 마케팅 업무실" };

type Props = PageProps<"/projects/[projectId]/detail-page">;

export default function DetailPage({ params }: Props) {
  return (
    <>
      <AppNav />
      <main className={`${styles.page} ${styles.touchPage}`}>
        <Suspense fallback={<p role="status">프로젝트 자료를 불러오는 중…</p>}>
          <ProjectReference params={params} />
        </Suspense>
      </main>
    </>
  );
}

async function ProjectReference({ params }: Pick<Props, "params">) {
  const { projectId } = await params;
  if (!z.uuid().safeParse(projectId).success) notFound();
  const context = await getDetailPageContext(projectId);
  if (!context) notFound();
  const { profile } = context;
  return (
    <>
      <Link href={`/projects/${projectId}`}>← 프로젝트로 돌아가기</Link>
      <h1 className={styles.title}>상세페이지 참고 자료</h1>
      <section className={styles.section} style={{ overflowWrap: "anywhere" }}>
        <h2 className={styles.subtitle}>1. 프로젝트 자료 확인</h2>
        <strong>{context.title}</strong>
        {context.clientName && <p>{context.clientName}</p>}
        <p className={styles.muted}>
          프로젝트 자료 {context.assetCount}건 · 최근 출처 {context.sourceCount}건
        </p>
        {profile ? (
          <details open>
            <summary>회사 프로필 v{profile.version}</summary>
            {profile.products && <p>제품 · {profile.products}</p>}
            {profile.audience && <p>대상 · {profile.audience}</p>}
            {profile.strengths?.length > 0 && <p>강점 · {profile.strengths.join(", ")}</p>}
            {profile.brand_rules && <p>브랜드 지침 · {profile.brand_rules}</p>}
          </details>
        ) : <p className={styles.muted}>연결된 회사 프로필이 없습니다.</p>}
      </section>
      <ReferenceForm key={projectId} title={context.title} profile={profile} />
    </>
  );
}
