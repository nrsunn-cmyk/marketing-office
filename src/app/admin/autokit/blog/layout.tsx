import type { ReactNode } from "react";
import { adminMetadata } from "../../admin-parts";
import BlogSidebar from "@/features/autokit/blog/components/layout/BlogSidebar";
import { ToolShell } from "../tool-shell";

export const generateMetadata = () => adminMetadata("블로그");

const BASE = "/admin/autokit/blog";

export default function BlogLayout({ children }: { children: ReactNode }) {
  return (
    <ToolShell
      base={BASE}
      title="블로그"
      lead="주제 수집 → AI 글·이미지 생성 → 검수 → 네이버 블로그 입력까지 한 번에 합니다."
      notice="글은 내 보관함에만 저장됩니다. 네이버 발행은 크롬 확장이 입력한 뒤 본인이 마지막 「발행」을 누를 때만 됩니다. AI 키는 사용한 만큼 요금이 나옵니다."
      theme="ak-blog"
      Sidebar={BlogSidebar}
      frame="flex min-h-screen flex-col md:flex-row"
      body="min-w-0 flex-1 bg-[#12101f]"
    >
      {children}
    </ToolShell>
  );
}
