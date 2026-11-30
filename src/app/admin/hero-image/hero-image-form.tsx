"use client";

import { useActionState } from "react";
import { HERO_IMAGE_TYPES } from "@/app/_components/nadaum-brand/hero-image";
import { EMPTY_FORM_STATE } from "../../_components/form-state";
import styles from "../../ui.module.css";
import { saveHeroImage } from "./actions";

export function HeroImageForm({ revision, isCustom }: { revision: number; isCustom: boolean }) {
  const [state, action, pending] = useActionState(saveHeroImage, EMPTY_FORM_STATE);

  return (
    <>
      <form action={action} className={styles.form} aria-label="대표 이미지 교체">
        <input type="hidden" name="revision" value={revision} />
        <input type="hidden" name="intent" value="upload" />
        <label htmlFor="hero-image-file">새 대표 이미지</label>
        <input id="hero-image-file" name="image" type="file" accept={HERO_IMAGE_TYPES.join(",")} required disabled={pending} />
        <p className={styles.muted}>JPG·PNG·WEBP, 2MB 이하. 16:9 이미지를 권장합니다.</p>
        <button className={styles.button} disabled={pending}>대표 이미지 저장</button>
      </form>
      {isCustom && (
        <form action={action}>
          <input type="hidden" name="revision" value={revision} />
          <input type="hidden" name="intent" value="restore" />
          <button className={styles.secondaryButton} disabled={pending}>기본 이미지로 되돌리기</button>
        </form>
      )}
      {pending && <p role="status">저장 중…</p>}
      {!pending && state.message && (
        <p className={state.ok ? styles.notice : styles.error} role={state.ok ? "status" : "alert"}>{state.message}</p>
      )}
    </>
  );
}
