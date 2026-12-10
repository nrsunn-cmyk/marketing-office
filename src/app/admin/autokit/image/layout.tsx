import type { ReactNode } from "react";
import { AnalysisProvider } from "@/features/autokit/image/components/dna/AnalysisProvider";
import { adminMetadata } from "../../admin-parts";
import { ToolShell } from "../tool-shell";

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
    <ToolShell
      base={BASE}
      title="이미지 분석"
      lead="이미지 → 마스터 프롬프트 → 보정 → 시험 생성 순서로 진행합니다."
      notice="등록한 본인 AI 키로 호출되어 사용한 만큼 요금이 나옵니다. 분석 기록과 원본 이미지는 30일 뒤 지워집니다."
      theme="ak-image"
      items={ITEMS}
    >
      <AnalysisProvider>{children}</AnalysisProvider>
    </ToolShell>
  );
}
