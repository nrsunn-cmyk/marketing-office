import { cachedLegalDocs } from "@/features/legal/public";
import { LegalFooterLinks } from "./legal-links";

/** 공용 푸터에 넣는 서버 부품: 게시한 문안이 있는 링크만 */
export async function LegalFooter() {
  return <LegalFooterLinks docs={await cachedLegalDocs()} />;
}
