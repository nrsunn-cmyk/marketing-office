import { z } from "zod";
import { logoBriefInputSchema, type LogoBriefFormInput } from "@/contracts";

/**
 * TASK-RESULT-SHAPE-FRONT-GUARD-01(Tester QA-TASK-RESULT-SHAPE-01 D-RS1):
 * artifact_versions.content 는 RPC record_generation 이 형식 검사 없이 받으므로, 로고 작업 화면은 읽기 전에 다시 검사한다.
 * 형식이 다르면 결과 영역만 안내로 바꾸고 입력·다시 만들기·버전 기록은 그대로 쓴다.
 */
const logoResultSchema = z.object({
  brief: z.string(),
  imagePrompt: z.string(),
  missingInformation: z.array(z.object({ label: z.string() })),
});

export type LogoResultView = z.infer<typeof logoResultSchema>;

/** 결과 화면이 읽는 필드(brief·imagePrompt·missingInformation)가 맞을 때만 값을 준다 */
export function readLogoResult(content: unknown): LogoResultView | null {
  const r = logoResultSchema.safeParse(content);
  return r.success ? r.data : null;
}

/** 지난 입력(content.input)이 로고 입력 형식에 맞을 때만 돌려준다. 아니면 null(프로필 기본값을 쓴다) */
export function readLastLogoInput(content: unknown): LogoBriefFormInput | null {
  if (typeof content !== "object" || content === null || !("input" in content)) return null;
  const r = logoBriefInputSchema.safeParse(content.input);
  return r.success ? r.data : null;
}

export const LOGO_RESULT_COPY = {
  unreadable:
    "이 버전의 결과는 화면에 표시할 수 없는 형식입니다. 왼쪽 ‘로고 입력’에서 다시 만들거나, 아래 버전 기록에서 다른 버전을 열어 주세요.",
} as const;
