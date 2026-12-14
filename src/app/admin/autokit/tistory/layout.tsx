import type { ReactNode } from "react";
import { adminMetadata } from "../../admin-parts";
import TistorySidebar from "@/features/autokit/tistory/components/layout/TistorySidebar";
import { ToolShell } from "../tool-shell";

export const generateMetadata = () => adminMetadata("티스토리");

const BASE = "/admin/autokit/tistory";

export default function TistoryLayout({ children }: { children: ReactNode }) {
  return (
    <ToolShell
      base={BASE}
      title="티스토리"
      lead="주제 수집 → AI 글·이미지 생성 → 검수 → 티스토리 입력·발행까지 한 번에 합니다."
      notice="글은 내 보관함에만 저장됩니다. 티스토리 입력·발행은 크롬 확장이 합니다(자동 발행은 본인이 고른 원고만). AI 키는 사용한 만큼 요금이 나옵니다."
      theme="ak-tistory"
      Sidebar={TistorySidebar}
      frame="flex min-h-screen w-full flex-col md:flex-row"
      body="min-w-0 flex-1 overflow-x-hidden bg-[#17120d]"
    >
      {children}
    </ToolShell>
  );
}
