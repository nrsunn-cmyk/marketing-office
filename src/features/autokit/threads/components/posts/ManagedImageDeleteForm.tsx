"use client";

import { useActionState } from "react";
import { deleteThreadsImageAction } from "@/features/autokit/threads/lib/actions/images";

export function ManagedImageDeleteForm({ path, label, url, retry }: {
  path: string;
  label: string;
  url: string;
  retry: boolean;
}) {
  const [message, action, pending] = useActionState(deleteThreadsImageAction, "");
  return (
    <form action={action} className="space-y-2 border-t border-neutral-200 py-3">
      <input type="hidden" name="path" value={path} />
      {retry ? <p className="text-sm">삭제 대기 · {label}</p> : (
        <a href={url} target="_blank" rel="noreferrer" className="break-all text-sm underline">{label} · 이미지 보기</a>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="confirm" required />
        이 이미지 주소를 외부에 공유하거나 사용한 적이 없습니다.
      </label>
      <button type="submit" disabled={pending} className="rounded border border-red-400 px-3 py-1 text-sm text-red-700 disabled:opacity-50">
        {pending ? "확인 중…" : retry ? "삭제 다시 시도" : "이미지 삭제"}
      </button>
      <p role="status" className="text-sm">{message}</p>
    </form>
  );
}
