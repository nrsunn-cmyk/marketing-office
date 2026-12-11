"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";

/** 앱은 떠난 화면을 숨긴 채 살려 둔다. 작성 화면은 원본처럼 떠나면 비운다(옛 글이 남아 다시 저장되는 것 방지). */
export function Fresh({ children }: { children: ReactNode }) {
  const [visit, setVisit] = useState(0);
  useEffect(() => () => setVisit((v) => v + 1), []);
  return <Fragment key={visit}>{children}</Fragment>;
}
