"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { requestContactPreset } from "./brand-contact";
import { PORTFOLIO_COPY as P, filterItems, safeLiveUrl, showFilters, type PortfolioFilter, type PortfolioItem } from "./portfolio-data";
import s from "./nadaum.module.css";

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** '이 서비스로 상담하기': 상담 구획으로 옮긴다(이미 #contact 면 해시 변화가 없으니 직접 스크롤) */
function goToContact() {
  if (window.location.hash !== "#contact") {
    window.location.hash = "contact";
    return;
  }
  document.getElementById("contact")?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
}

/** 레일을 한 화면 폭만큼 옮긴다(dir -1 이전, 1 다음) */
export function railStep(clientWidth: number, dir: -1 | 1): number {
  return Math.max(1, Math.round(clientWidth * 0.9)) * dir;
}

/**
 * MAIN-CINEMA-V3-FRONT-01 #works 가로 시네마틱 카드 레일(AGY MAIN-CINEMA-V3-HANDOFF 3절 4).
 * - 분류 필(활성 흰 바탕) + 이전·다음 원형 단추, 16:10 썸네일 카드(왼쪽 아래 흰 원 ↗, 아바타 이니셜·분류·제목·한 줄)
 * - 카드 전체가 button. 누르면 네이티브 dialog(showModal). ESC·배경·닫기로 닫으면 연 카드로 초점 복귀
 * - 상세의 '이 서비스로 상담하기'는 dialog 를 닫고 그 서비스를 상담 폼에 미리 고른 뒤 #contact 로(AI 음악은 기타 + 한 줄 글자)
 * - 모든 카드는 '콘셉트 시안' 배지를 단다(지어낸 실적 아님)
 */
export function PortfolioWorks({ items }: { items: readonly PortfolioItem[] }) {
  const [filter, setFilter] = useState<PortfolioFilter>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const railRef = useRef<HTMLUListElement>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const toContactRef = useRef(false);

  const shown = filterItems(items, filter);
  const open = items.find((i) => i.id === openId) ?? null;

  useEffect(() => {
    const d = dialogRef.current;
    if (open && d && !d.open) d.showModal();
  }, [open]);

  const onClose = () => {
    setOpenId(null);
    // 상담으로 가는 경우는 상담 폼이 첫 칸으로 초점을 가져간다
    if (!toContactRef.current) openerRef.current?.focus();
    toContactRef.current = false;
  };

  const onConsult = (item: PortfolioItem) => {
    toContactRef.current = true;
    dialogRef.current?.close();
    requestContactPreset(item.presetServices, item.presetOther);
    goToContact();
  };

  const scrollRail = (dir: -1 | 1) => {
    const r = railRef.current;
    if (!r) return;
    r.scrollBy({ left: railStep(r.clientWidth, dir), behavior: reducedMotion() ? "auto" : "smooth" });
  };

  const pick = (f: PortfolioFilter) => {
    setFilter(f);
    railRef.current?.scrollTo({ left: 0 });
  };

  const live = open ? safeLiveUrl(open.liveUrl) : null;

  return (
    <>
      <div className={s.railBar}>
        {showFilters(items) ? (
          <div className={s.workFilters} role="group" aria-label={P.filtersLabel}>
            {P.filters.map((f) => (
              <button
                key={f.key}
                type="button"
                className={`${s.workChip}${filter === f.key ? ` ${s.workChipActive}` : ""}`}
                aria-pressed={filter === f.key}
                onClick={() => pick(f.key)}
              >
                {f.label}
              </button>
            ))}
          </div>
        ) : (
          <span />
        )}
        <div className={s.railArrows}>
          <button type="button" className={s.circleBtn} aria-label={P.prev} onClick={() => scrollRail(-1)}>
            <span aria-hidden="true">←</span>
          </button>
          <button type="button" className={s.circleBtn} aria-label={P.next} onClick={() => scrollRail(1)}>
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>

      <ul ref={railRef} className={s.rail} aria-label={P.listLabel}>
        {shown.map((w) => (
          <li key={w.id} className={s.railItem}>
            <button
              type="button"
              className={s.workCard}
              aria-haspopup="dialog"
              data-work={w.category}
              onClick={(e) => {
                openerRef.current = e.currentTarget;
                setOpenId(w.id);
              }}
            >
              <span className={s.workCardMedia}>
                <Image src={w.thumbnailSrc} alt={w.thumbnailAlt} width={1280} height={800} unoptimized className={s.workCardImg} />
                <span className={s.workKind}>{P.kind[w.kind]}</span>
                <span className={s.thumbArrow} aria-hidden="true">
                  ↗
                </span>
              </span>
              <span className={s.workMeta}>
                <span className={s.avatar} aria-hidden="true">
                  {w.initials}
                </span>
                <span className={s.workMetaText}>
                  <span className={s.workCategory}>{w.categoryLabel}</span>
                  <span className={s.workTitle}>{w.title}</span>
                  <span className={s.workSummary}>{w.tagline}</span>
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>

      <dialog
        ref={dialogRef}
        className={s.workDialog}
        aria-labelledby={open ? "work-dialog-title" : undefined}
        onClose={onClose}
        onClick={(e) => {
          // 배경(dialog 자신) 클릭이면 닫는다. 안쪽 내용 클릭은 그대로
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        {open && (
          <div className={s.workDialogInner}>
            <Image src={open.thumbnailSrc} alt={open.thumbnailAlt} width={1280} height={800} unoptimized className={s.workDialogImg} />
            <p className={s.workDialogMeta}>
              <span className={s.workKindInline}>{P.kind[open.kind]}</span>
              <span className={s.workCategory}>{open.categoryLabel}</span>
            </p>
            <h3 id="work-dialog-title" className={s.workDialogTitle}>
              {open.title}
            </h3>
            <p className={s.workDialogDesc}>{open.summary}</p>
            {(open.industry || open.period || (open.deliverables?.length ?? 0) > 0) && (
              <dl className={s.workFacts}>
                {open.industry && (
                  <div>
                    <dt>{P.industry}</dt>
                    <dd>{open.industry}</dd>
                  </div>
                )}
                {open.period && (
                  <div>
                    <dt>{P.period}</dt>
                    <dd>{open.period}</dd>
                  </div>
                )}
                {open.deliverables && open.deliverables.length > 0 && (
                  <div>
                    <dt>{P.deliverables}</dt>
                    <dd>{open.deliverables.join(" · ")}</dd>
                  </div>
                )}
              </dl>
            )}
            <div className={s.workDialogActions}>
              <button type="button" className={`${s.btn} ${s.btnOutline}`} onClick={() => dialogRef.current?.close()}>
                {P.close}
              </button>
              {open.href && (
                <Link href={open.href} className={`${s.btn} ${s.btnOutline}`}>
                  {P.detail}
                </Link>
              )}
              {live && (
                <a href={live} target="_blank" rel="noopener noreferrer" className={`${s.btn} ${s.btnOutline}`}>
                  {P.live}
                </a>
              )}
              <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => onConsult(open)}>
                {P.cta}
              </button>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
