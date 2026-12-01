"use server";

import { refresh } from "next/cache";
import { saveChannelOptions } from "@/features/execution/channel-settings";
import type { FormState } from "../../../_components/form-state";

/**
 * DEC24-CHANNEL-UI-01: 허용 범위·외부 계정 ID·성과 자동 수집 저장 → Backend 계약 saveChannelOptions(2218b7a).
 * 입력 확인·감사 기록·유료 채널 한도 검사는 계약 함수와 DB 가 한다. 외부 계정 ID 원문은 기록·응답하지 않는다(가린 값만 화면에).
 */
export async function saveChannelOptionsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const s = (k: string) => {
    const v = fd.get(k);
    return typeof v === "string" ? v : "";
  };
  const r = await saveChannelOptions({
    channel: s("channel"),
    accessScope: s("accessScope"),
    externalAccountId: s("externalAccountId"),
    metricsSchedule: s("metricsSchedule"),
  });
  if (!r.ok) return { message: r.message };
  refresh();
  return { ok: true, message: "허용 범위와 성과 수집 설정을 저장했습니다." };
}
