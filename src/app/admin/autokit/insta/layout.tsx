import type { ReactNode } from "react";
import { adminMetadata } from "../../admin-parts";
import type { SideNavGroup } from "@/features/autokit/shared/side-nav";
import { ToolShell } from "../tool-shell";

export const generateMetadata = () => adminMetadata("인스타");
export const maxDuration = 300; // 여러 장 게시는 Meta 처리를 기다린다

const BASE = "/admin/autokit/insta";
const NAV: readonly SideNavGroup[] = [
  { items: [{ href: `${BASE}/dashboard`, icon: "🏠", label: "대시보드" }] },
  {
    title: "포스팅 파이프라인",
    items: [
      { step: 1, href: `${BASE}/candidates`, icon: "📰", label: "게시글 주제 수집", desc: "HTTP/RSS/Perplexity 소재 발굴" },
      { step: 2, href: `${BASE}/posts`, icon: "📸", label: "게시글 관리", desc: "AI 캡션·이미지 생성 및 게시" },
    ],
  },
  {
    title: "도움말 & 설정",
    items: [
      { href: `${BASE}/settings`, icon: "🔑", label: "API키등록·플랫폼연동" },
      { href: `${BASE}/guide`, icon: "📖", label: "연동 & 사용 매뉴얼" },
    ],
  },
];

export default function InstaLayout({ children }: { children: ReactNode }) {
  return (
    <ToolShell
      base={BASE}
      title="인스타"
      lead="주제 수집 → AI 캡션·이미지 생성 → 즉시·예약 게시까지 한 번에 합니다."
      notice="「즉시 게시」와 예약 글은 연결한 본인 인스타그램 계정에 실제로 올라갑니다. AI 키는 사용한 만큼 요금이 나옵니다."
      theme="ak-insta"
      sub="Instagram Auto Posting"
      nav={NAV}
    >
      {children}
    </ToolShell>
  );
}
