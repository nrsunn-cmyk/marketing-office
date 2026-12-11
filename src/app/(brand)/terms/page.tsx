import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LEGAL_DOCS } from "../../_components/legal-docs";
import { LegalView } from "../../_components/legal-view";
import { WorksShell } from "../../_components/nadaum-brand/works-shell";

export const metadata: Metadata = { title: "이용약관 | NADAUM" };

/** 확정 문안(LEGAL_DOCS)이 없으면 404 */
export default function TermsPage() {
  const doc = LEGAL_DOCS.terms;
  if (!doc) notFound();
  return (
    <WorksShell>
      <LegalView kind="terms" doc={doc} other={LEGAL_DOCS.privacy ? "privacy" : null} />
    </WorksShell>
  );
}
