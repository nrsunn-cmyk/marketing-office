import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cachedLegalDocs } from "@/features/legal/public";
import { LegalView } from "../../_components/legal-view";
import { WorksShell } from "../../_components/nadaum-brand/works-shell";

export const metadata: Metadata = { title: "이용약관 | NADAUM" };

/** 관리자가 게시한 문안이 없으면 404 */
export default async function TermsPage() {
  const docs = await cachedLegalDocs();
  if (!docs.terms) notFound();
  return (
    <WorksShell>
      <LegalView kind="terms" doc={docs.terms} other={docs.privacy ? "privacy" : null} />
    </WorksShell>
  );
}
