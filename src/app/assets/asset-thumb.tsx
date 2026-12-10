"use client";

import { useState } from "react";
import { mediaLoadFailed, videoPosterSrc, type ThumbMode } from "./library-model";
import s from "./assets.module.css";

/**
 * 자료 썸네일(16:10). 이미지는 그림, 영상은 첫 장면+재생 배지(재생은 상세 창), 음악은 표시만, 나머지는 형식 글자.
 * 서명 주소(10분)가 만료되거나 그림을 못 불러오면 형식 글자로 바꾼다(인계서 3절).
 * 그림은 옆 글(이름)이 설명하므로 읽기 프로그램에는 숨긴다.
 */
export function AssetThumb({ mode, src, tag, categoryLabel }: { mode: ThumbMode; src: string | null; tag: string; categoryLabel: string }) {
  const [broken, setBroken] = useState(false);
  const showImage = mode === "image" && src && !broken;
  const showVideo = mode === "video" && src && !broken;
  // 화면이 살아나기(hydration) 전에 실패하면 onError 를 놓친다(TS-03). 붙는 순간 이미 실패했는지 본다
  const checkFailed = (el: HTMLImageElement | HTMLVideoElement | null) => {
    if (el && mediaLoadFailed(el)) setBroken(true);
  };
  return (
    <span className={s.thumb} data-mode={showImage ? "image" : showVideo ? "video-frame" : mode === "image" || mode === "video" ? "tag" : mode} aria-hidden="true">
      {showImage ? (
        // 서명 주소는 다른 도메인이고 10분이면 끝나 next/image 최적화 대상이 아니다
        // eslint-disable-next-line @next/next/no-img-element
        <img ref={checkFailed} src={src} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
      ) : showVideo ? (
        <>
          {/* shortcut: 카드마다 영상 앞부분(metadata)만 받는다, 영상이 많아 느리면 서버 포스터 이미지로 바꾼다 */}
          <video ref={checkFailed} src={videoPosterSrc(src)} muted playsInline preload="metadata" tabIndex={-1} onError={() => setBroken(true)} />
          <span className={s.playBadge}>▶</span>
        </>
      ) : (
        <>
          <span className={s.thumbBadge}>{categoryLabel}</span>
          <span className={s.thumbTag}>{mode === "video" ? "▶" : mode === "audio" ? "♪" : tag}</span>
        </>
      )}
    </span>
  );
}
