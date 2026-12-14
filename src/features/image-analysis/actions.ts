"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/app/_components/form-state";
import { analyzeImage } from "./server";

const input = z.object({
  assetId: z.uuid(),
  choice: z.string().regex(/^[a-z]+:[a-z0-9.-]+$/).optional(),
});

/** 자료실 이미지 AI 분석 실행(AUTOKIT-IMG-IMPL-01). 결과는 화면이 기록에서 다시 읽는다 */
export async function analyzeImageAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const p = input.safeParse({ assetId: fd.get("assetId"), choice: fd.get("choice") || undefined });
  if (!p.success) return { message: "잘못된 요청입니다." };
  const [provider, model] = p.data.choice ? p.data.choice.split(":") : [undefined, undefined];
  // 확인 칸(name="consent" value="yes")을 체크한 경우만 true. 서버 함수가 다시 확인한다
  const r = await analyzeImage(p.data.assetId, { provider, model, consent: fd.get("consent") === "yes" });
  if (!r.ok) return { message: r.message };
  refresh();
  return { ok: true, message: r.data.reused ? "10분 안에 같은 분석이 있어 그 결과를 보여 드립니다." : "이미지 분석을 마쳤습니다." };
}
