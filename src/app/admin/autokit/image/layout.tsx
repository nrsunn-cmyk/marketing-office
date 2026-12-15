import type { ReactNode } from "react";
import { AnalysisProvider } from "@/features/autokit/image/components/dna/AnalysisProvider";
import { adminMetadata } from "../../admin-parts";
import { Sidebar } from "@/features/autokit/image/components/layout/Sidebar";
import { ToolShell } from "../tool-shell";

export const generateMetadata = () => adminMetadata("이미지 분석");

const BASE = "/admin/autokit/image";

export default function ImageLayout({ children }: { children: ReactNode }) {
  return (
    <ToolShell
      base={BASE}
      title="이미지 분석"
      lead="이미지 → 마스터 프롬프트 → 보정 → 시험 생성 순서로 진행합니다."
      notice="등록한 관리자 공용 AI 키로 호출되어 사용한 만큼 요금이 나옵니다. 분석 기록과 원본 이미지는 30일 뒤 지워집니다."
      theme="ak-image"
      Sidebar={Sidebar}
      frame="flex min-h-screen flex-col bg-[#0c0f17] font-sans text-slate-100 antialiased md:flex-row"
      body="flex-1 min-w-0 p-3 sm:p-5 md:p-6"
    >
      <AnalysisProvider>{children}</AnalysisProvider>
    </ToolShell>
  );
}
