import type { ReactNode } from "react";
import { AnalysisProvider } from "@/features/autokit/image/components/dna/AnalysisProvider";
import { adminMetadata } from "../../admin-parts";
import type { SideNavGroup } from "@/features/autokit/shared/side-nav";
import { ToolShell } from "../tool-shell";

export const generateMetadata = () => adminMetadata("이미지 분석");

const BASE = "/admin/autokit/image";
const NAV: readonly SideNavGroup[] = [
  { items: [{ href: BASE, icon: "🗂️", label: "보관함", exact: true }] },
  {
    title: "작업 워크플로우",
    items: [
      { step: 1, href: `${BASE}/analyze`, label: "이미지 분석", desc: "카메라·조명·색상·스타일 → 마스터 프롬프트" },
      { step: 2, href: `${BASE}/refine`, label: "프롬프트 보정", desc: "피드백으로 프롬프트 미세 조정" },
      { step: 3, href: `${BASE}/test`, label: "결과 테스트", desc: "프롬프트로 이미지 생성·원본과 비교" },
    ],
  },
  {
    title: "도움말 & 설정",
    items: [
      { href: `${BASE}/guide`, icon: "📖", label: "연동 & 사용 매뉴얼" },
      { href: `${BASE}/settings`, icon: "🔑", label: "API키등록·플랫폼연동" },
    ],
  },
];

export default function ImageLayout({ children }: { children: ReactNode }) {
  return (
    <ToolShell
      base={BASE}
      title="이미지 분석"
      lead="이미지 → 마스터 프롬프트 → 보정 → 시험 생성 순서로 진행합니다."
      notice="등록한 본인 AI 키로 호출되어 사용한 만큼 요금이 나옵니다. 분석 기록과 원본 이미지는 30일 뒤 지워집니다."
      theme="ak-image"
      sub="Style DNA Analyzer"
      nav={NAV}
    >
      <AnalysisProvider>{children}</AnalysisProvider>
    </ToolShell>
  );
}
