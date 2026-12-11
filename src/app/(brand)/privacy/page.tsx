import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cachedLegalDocs } from "@/features/legal/public";
import { LegalView } from "../../_components/legal-view";
import { WorksShell } from "../../_components/nadaum-brand/works-shell";

export const metadata: Metadata = { title: "개인정보 처리방침 | NADAUM" };

/** 관리자가 게시한 문안이 없으면 404 */
export default async function PrivacyPage() {
  const docs = await cachedLegalDocs();
  if (!docs.privacy) notFound();
  return (
    <WorksShell>
      <LegalView kind="privacy" doc={docs.privacy} other={docs.terms ? "terms" : null} />
    </WorksShell>
  );
}
