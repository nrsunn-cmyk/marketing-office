import type { ReactNode } from "react";
import "./autokit.css";

/** 자동화 도구(AUTOKIT-RESTORE-01) 공통: 이 아래 화면에서만 Tailwind 를 불러온다 */
export default function AutokitLayout({ children }: { children: ReactNode }) {
  return children;
}
