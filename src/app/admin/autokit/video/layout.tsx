import type { ReactNode } from "react";
import { StudioProvider } from "@/features/autokit/video/components/studio/StudioProvider";
import { adminMetadata } from "../../admin-parts";
import { ToolShell } from "../tool-shell";

export const generateMetadata = () => adminMetadata("영상 분석");
export const maxDuration = 300; // 영상 직접 분석은 오래 걸린다

const BASE = "/admin/autokit/video";

export default function VideoLayout({ children }: { children: ReactNode }) {
  return (
    <ToolShell
      base={BASE}
      title="영상 분석"
      lead="잘된 쇼츠 찾기 → 구조 분석 → 소재 → 대본 → 이미지·영상 프롬프트 순서로 진행합니다."
      notice=""
      theme="ak-video"
      frame="bg-[#1f131a] text-[#e8d8e0]"
      body="mx-auto w-full min-w-0 max-w-6xl flex-1 p-4 md:p-8"
    >
      <StudioProvider>{children}</StudioProvider>
    </ToolShell>
  );
}
