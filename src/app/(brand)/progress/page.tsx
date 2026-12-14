import type { Metadata } from "next";
import { PROGRESS } from "../../_components/nadaum-brand/brand-copy";
import { BusinessInfoFooter } from "../../_components/business-info-footer";
import { LegalFooter } from "../../_components/legal-footer";
import { ProgressScreen } from "../../_components/nadaum-brand/progress-screen";
import { caseConsentAction, caseRequestsAction, caseWithdrawAction, lookupProgressAction, progressFileAction } from "./actions";

/**
 * 고객 진행 조회(/progress, CLIENT-PROGRESS-FRONT-01). 접수번호와 연락처 뒤 4자리로 신청한 작업의 단계를 본다.
 * 로그인 없이 열린다(src/proxy.ts 공개 경로). 개인 신청 정보라 검색에 내보내지 않는다.
 * (brand) 묶음 안이라 나다움 파비콘을 쓴다. 화면은 정적 틀이고, 조회는 서버 동작으로만 한다.
 */
export const metadata: Metadata = {
  title: PROGRESS.metaTitle,
  robots: { index: false, follow: false },
};

export default function ProgressPage() {
  return (
    <ProgressScreen
      legal={<LegalFooter />}
      business={<BusinessInfoFooter />}
      lookup={lookupProgressAction}
      fileLink={progressFileAction}
      consent={{ load: caseRequestsAction, give: caseConsentAction, withdraw: caseWithdrawAction }}
    />
  );
}
