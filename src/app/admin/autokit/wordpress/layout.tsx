import type { ReactNode } from "react";
import { adminMetadata } from "../../admin-parts";
import { Sidebar } from "@/features/autokit/wordpress/components/layout/Sidebar";
import { ToolShell } from "../tool-shell";

export const generateMetadata = () => adminMetadata("워드프레스");

const BASE = "/admin/autokit/wordpress";

export default function WordpressLayout({ children }: { children: ReactNode }) {
  return (
    <ToolShell
      base={BASE}
      title="워드프레스"
      lead="글감 수집 → AI 원고·이미지 → 워드프레스·구글 블로그에 초안·바로 발행·예약 발행까지 한 번에 합니다."
      notice="「바로 발행」과 예약 글은 연결한 본인 워드프레스·구글 블로그에 실제로 올라갑니다. AI 키는 사용한 만큼 요금이 나옵니다."
      theme="ak-wp"
      Sidebar={Sidebar}
      frame="min-h-screen md:flex"
      body="min-w-0 flex-1 overflow-x-clip px-4 py-6 md:px-8 md:py-8"
    >
      {/* 원본 (dashboard)/layout 의 본문 폭 그대로 */}
      <div className="mx-auto max-w-[1200px]">{children}</div>
    </ToolShell>
  );
}
