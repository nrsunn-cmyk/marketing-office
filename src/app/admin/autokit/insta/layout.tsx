import type { ReactNode } from "react";
import { adminMetadata } from "../../admin-parts";
import { Sidebar } from "@/features/autokit/insta/components/layout/Sidebar";
import { ToolShell } from "../tool-shell";

export const generateMetadata = () => adminMetadata("인스타");
export const maxDuration = 300; // 여러 장 게시는 Meta 처리를 기다린다

const BASE = "/admin/autokit/insta";

export default function InstaLayout({ children }: { children: ReactNode }) {
  return (
    <ToolShell
      base={BASE}
      title="인스타"
      lead="주제 수집 → AI 캡션·이미지 생성 → 즉시·예약 게시까지 한 번에 합니다."
      notice="「즉시 게시」와 예약 글은 연결한 관리자 공용 인스타그램 계정에 실제로 올라갑니다. AI 키는 사용한 만큼 요금이 나옵니다."
      theme="ak-insta"
      Sidebar={Sidebar}
      frame="flex min-h-screen flex-col md:flex-row bg-[#0d0f17] text-slate-100"
      body="flex-1 p-4 md:p-8 min-w-0"
    >
      {children}
    </ToolShell>
  );
}
