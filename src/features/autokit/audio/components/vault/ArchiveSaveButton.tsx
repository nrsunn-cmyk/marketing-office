"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { audioArchives, audioVaultHref } from "../../lib/archives-client";
import type { AnalysisResult } from "../../lib/types";

export function ArchiveSaveButton({ result, fileName, submissionId, onReset }: {
  result: AnalysisResult; fileName: string; submissionId: string; onReset: () => void;
}) {
  const running = useRef(false);
  const saved = useRef(false);
  const [state, setState] = useState<"failed" | "saving" | "saved">("saving");
  const [error, setError] = useState("");

  const save = useCallback(async () => {
    if (running.current || saved.current) return;
    running.current = true;
    setState("saving");
    setError("");
    try {
      await audioArchives.save(fileName, result, submissionId);
      saved.current = true;
      setState("saved");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "보관함 저장에 실패했습니다. 다시 시도해 주세요.");
      setState("failed");
    } finally {
      running.current = false;
    }
  }, [fileName, result, submissionId]);

  useEffect(() => {
    const start = setTimeout(() => { void save(); }, 0);
    return () => clearTimeout(start);
  }, [save]);

  return <section aria-label="분석 결과 보관" className="space-y-2 rounded-2xl border border-[#1a2333] bg-[#0d121f] p-4">
    <div className="flex flex-wrap items-center gap-3">
      {state === "saving" && <span role="status" className="text-sm text-slate-200">보관함에 저장 중…</span>}
      {state === "saved" && <span role="status" className="rounded-full border border-emerald-400/40 px-3 py-1 text-sm text-emerald-200">
        <span aria-hidden="true">✅ </span>보관함에 저장됨
      </span>}
      {state === "failed" && <button type="button" onClick={() => void save()}
        className="rounded-lg bg-indigo-700 px-3 py-2 text-sm font-semibold text-white">저장 다시 시도</button>}
      <Link href={audioVaultHref} className="text-sm text-indigo-200 underline">보관함에서 보기</Link>
      <button type="button" onClick={onReset} className="rounded-lg border border-indigo-400/50 px-3 py-2 text-sm text-indigo-100">새 파일 분석</button>
    </div>
    {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
  </section>;
}
