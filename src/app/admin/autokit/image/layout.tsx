import { Suspense, type ReactNode } from "react";
import { AppNav } from "@/app/_components/app-nav";
import styles from "@/app/ui.module.css";
import { AnalysisProvider } from "@/features/autokit/image/components/dna/AnalysisProvider";
import { SubNav } from "@/features/autokit/shared/sub-nav";
import { AdminHeader, adminMetadata, requireAdminOr404 } from "../../admin-parts";

export const generateMetadata = () => adminMetadata("이미지 분석");

const BASE = "/admin/autokit/image";
const ITEMS = [
  { href: BASE, label: "보관함" },
  { href: `${BASE}/analyze`, label: "1 이미지 분석" },
  { href: `${BASE}/refine`, label: "2 프롬프트 보정" },
  { href: `${BASE}/test`, label: "3 결과 테스트" },
  { href: `${BASE}/guide`, label: "사용 매뉴얼" },
  { href: `${BASE}/settings`, label: "API 키 등록" },
];

export default function ImageLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AppNav />
      <main className={`${styles.page} ${styles.wide}`} style={{ maxWidth: 1760 }}>
        <Suspense
          fallback={
            <p className={styles.muted} role="status">
              불러오는 중…
            </p>
          }
        >
          <Gate>{children}</Gate>
        </Suspense>
      </main>
    </>
  );
}

async function Gate({ children }: { children: ReactNode }) {
  await requireAdminOr404();
  return (
    <>
      <AdminHeader
        current={BASE}
        title="이미지 분석"
        lead="이미지 → 마스터 프롬프트 → 보정 → 시험 생성 순서로 진행합니다."
        notice="등록한 본인 AI 키로 호출되어 사용한 만큼 요금이 나옵니다. 분석 기록과 원본 이미지는 30일 뒤 지워집니다."
      />
      <div className="autokit ak-image rounded-2xl p-3 sm:p-5 md:p-6">
        <SubNav label="이미지 분석 화면" items={ITEMS} />
        <AnalysisProvider>{children}</AnalysisProvider>
      </div>
    </>
  );
}
