"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

/**
 * 편집기의 '저장하지 않은 변경'을 같은 구역의 다른 단추에 알린다.
 * 견적 확정(UX-SCENARIO-AUDIT-07 Q1)과 PPT 내려받기(UX-SCENARIO-AUDIT-08 X1)가 쓴다.
 * 감싼 Provider 가 없으면 알리기는 아무 일도 하지 않고, 읽기는 늘 false 다.
 */
const UnsavedContext = createContext<{ unsaved: boolean; report: (unsaved: boolean) => void } | null>(null);

export function UnsavedProvider({ children }: { children: ReactNode }) {
  const [unsaved, report] = useState(false);
  return <UnsavedContext.Provider value={{ unsaved, report }}>{children}</UnsavedContext.Provider>;
}

/** 편집기가 쓴다: 값이 바뀔 때마다 Provider 에 알린다 */
export function useReportUnsaved(unsaved: boolean): void {
  const report = useContext(UnsavedContext)?.report;
  useEffect(() => {
    report?.(unsaved);
  }, [report, unsaved]);
}

export function useUnsaved(): boolean {
  return useContext(UnsavedContext)?.unsaved ?? false;
}

/** 저장하지 않은 변경이 있을 때만 경고 한 줄 */
export function UnsavedNote({ text, className, marker }: { text: string; className: string; marker: string }) {
  const unsaved = useUnsaved();
  if (!unsaved) return null;
  return (
    <p className={className} role="status" {...{ [`data-${marker}`]: "" }}>
      {text}
    </p>
  );
}
