import { Suspense } from "react";
import { cachedLegalDocs } from "@/features/legal/public";
import { HideOnError } from "./hide-on-error";
import { LegalFooterLinks } from "./legal-links";

/**
 * 공용 푸터에 넣는 서버 부품: 게시한 문안이 있는 링크만.
 * 못 읽으면 링크만 숨긴다. 서버에서 오류를 받아 빈 값으로 바꾸지 않는다(링크 없는 화면이 캐시에 굳는다).
 */
export function LegalFooter() {
  return (
    <HideOnError>
      <Suspense>
        <Links />
      </Suspense>
    </HideOnError>
  );
}

async function Links() {
  return <LegalFooterLinks docs={await cachedLegalDocs()} />;
}
