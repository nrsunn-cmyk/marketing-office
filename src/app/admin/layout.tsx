import type { ReactNode } from "react";
import ad from "./admin.module.css";

/** 관리자도 업무실과 같은 테마 선택을 따른다. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div data-admin-console="" className={ad.theme}>
      {children}
    </div>
  );
}
