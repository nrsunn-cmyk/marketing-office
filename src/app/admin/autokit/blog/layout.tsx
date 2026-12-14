import type { ReactNode } from "react";
import { adminMetadata } from "../../admin-parts";
import type { SideNavGroup } from "@/features/autokit/shared/side-nav";
import { ToolShell } from "../tool-shell";

export const generateMetadata = () => adminMetadata("블로그");

const BASE = "/admin/autokit/blog";
const NAV: readonly SideNavGroup[] = [
  { items: [{ href: `${BASE}/dashboard`, icon: "🏠", label: "대시보드" }] },
  {
    title: "발행 파이프라인",
    items: [
      { step: 1, href: `${BASE}/candidates`, icon: "🔍", label: "게시글 주제 수집", desc: "트렌드·키워드 기반 글감 수집" },
      { step: 2, href: `${BASE}/write/ai-form`, icon: "✏️", label: "AI 글쓰기", desc: "주제 입력 시 AI 초안 & 삽화 생성" },
      { step: 3, href: `${BASE}/posts`, icon: "📝", label: "게시글 관리", desc: "작성된 게시글 검수 및 블로그 발행" },
    ],
  },
  {
    title: "설정 및 매뉴얼",
    items: [
      { href: `${BASE}/settings`, icon: "🔑", label: "API키등록·플랫폼연동" },
      { href: `${BASE}/guide`, icon: "📖", label: "연동 & 사용 매뉴얼" },
    ],
  },
];

export default function BlogLayout({ children }: { children: ReactNode }) {
  return (
    <ToolShell
      base={BASE}
      title="블로그"
      lead="주제 수집 → AI 글·이미지 생성 → 검수 → 네이버 블로그 입력까지 한 번에 합니다."
      notice="글은 내 보관함에만 저장됩니다. 네이버 발행은 크롬 확장이 입력한 뒤 본인이 마지막 「발행」을 누를 때만 됩니다. AI 키는 사용한 만큼 요금이 나옵니다."
      theme="ak-blog"
      sub="플로우 위저드 블로그 퍼블리싱"
      light
      nav={NAV}
    >
      {children}
    </ToolShell>
  );
}
