"use client";

import { useState } from "react";
import styles from "./video.module.css";

export function PptxForm({ projectId, videoId, images }: {
  projectId: string; videoId: string; images: Array<{ id: string; name: string }>;
}) {
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ slideCount: number; details: string[] }>();
  const [error, setError] = useState("");
  async function request(download: boolean) {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    if (!download) setPreview(undefined);
    try {
      const query = new URLSearchParams({ video: videoId, mode: download ? "download" : "preview" });
      const response = await fetch(`/projects/${projectId}/ad-video/pptx?${query}`, { method: "POST", body: file });
      if (!response.ok) {
        const result = await response.json();
        setError([result.error, ...(result.details ?? [])].join("\n"));
      } else if (download) {
        const url = URL.createObjectURL(await response.blob());
        const link = document.createElement("a");
        link.href = url;
        link.download = "ad-video.pptx";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 30_000);
      } else {
        setPreview(await response.json());
      }
    } catch {
      setError("제안서 요청이 중단됐습니다. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  return <section className={styles.form} aria-label="제안서 파일 만들기">
    {images.length > 0 && <details>
      <summary>설정 파일에 쓸 이미지 ID</summary>
      <p>자료실 이미지의 <code>assetId</code>와 판 번호 <code>1</code>을 설정 파일에 입력하세요.</p>
      <ul>{images.map(image => <li key={image.id}>{image.name} · <code>{image.id}</code></li>)}</ul>
    </details>}
    <label>제안서 설정 파일 (JSON)
      <input type="file" accept=".json,application/json" disabled={busy} onChange={event => {
        setFile(event.target.files?.[0]);
        setPreview(undefined);
        setError("");
      }} />
    </label>
    <div className={styles.buttons}>
      <button type="button" onClick={() => void request(false)} disabled={!file || busy}>출력 전 확인</button>
      <button type="button" onClick={() => void request(true)} disabled={!preview || busy}>PPTX 생성 및 내려받기</button>
    </div>
    {busy && <p role="status">제안서를 확인하는 중…</p>}
    {error && <p role="alert" style={{ whiteSpace: "pre-wrap" }}>{error}</p>}
    {preview && <div role="status">
      <p>총 {preview.slideCount}장. 최종 PPTX는 프로젝트 자료에 올려 승인할 판에 연결해 주세요.</p>
      {preview.details.length > 0 && <ul>{preview.details.map((detail, index) => <li key={index}>{detail}</li>)}</ul>}
    </div>}
  </section>;
}
