import { z } from "zod";
import type { QuoteDraft } from "@/domain/quote/form";

/**
 * TASK-RESULT-SHAPE(Backend 확인: 견적 결과도 같은 오류 가능): artifact_versions.content 는 RPC 가 형식을 검사하지 않으므로
 * 견적 화면은 저장된 초안(form)·합계(totals)를 읽기 전에 다시 검사한다. 형식이 다르면 null.
 */
const quoteDraftSchema = z.object({
  taxMode: z.enum(["EXCLUSIVE", "INCLUSIVE", "NO_TAX"]),
  taxRateBasisPoints: z.number(),
  issueDate: z.string().nullable(),
  validUntil: z.string().nullable(),
  paymentTerms: z.string().nullable(),
  notes: z.string().nullable(),
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.string().nullable(),
      quantityHundredths: z.number().nullable(),
      unitPriceWon: z.number().nullable(),
      freeItemConfirmed: z.boolean(),
      zeroAmountConfirmed: z.boolean(),
    }),
  ),
});

const quoteResultSchema = z.object({
  form: quoteDraftSchema,
  totals: z.object({ totalWon: z.number(), isFinalizable: z.boolean() }),
});

export type QuoteResultView = { form: QuoteDraft; totals: { totalWon: number; isFinalizable: boolean } };

export function readQuoteResult(content: unknown): QuoteResultView | null {
  const r = quoteResultSchema.safeParse(content);
  return r.success ? r.data : null;
}

export const QUOTE_RESULT_COPY = {
  unreadableForm: "저장된 견적 초안이 화면에 표시할 수 없는 형식이라 빈 양식으로 열었습니다. 다시 작성해 저장하면 새 버전으로 저장됩니다.",
  unreadableFinal: "저장된 초안을 읽을 수 없어 확정할 수 없습니다. 위에서 견적을 다시 작성해 저장해 주세요.",
} as const;
