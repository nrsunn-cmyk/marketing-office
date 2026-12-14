"use client";

import { useEffect, useRef, useState } from "react";
import { IMAGE_ANALYSIS_CONSENT_HINT, IMAGE_ANALYSIS_CONSENT_LABEL, IMAGE_ANALYSIS_PRIVACY_NOTICE, IMAGE_ANALYSIS_SEND_NOTICE } from "@/domain/image-analysis/copy";
import { analyzeImageAction } from "@/features/image-analysis/actions";
import { ActionForm } from "../../../_components/action-form";
import styles from "../../../ui.module.css";

export interface ImageAnalysisChoice {
  provider: string;
  label: string;
  models: { id: string; label: string; note: string }[];
}

/**
 * 분석 실행 폼(IMAGE-ANALYSIS-CONSENT-01, AGY 문구·상태 주인님 승인).
 * 배치: 전송·주의 안내 → [필수] 확인 칸(기본 미체크) → 보조 안내 → 분석하기.
 * 체크 전에는 분석하기를 비활성(이유는 보조 안내와 연결). 화면을 건너뛴 요청은 서버가 같은 오류 문구로 거절한다.
 */
export function ImageAnalysisForm({ assetId, choices, defaultChoice }: { assetId: string; choices: ImageAnalysisChoice[]; defaultChoice: string }) {
  const [consent, setConsent] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  // 성공하면 ActionForm 이 폼을 초기화한다. 그때 확인 칸도 풀리므로 상태를 맞춰 다시 비활성으로
  useEffect(() => {
    const form = box.current?.form;
    const onReset = () => setConsent(false);
    form?.addEventListener("reset", onReset);
    return () => form?.removeEventListener("reset", onReset);
  }, []);
  return (
    <ActionForm action={analyzeImageAction} submitLabel="분석하기" pendingLabel="분석 중…" blocked={!consent} blockedReasonId="img-consent-hint">
      <input type="hidden" name="assetId" value={assetId} />
      <label className={styles.field}>
        AI 모델
        <select name="choice" defaultValue={defaultChoice}>
          {choices.map((c) => (
            <optgroup key={c.provider} label={c.label}>
              {c.models.map((m) => (
                <option key={m.id} value={`${c.provider}:${m.id}`}>
                  {m.label} · {m.note}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <p className={styles.muted}>
        {IMAGE_ANALYSIS_SEND_NOTICE}
        <br />
        {IMAGE_ANALYSIS_PRIVACY_NOTICE}
      </p>
      <label>
        <input ref={box} type="checkbox" name="consent" value="yes" checked={consent} onChange={(e) => setConsent(e.target.checked)} aria-describedby="img-consent-hint" />{" "}
        {IMAGE_ANALYSIS_CONSENT_LABEL}
      </label>
      <p id="img-consent-hint" className={styles.muted}>
        {IMAGE_ANALYSIS_CONSENT_HINT}
      </p>
    </ActionForm>
  );
}
