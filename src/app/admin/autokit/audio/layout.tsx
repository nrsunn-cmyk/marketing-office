import type { ReactNode } from "react";
import { adminMetadata } from "../../admin-parts";
import type { SideNavGroup } from "@/features/autokit/shared/side-nav";
import { ToolShell } from "../tool-shell";

export const generateMetadata = () => adminMetadata("음악 분석");

const BASE = "/admin/autokit/audio";
const NAV: readonly SideNavGroup[] = [
  { items: [{ href: BASE, icon: "🎧", label: "음악·음성 분석", exact: true }] },
  {
    title: "분석 순서",
    items: [
      { step: 1, label: "오디오 파일 등록", desc: "WAV, MP3, M4A, FLAC 등 음원 업로드" },
      { step: 2, label: "Gemini 멀티모달 분석", desc: "화자 분리, 포렌식, 4대 스템, Suno 역설계" },
      { step: 3, label: "회의록 & 프롬프트 추출", desc: "마크다운 회의록 및 프롬프트 원클릭 복사" },
    ],
  },
  { title: "도움말", items: [{ href: `${BASE}/guide`, icon: "📖", label: "연동 & 사용 매뉴얼" }] },
];

export default function AudioLayout({ children }: { children: ReactNode }) {
  return (
    <ToolShell
      base={BASE}
      title="음악 분석"
      lead="음원이나 녹음을 올리면 음악 분석 또는 화자별 회의록을 만듭니다."
      notice="등록한 본인 Gemini 키로 호출되어 사용한 만큼 요금이 나옵니다. 결과는 저장되지 않으니 화면을 떠나기 전에 복사해 두세요."
      theme="ak-audio"
      sub="음악 분석 · Suno v6"
      nav={NAV}
    >
      {children}
    </ToolShell>
  );
}
