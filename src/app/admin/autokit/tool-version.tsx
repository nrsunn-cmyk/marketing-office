"use client";

import { TOOLS } from "./tool-links";

/** 도구 이름 옆 버전(원본 Sidebar 의 APP_VERSION). 도구 이름·버전은 머리말에 한 번만 보인다 */
export function ToolVersion({ base }: { base: string }) {
  const version = TOOLS.find((t) => t.base === base)?.version;
  return version ? <small style={{ fontSize: "0.55em", fontWeight: 600, marginLeft: 8, opacity: 0.8 }}>{version}</small> : null;
}
