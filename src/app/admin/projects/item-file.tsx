"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { isUploadMime, UPLOAD_ACCEPT, UPLOAD_MAX_BYTES } from "@/features/client-progress/contract";
import { putToSignedUrl } from "../../tasks/[taskId]/design-upload";
import styles from "../../ui.module.css";
import type { StepResult } from "./actions";

/** 관리자 공용 formatBytes 와 같은 표기(그 파일은 서버 전용이라 여기 따로 둔다) */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}KB`;
  return `${(n / 1024 / 1024).toFixed(1)}MB`;
}

/**
 * CLIENT-PROGRESS-01 P5 자료 한 개의 파일 칸(관리자). 올리기 = 예약 → 서명 주소로 PUT(실제 바이트 진행만) → 확정.
 * 파일 형식은 브라우저가 알려 준 값, 비어 있으면 확장자로 짐작한다(.hwp 등). 저장소·DB 가 다시 검사한다.
 */

/** 확장자 → 형식(브라우저가 type 을 비워 줄 때만 쓴다) */
const EXT_MIME: Record<string, string> = {
  hwp: "application/x-hwp",
  hwpx: "application/vnd.hancom.hwpx",
  zip: "application/zip",
  txt: "text/plain",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
};
export function mimeOf(file: { name: string; type: string }): string {
  if (file.type) return file.type;
  const ext = /\.([A-Za-z0-9]{1,8})$/.exec(file.name)?.[1]?.toLowerCase() ?? "";
  return EXT_MIME[ext] ?? "";
}

async function sha256Hex(file: Blob): Promise<string | null> {
  try {
    const d = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return null; // 확인 값은 선택(DB 는 크기·형식으로 대조한다)
  }
}

type Phase = { k: "idle" } | { k: "uploading"; loaded: number; total: number } | { k: "confirming" } | { k: "error"; text: string } | { k: "done" };

export function ItemFileControls({
  projectId,
  itemId,
  revision,
  fileName,
  fileBytes,
  begin,
  finish,
  fileUrl,
  apiKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
}: {
  projectId: string;
  itemId: string;
  revision: number;
  fileName: string | null;
  fileBytes: number | null;
  begin: (i: { itemId: string; fileName: string; mime: string; size: number }) => Promise<StepResult<{ uploadId: string; uploadUrl: string; expiresAt: string }>>;
  finish: (i: { projectId: string; uploadId: string; sha256: string | null; revision: number }) => Promise<StepResult<null>>;
  fileUrl: (itemId: string) => Promise<StepResult<{ url: string }>>;
  apiKey?: string;
}) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ k: "idle" });
  const busy = phase.k === "uploading" || phase.k === "confirming";

  async function upload(file: File) {
    const mime = mimeOf(file);
    if (!isUploadMime(mime)) return setPhase({ k: "error", text: "올릴 수 없는 파일 형식입니다(그림·PDF·문서·영상·음악·압축 파일만)." });
    if (file.size < 1 || file.size > UPLOAD_MAX_BYTES) return setPhase({ k: "error", text: "파일은 50MB 이하만 올릴 수 있습니다." });
    setPhase({ k: "uploading", loaded: 0, total: file.size });
    const sha = await sha256Hex(file);
    const b = await begin({ itemId, fileName: file.name, mime, size: file.size });
    if (!b.ok) return setPhase({ k: "error", text: b.message });
    const put = putToSignedUrl({ url: b.data.uploadUrl, file, mime, expiresAt: b.data.expiresAt, apiKey }, (loaded, total) => setPhase({ k: "uploading", loaded, total }));
    const out = await put.promise;
    if (!out.ok) return setPhase({ k: "error", text: out.reason === "expired" ? "올리기 유효 시간이 지났습니다. 다시 올려 주세요." : "파일을 올리지 못했습니다. 연결을 확인하고 다시 시도해 주세요." });
    setPhase({ k: "confirming" });
    const f = await finish({ projectId, uploadId: b.data.uploadId, sha256: sha, revision });
    if (!f.ok) return setPhase({ k: "error", text: f.message });
    setPhase({ k: "done" });
    router.refresh();
  }

  async function download() {
    const r = await fileUrl(itemId);
    if (!r.ok) return setPhase({ k: "error", text: r.message });
    window.location.assign(r.data.url);
  }

  return (
    <div className={styles.field}>
      {fileName ? (
        <p>
          붙은 파일: {fileName}
          {fileBytes ? ` (${formatBytes(fileBytes)})` : ""}{" "}
          <button type="button" className={styles.secondaryButton} onClick={download} disabled={busy}>
            받기
          </button>
        </p>
      ) : null}
      <label htmlFor={`file-${itemId}`}>{fileName ? "파일 바꾸기" : "파일 올리기"}(50MB 이하, 올리면 링크는 지워집니다)</label>
      <input
        id={`file-${itemId}`}
        type="file"
        accept={UPLOAD_ACCEPT}
        disabled={busy}
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (f) void upload(f);
        }}
      />
      <p role="status" aria-live="polite" className={phase.k === "error" ? styles.error : styles.muted}>
        {phase.k === "uploading"
          ? `${formatBytes(phase.loaded)} / ${formatBytes(phase.total)} 올리는 중…`
          : phase.k === "confirming"
            ? "확인하는 중…"
            : phase.k === "error"
              ? phase.text
              : phase.k === "done"
                ? "파일을 붙였습니다."
                : ""}
      </p>
    </div>
  );
}
