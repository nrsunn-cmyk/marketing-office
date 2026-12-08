"use client";

import { useState } from "react";
import type { ThumbMode } from "./library-model";
import s from "./assets.module.css";

/**
 * 자료 썸네일(16:10). 이미지는 그림, 영상·음악은 표시만(재생은 상세 창), 나머지는 형식 글자.
 * 서명 주소(10분)가 만료되거나 그림을 못 불러오면 형식 글자로 바꾼다(인계서 3절).
 * 그림은 옆 글(이름)이 설명하므로 읽기 프로그램에는 숨긴다.
 */
export function AssetThumb({ mode, src, tag, categoryLabel }: { mode: ThumbMode; src: string | null; tag: string; categoryLabel: string }) {
  const [broken, setBroken] = useState(false);
  const showImage = mode === "image" && src && !broken;
  return (
    <span className={s.thumb} data-mode={showImage ? "image" : mode === "image" ? "tag" : mode} aria-hidden="true">
      {showImage ? (
        // 서명 주소는 다른 도메인이고 10분이면 끝나 next/image 최적화 대상이 아니다
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
      ) : (
        <>
          <span className={s.thumbBadge}>{categoryLabel}</span>
          <span className={s.thumbTag}>{mode === "video" ? "▶" : mode === "audio" ? "♪" : tag}</span>
        </>
      )}
    </span>
  );
}
