import Link from "next/link";
import { STAGE_LABELS, type Stage } from "@/features/client-progress/contract";
import t from "./admin-today.module.css";

/**
 * ADMIN-HOME-TODAY-01 관리자 첫 화면 '오늘 할 일'(주인님 확정 1안, AGY Design/admin-home-today-20261210/HANDOFF-FRONT.md).
 * 위 3열 긴급 카드(새 상담 · 연락일 지난 상담 · 3일+ 멈춘 의뢰) + 아래 '지금 바로 처리할 목록'(최대 10건, 연락일 지남 → 새 상담 → 정체).
 * 데이터는 Backend getAdminTodaySummary()(admin_today_summary, 요청 msg_29bb9ab41cbe·접수 msg_3af8334bfe44) 모양 그대로.
 * '오늘까지 연락할 상담'은 기존 due=1 목록과 같은 조건(다음 연락일 <= 오늘 KST, 종료 제외) — Codex 판단 msg_27628c22151e.
 * 이동 주소는 기존 화면 필터(status=new·due=1·stale=1) 그대로라 카드 숫자와 눌렀을 때 목록이 같다.
 */
export type TodayKind = "overdue" | "new" | "stale";
export type AdminToday = {
  /** total = 통합 목록 건수(새 상담이면서 오늘까지 연락할 상담은 한 번만, Codex msg_71e9bc72628f). 없으면 세 숫자 합 */
  counts: { newInquiries: number; overdueContacts: number; staleProjects: number; total?: number };
  /** 최대 10건. 순서는 화면이 다시 맞춘다(오늘까지 연락 → 새 상담 → 정체) */
  items: { kind: TodayKind; id: string; companyName: string; title: string; at: string; stage?: string | null }[];
};
const countOf = (c: AdminToday["counts"], k: TodayKind) => (k === "new" ? c.newInquiries : k === "overdue" ? c.overdueContacts : c.staleProjects);

/** 한국 시각 표시(admin-parts 의 kstDateTime 과 같은 모양. 그 파일은 서버 전용 모듈을 불러 시험에서 못 읽어 따로 둔다) */
const KST = 9 * 3_600_000;
const kst = (iso: string) => (Number.isNaN(Date.parse(iso)) ? "—" : new Date(Date.parse(iso) + KST).toISOString().slice(0, 16).replace("T", " "));

export const TODAY_COPY = {
  title: "오늘 할 일",
  cards: {
    new: { label: "새 상담", on: "확인 필요", tone: "purple", href: "/admin/inquiries?status=new" },
    overdue: { label: "오늘까지 연락할 상담", on: "우선 연락", tone: "red", href: "/admin/inquiries?due=1" },
    stale: { label: "3일+ 멈춘 의뢰", on: "단계 점검", tone: "amber", href: "/admin/projects?stale=1" },
  },
  done: "완료",
  queue: (n: number) => `지금 바로 처리할 목록 (${n}건)`,
  rowBadge: { overdue: "오늘까지 연락", new: "새 상담", stale: "3일+ 정체" },
  go: { overdue: "상담 열기 →", new: "상담 확인 →", stale: "의뢰 진행 보기 →" },
  more: "나머지는 위 카드를 눌러 전체 목록에서 봅니다.",
  emptyTitle: "✓ 오늘 바로 처리해야 할 긴급 항목이 없습니다.",
  emptyLine: "새 상담 0건 · 오늘까지 연락할 상담 0건 · 3일 넘게 멈춘 의뢰 0건",
  error: "오늘 할 일을 불러오지 못했습니다. 아래 메뉴의 각 화면에서 확인해 주세요.",
} as const;

const ORDER: readonly TodayKind[] = ["overdue", "new", "stale"];
const CARD_ORDER: readonly TodayKind[] = ["new", "overdue", "stale"];

/** 큐 순서: 오늘까지 연락 → 새 상담 → 정체, 같은 유형 안에서는 받은 순서 그대로. 최대 10건 */
export function orderToday(items: AdminToday["items"]): AdminToday["items"] {
  // 새 상담이면서 오늘까지 연락할 상담은 한 줄만(앞선 '오늘까지 연락' 줄을 남긴다, QA-ADMIN-TODAY-01 관찰)
  const seen = new Set<string>();
  return [...items]
    .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
    .filter((i) => {
      const key = `${i.kind === "stale" ? "p" : "q"}:${i.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 10);
}

const rowHref = (i: AdminToday["items"][number]) => (i.kind === "stale" ? `/admin/projects/${i.id}` : `/admin/inquiries?id=${i.id}`);
const daysAgo = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
const rowMeta = (i: AdminToday["items"][number]) =>
  i.kind === "new"
    ? `접수 ${kst(i.at)}`
    : i.kind === "overdue"
      ? `다음 연락일 ${i.at.slice(0, 10)}`
      : `${i.stage && i.stage in STAGE_LABELS ? STAGE_LABELS[i.stage as Stage] : "진행 중"} · 마지막 변경 ${daysAgo(i.at)}일 전`;

export function AdminTodaySection({ today }: { today: AdminToday | null }) {
  if (!today) {
    return (
      <section className={t.wrap} aria-labelledby="admin-today">
        <h2 id="admin-today" className={t.queueTitle}>
          {TODAY_COPY.title}
        </h2>
        <p className={t.error} role="status">
          {TODAY_COPY.error}
        </p>
      </section>
    );
  }
  const total = today.counts.total ?? today.counts.newInquiries + today.counts.overdueContacts + today.counts.staleProjects;
  const rows = orderToday(today.items);
  return (
    <section className={t.wrap} aria-labelledby="admin-today">
      <h2 id="admin-today" className={t.queueTitle}>
        {TODAY_COPY.title}
      </h2>
      <ul className={t.cards}>
        {CARD_ORDER.map((k) => {
          const c = TODAY_COPY.cards[k];
          const n = countOf(today.counts, k);
          return (
            <li key={k}>
              <Link href={c.href} className={t.card}>
                <span className={t.cardTop}>
                  {c.label}
                  <span className={`${t.badge} ${n > 0 ? t[c.tone] : t.green}`}>{n > 0 ? c.on : TODAY_COPY.done}</span>
                </span>
                <span className={t.num}>{n}건</span>
              </Link>
            </li>
          );
        })}
      </ul>
      {total === 0 ? (
        <p className={t.empty} role="status">
          <strong>{TODAY_COPY.emptyTitle}</strong>
          <br />
          {TODAY_COPY.emptyLine}
        </p>
      ) : (
        <>
          <h3 className={t.queueTitle}>{TODAY_COPY.queue(total)}</h3>
          <ul className={t.queue}>
            {rows.map((i) => (
              <li key={`${i.kind}-${i.id}`} className={t.row}>
                <span className={`${t.badge} ${t[TODAY_COPY.cards[i.kind].tone]}`}>{TODAY_COPY.rowBadge[i.kind]}</span>
                <span className={t.rowMain}>
                  <span className={t.rowTitle}>
                    {i.companyName} · {i.title}
                  </span>
                  <span className={t.rowMeta}>{rowMeta(i)}</span>
                </span>
                <Link href={rowHref(i)} className={t.go}>
                  {TODAY_COPY.go[i.kind]}
                </Link>
              </li>
            ))}
          </ul>
          {total > rows.length && <p className={t.error}>{TODAY_COPY.more}</p>}
        </>
      )}
    </section>
  );
}
