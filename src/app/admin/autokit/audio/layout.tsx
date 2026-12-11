import type { ReactNode } from "react";
import { adminMetadata } from "../../admin-parts";
import { ToolShell } from "../tool-shell";

export const generateMetadata = () => adminMetadata("음악 분석");

const BASE = "/admin/autokit/audio";
const ITEMS = [
  { href: BASE, label: "음악·음성 분석" },
  { href: `${BASE}/guide`, label: "사용 매뉴얼" },
];

export default function AudioLayout({ children }: { children: ReactNode }) {
  return (
    <ToolShell
      base={BASE}
      title="음악 분석"
      lead="음원이나 녹음을 올리면 음악 분석 또는 화자별 회의록을 만듭니다."
      notice="등록한 본인 Gemini 키로 호출되어 사용한 만큼 요금이 나옵니다. 결과는 저장되지 않으니 화면을 떠나기 전에 복사해 두세요."
      theme="ak-audio"
      items={ITEMS}
    >
      {children}
    </ToolShell>
  );
}
