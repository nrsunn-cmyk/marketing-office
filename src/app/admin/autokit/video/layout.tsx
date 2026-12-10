import type { ReactNode } from "react";
import { StudioProvider } from "@/features/autokit/video/components/studio/StudioProvider";
import { adminMetadata } from "../../admin-parts";
import { ToolShell } from "../tool-shell";

export const generateMetadata = () => adminMetadata("영상 분석");
export const maxDuration = 300; // 영상 직접 분석은 오래 걸린다

const BASE = "/admin/autokit/video";
const ITEMS = [
  { href: BASE, label: "홈" },
  { href: `${BASE}/search`, label: "1 쇼츠 검색" },
  { href: `${BASE}/analyze`, label: "2 구조 분석" },
  { href: `${BASE}/ideate`, label: "3 소재 발굴" },
  { href: `${BASE}/select`, label: "4 주제 확정" },
  { href: `${BASE}/script`, label: "5 대본" },
  { href: `${BASE}/prompts`, label: "6 프롬프트" },
  { href: `${BASE}/vault`, label: "보관함" },
  { href: `${BASE}/guide`, label: "사용 매뉴얼" },
  { href: `${BASE}/settings`, label: "API 키 등록" },
];

export default function VideoLayout({ children }: { children: ReactNode }) {
  return (
    <ToolShell
      base={BASE}
      title="영상 분석"
      lead="잘된 쇼츠 찾기 → 구조 분석 → 소재 → 대본 → 이미지·영상 프롬프트 순서로 진행합니다."
      notice="등록한 본인 YouTube·AI 키로 호출되어 사용한 만큼 한도와 요금이 쓰입니다. 작업 프로젝트는 30일 뒤 지워집니다(프롬프트 보관함은 유지)."
      theme="ak-video"
      items={ITEMS}
    >
      <StudioProvider>{children}</StudioProvider>
    </ToolShell>
  );
}
