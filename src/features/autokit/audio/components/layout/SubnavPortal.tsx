"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** 관리자 좌측 메뉴 둘째 칸 안 빈 자리(studio-menu.tsx). 음악 분석 화면만 쓴다 */
export const AUDIO_SUBNAV_SLOT = "admin-audio-subnav";

/**
 * ADMIN-LEFTNAV-SECTIONS-01: 음악 분석 메뉴를 좌측 메뉴 자리로 옮겨 그린다(React 나무는 그대로라 화면 상태·파일·결과 유지).
 * 메뉴는 늦게 그려질 수 있어 자리가 생길 때까지 기다리고, 끝내 없으면 fallback 을 본문에 그려 메뉴가 늘 한 번만 보이게 한다.
 */
export function SubnavPortal({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    const find = () => {
      const el = document.getElementById(AUDIO_SUBNAV_SLOT);
      setSlot(el);
      if (el) setGaveUp(false);
    };
    find();
    const watch = new MutationObserver(find);
    watch.observe(document.body, { childList: true, subtree: true });
    const timer = setTimeout(() => setGaveUp(!document.getElementById(AUDIO_SUBNAV_SLOT)), 3000);
    return () => { watch.disconnect(); clearTimeout(timer); };
  }, []);
  if (slot) return createPortal(children, slot);
  return gaveUp ? fallback : null;
}
