import type { ReactNode } from "react";
import { adminMetadata } from "../../admin-parts";
import type { SideNavGroup } from "@/features/autokit/shared/side-nav";
import { ToolShell } from "../tool-shell";

export const generateMetadata = () => adminMetadata("쓰레드");
export const maxDuration = 300; // 여러 장 게시는 Meta 처리를 기다린다

const BASE = "/admin/autokit/threads";
const NAV: readonly SideNavGroup[] = [
  { items: [{ href: `${BASE}/dashboard`, icon: "🏠", label: "대시보드" }] },
  {
    title: "작업 파이프라인",
    items: [
      { step: 1, href: `${BASE}/candidates`, icon: "🔍", label: "게시글 주제 수집", desc: "RSS·트렌드 키워드 수집 및 AI 요약" },
      { step: 2, href: `${BASE}/posts`, icon: "📝", label: "게시글 관리", desc: "AI 캡션 작성, 이미지 조립, 즉시/예약 발행" },
    ],
  },
  {
    title: "도움말 & 설정",
    items: [
      { href: `${BASE}/guide`, icon: "📖", label: "연동 & 사용 매뉴얼" },
      { href: `${BASE}/settings`, icon: "🔑", label: "API키등록·플랫폼연동" },
    ],
  },
];

export default function ThreadsLayout({ children }: { children: ReactNode }) {
  return (
    <ToolShell
      base={BASE}
      title="쓰레드"
      lead="주제 수집 → AI 글·이미지 생성 → 즉시·예약 게시까지 한 번에 합니다."
      notice="「즉시 게시」와 예약 글은 연결한 본인 Threads 계정에 실제로 올라갑니다. AI 키는 사용한 만큼 요금이 나옵니다."
      theme="ak-threads"
      sub="Meta Threads Auto Posting"
      nav={NAV}
    >
      {children}
    </ToolShell>
  );
}
