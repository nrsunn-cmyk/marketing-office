import type { ReactNode } from "react";
import { adminMetadata } from "../../admin-parts";
import { ToolShell } from "../tool-shell";

export const generateMetadata = () => adminMetadata("쓰레드");
export const maxDuration = 300; // 여러 장 게시는 Meta 처리를 기다린다

const BASE = "/admin/autokit/threads";
const ITEMS = [
  { href: `${BASE}/dashboard`, label: "대시보드" },
  { href: `${BASE}/candidates`, label: "게시글 주제 수집" },
  { href: `${BASE}/posts/new`, label: "새 게시글 작성" },
  { href: `${BASE}/posts`, label: "게시글 관리" },
  { href: `${BASE}/guide`, label: "사용 매뉴얼" },
  { href: `${BASE}/settings`, label: "API 키·계정 연동" },
];

export default function ThreadsLayout({ children }: { children: ReactNode }) {
  return (
    <ToolShell
      base={BASE}
      title="쓰레드"
      lead="주제 수집 → AI 글·이미지 생성 → 즉시·예약 게시까지 한 번에 합니다."
      notice="「즉시 게시」와 예약 글은 연결한 본인 Threads 계정에 실제로 올라갑니다. AI 키는 사용한 만큼 요금이 나옵니다."
      theme="ak-threads"
      items={ITEMS}
    >
      {children}
    </ToolShell>
  );
}
