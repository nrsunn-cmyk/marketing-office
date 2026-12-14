import type { ReactNode } from "react";
import { StudioProvider } from "@/features/autokit/video/components/studio/StudioProvider";
import { adminMetadata } from "../../admin-parts";
import type { SideNavGroup } from "@/features/autokit/shared/side-nav";
import { ToolShell } from "../tool-shell";

export const generateMetadata = () => adminMetadata("영상 분석");
export const maxDuration = 300; // 영상 직접 분석은 오래 걸린다

const BASE = "/admin/autokit/video";
const NAV: readonly SideNavGroup[] = [
  { items: [{ href: BASE, icon: "🏠", label: "바이럴 스튜디오 홈", exact: true }] },
  {
    title: "쇼츠 바이럴 파이프라인",
    items: [
      { step: 1, href: `${BASE}/search`, icon: "🔎", label: "쇼츠 떡상 검색", desc: "VPH & 대박 영상 탐지" },
      { step: 2, href: `${BASE}/analyze`, icon: "🧬", label: "바이럴 구조 해체", desc: "첫 3초 훅 & 락인 공식" },
      { step: 3, href: `${BASE}/ideate`, icon: "💡", label: "킬러 소재 발굴", desc: "새 소재 6종 제안" },
      { step: 4, href: `${BASE}/select`, icon: "🎯", label: "주제·전략 확정", desc: "타겟 시청층 & 훅 선택" },
      { step: 5, href: `${BASE}/script`, icon: "📝", label: "15·30·60s 대본", desc: "씬별 1문장 원칙 나레이션" },
      { step: 6, href: `${BASE}/prompts`, icon: "🎨", label: "9:16 비주얼 프롬프트", desc: "미드저니 & 영상 NLE 직결" },
    ],
  },
  {
    title: "설정 및 가이드",
    items: [
      { href: `${BASE}/settings`, icon: "🔑", label: "API키등록·플랫폼연동" },
      { href: `${BASE}/guide`, icon: "📖", label: "연동 & 사용 매뉴얼" },
      { href: `${BASE}/vault`, icon: "📚", label: "프롬프트 보관함" },
    ],
  },
];

export default function VideoLayout({ children }: { children: ReactNode }) {
  return (
    <ToolShell
      base={BASE}
      title="영상 분석"
      lead="잘된 쇼츠 찾기 → 구조 분석 → 소재 → 대본 → 이미지·영상 프롬프트 순서로 진행합니다."
      notice="등록한 본인 YouTube·AI 키로 호출되어 사용한 만큼 한도와 요금이 쓰입니다. 작업 프로젝트는 30일 뒤 지워집니다(프롬프트 보관함은 유지)."
      theme="ak-video"
      sub="Shorts Viral Studio"
      nav={NAV}
    >
      <StudioProvider>{children}</StudioProvider>
    </ToolShell>
  );
}
