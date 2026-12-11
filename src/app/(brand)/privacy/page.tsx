import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LEGAL_DOCS } from "../../_components/legal-docs";
import { LegalView } from "../../_components/legal-view";
import { WorksShell } from "../../_components/nadaum-brand/works-shell";

export const metadata: Metadata = { title: "개인정보 처리방침 | NADAUM" };

/** 확정 문안(LEGAL_DOCS)이 없으면 404 */
export default function PrivacyPage() {
  const doc = LEGAL_DOCS.privacy;
  if (!doc) notFound();
  return (
    <WorksShell>
      <LegalView kind="privacy" doc={doc} other={LEGAL_DOCS.terms ? "terms" : null} />
    </WorksShell>
  );
}
