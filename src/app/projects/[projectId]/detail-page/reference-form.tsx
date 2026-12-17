"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  checkDetailPageCapture, MAX_DIRECTION_LENGTH, MAX_STRUCTURE_LENGTH, withDetailPageReference,
} from "@/features/detail-page/reference";
import styles from "../../../ui.module.css";
import { Planner } from "./planner";
import type { getDetailPageContext } from "@/features/detail-page/server";

function makeBrief(title: string, form: FormData, captureName?: string) {
  return withDetailPageReference({ title }, {
    captureName,
    structure: String(form.get("structure") ?? ""),
    direction: String(form.get("direction") ?? ""),
  });
}

export function ReferenceForm({ title, profile }: Pick<NonNullable<Awaited<ReturnType<typeof getDetailPageContext>>>, "title" | "profile">) {
  const [brief, setBrief] = useState<ReturnType<typeof makeBrief> | null>(null);
  const [image, setImage] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (image) return () => URL.revokeObjectURL(image);
  }, [image]);

  function clear() {
    setBrief(null);
    setImage(null);
    setError("");
  }

  async function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get("capture");
    clear();
    if (!(file instanceof File) || !file.name) {
      setBrief(makeBrief(title, form));
      return;
    }
    setBusy(true);
    try {
      const result = await checkDetailPageCapture(file);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      const blob = new Blob([file], { type: result.mime });
      const bitmap = await createImageBitmap(blob);
      bitmap.close();
      setImage(URL.createObjectURL(blob));
      setBrief(makeBrief(title, form, result.fileName));
    } catch {
      setError("이미지를 열 수 없습니다. 다른 캡처를 선택해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  const reference = brief && "reference" in brief ? brief.reference : null;
  return (
    <>
    <section className={styles.section}>
      <h2 className={styles.subtitle}>2. 참고할 요소 입력</h2>
      <p className={styles.muted}>필요한 항목만 입력하세요. 캡처와 메모는 이 화면에서만 확인하며 저장되지 않습니다.</p>
      <form method="post" className={styles.form} onSubmit={preview} onChange={clear} onReset={clear}>
        <div className={styles.field}>
          <label htmlFor="capture">화면 캡처 (선택)</label>
          <input id="capture" name="capture" type="file" accept="image/png,image/jpeg,image/webp"
            disabled={busy} aria-describedby="capture-help" style={{ maxWidth: "100%" }} />
          <span id="capture-help" className={styles.muted}>PNG, JPEG, WebP · 최대 5MB</span>
        </div>
        <div className={styles.field}>
          <label htmlFor="structure">구조 요약 (선택)</label>
          <textarea id="structure" name="structure" disabled={busy} maxLength={MAX_STRUCTURE_LENGTH}
            placeholder="예: 첫 화면에 제품 사진을 넣고 아래에 사용법 소개" />
        </div>
        <div className={styles.field}>
          <label htmlFor="direction">반영할 방향 (선택)</label>
          <textarea id="direction" name="direction" disabled={busy} maxLength={MAX_DIRECTION_LENGTH}
            placeholder="예: 여백을 넓게 두고 핵심 특징을 강조" />
        </div>
        <div className={styles.row}>
          <button className={styles.button} disabled={busy}>{busy ? "캡처 확인 중…" : "입력 요약 보기"}</button>
          <button className={styles.secondaryButton} type="reset" disabled={busy}>입력 지우기</button>
        </div>
      </form>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <div role="status" style={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>
        {brief && !reference && <p>추가한 참고 자료가 없습니다.</p>}
        {reference && (
          <>
            <h3>{title} · 입력 요약</h3>
            {reference.structure && <p>구조 · {reference.structure}</p>}
            {reference.direction && <p>방향 · {reference.direction}</p>}
            {reference.capture && image && (
              <>
                <p>직접 확인할 캡처 · {reference.capture.name}</p>
                {/* 브라우저에서만 유효한 로컬 이미지 주소를 사용한다. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={image} alt="선택한 화면 캡처" style={{ maxWidth: "100%", maxHeight: 360 }} />
              </>
            )}
          </>
        )}
      </div>
    </section>
    <Planner profile={profile} reference={[reference?.structure, reference?.direction].filter(Boolean).join("\n")} />
    </>
  );
}
