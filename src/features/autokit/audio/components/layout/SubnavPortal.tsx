"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** 관리자 음악 분석 화면의 작업 메뉴와 설정 메뉴 자리 */
export const AUDIO_SUBNAV_SLOT = "admin-audio-subnav";
export const AUDIO_API_KEY_SLOT = "admin-audio-api-key";

/**
 * ADMIN-LEFTNAV-SECTIONS-01: 음악 분석 메뉴를 좌측 메뉴 자리로 옮겨 그린다(React 나무는 그대로라 화면 상태·파일·결과 유지).
 * 메뉴는 늦게 그려질 수 있어 자리가 생길 때까지 기다리고, 끝내 없으면 fallback 을 본문에 그려 메뉴가 늘 한 번만 보이게 한다.
 */
export function SubnavPortal({ children, apiKeyButton, fallback }: { children: ReactNode; apiKeyButton: ReactNode; fallback: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [keySlot, setKeySlot] = useState<HTMLElement | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    const find = () => {
      const el = document.getElementById(AUDIO_SUBNAV_SLOT);
      const keyEl = document.getElementById(AUDIO_API_KEY_SLOT);
      setSlot(el);
      setKeySlot(keyEl);
      if (el && keyEl) setGaveUp(false);
    };
    find();
    const watch = new MutationObserver(find);
    watch.observe(document.body, { childList: true, subtree: true });
    const timer = setTimeout(() => setGaveUp(
      !document.getElementById(AUDIO_SUBNAV_SLOT) || !document.getElementById(AUDIO_API_KEY_SLOT),
    ), 3000);
    return () => { watch.disconnect(); clearTimeout(timer); };
  }, []);
  if (slot && keySlot) return <>{createPortal(children, slot)}{createPortal(apiKeyButton, keySlot)}</>;
  return gaveUp ? fallback : null;
}
