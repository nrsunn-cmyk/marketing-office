import type { ReactNode } from "react";
import { adminMetadata } from "../../admin-parts";
import { ToolShell } from "../tool-shell";

export const generateMetadata = () => adminMetadata("음악 분석");

const BASE = "/admin/autokit/audio";

export default function AudioLayout({ children }: { children: ReactNode }) {
  return (
    <ToolShell
      base={BASE}
      title="음악 분석"
      lead="음원이나 녹음을 올리면 음악 분석 또는 화자별 회의록을 만듭니다."
      notice=""
      theme="ak-audio"
      frame=""
      body=""
    >
      {children}
    </ToolShell>
  );
}
