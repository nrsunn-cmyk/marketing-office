import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache, type ReactNode } from "react";
import { countAdminNewPublicInquiries, isAdmin } from "@/features/admin/server";
import styles from "../ui.module.css";
import ad from "./admin.module.css";

/**
 * 관리자 페이지 1단계 공용 부품(ADMIN-UI-01, 주인님 DEC-13 A안, AGY 시안 admin-draft.html).
 * - 읽기 전용: 쓰기 단추 없음. 서버 컴포넌트만
 * - 비관리자·로그인 안 함은 404(서버가 NOT_FOUND 로 숨김). 페이지 제목도 관리자일 때만 붙여 화면이 있다는 것을 알리지 않는다
 * - 메뉴(AppNav)에는 넣지 않는다(설계 3-3). 주소를 아는 관리자만 연다
 */

/** 관리자가 아니면 404. 모든 관리자 화면의 맨 앞에서 부른다 */
export async function requireAdminOr404(): Promise<void> {
  await connection(); // 요청 때만 판단한다(빌드 미리 그리기에서 Supabase 연결을 만들지 않게, requireWorkspace 와 같음)
  if (!(await isAdmin())) notFound();
}

/** 관리자일 때만 제목을 붙인다(비관리자에게는 일반 제목). 검색 엔진 수집은 늘 막는다 */
export async function adminMetadata(title: string): Promise<Metadata> {
  const robots = { index: false, follow: false };
  await connection();
  return (await isAdmin()) ? { title: `${title} · 관리자 · 마케팅 업무실`, robots } : { robots };
}

/* 관리자 메뉴(주 메뉴 단추·2줄째 서브 바)는 admin-subnav.tsx(ADMIN-TOP-TOOLS-SUBTAB-01) */

export type AdminHref = "/admin?view=accounts" | "/admin" | "/admin/usage" | "/admin/audit" | "/admin/p3" | "/admin/p4" | "/admin/inquiries" | "/admin/projects" | "/admin/works" | "/admin/settings" | "/admin/legal" | "/admin/ops" | "/admin/dev-docs" | "/admin/autokit/threads" | "/admin/autokit/insta" | "/admin/autokit/blog" | "/admin/autokit/tistory" | "/admin/autokit/wordpress" | "/admin/autokit/image" | "/admin/autokit/audio" | "/admin/autokit/video";

/**
 * ADMIN-INQUIRY-BADGE-01(UX-SCENARIO-AUDIT-03 H2, AGY 배지 규격): 신규 건수를 한 요청에서 한 번만 읽는다.
 * ADMIN-INQUIRY-COUNT-LITE-01: 감사 기록을 남기지 않는 신규 건수 함수로 바꿈(탭을 옮길 때마다 지울 수 없는 기록이 쌓이던 것).
 */
export const adminInquiryNewCount = cache(countAdminNewPublicInquiries);

/** 탭 배지 글자: 0건이면 없음, 99 초과는 99+ */
export function inquiryBadgeText(n: number): string | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  return `신규 ${n > 99 ? "99+" : n}`;
}

/** 「공개 상담」 탭 옆 신규 배지. 건수를 못 읽으면 조용히 숨긴다(탭은 그대로) */
export async function InquiryBadge({ active }: { active: boolean }) {
  const r = await adminInquiryNewCount();
  const text = r.ok ? inquiryBadgeText(r.data) : null;
  if (!text) return null;
  return <span className={active ? `${ad.tabBadge} ${ad.tabBadgeActive}` : ad.tabBadge}>{text}</span>;
}

/** CLIENT-PROGRESS-01 「② 의뢰 진행」(예전 신청 프로젝트) 탭 배지: 진행 중(완료·진행 종료 제외) 수. 열람 기록 없음, 못 읽거나 0이면 숨김 */
// 필요할 때만 불러온다(이 파일을 쓰는 시험들의 모의 구성에 서버 전용 모듈을 끌어들이지 않게)
export const adminProjectOpenCount = cache(async () => (await import("@/features/admin/request-projects")).requestProjectOpenCount());
export function projectBadgeText(n: number | null): string | null {
  if (n === null || !Number.isFinite(n) || n <= 0) return null;
  return `진행 ${n > 99 ? "99+" : n}`;
}
export async function ProjectBadge({ active }: { active: boolean }) {
  const text = projectBadgeText(await adminProjectOpenCount());
  if (!text) return null;
  return <span className={active ? `${ad.tabBadge} ${ad.tabBadgeActive}` : ad.tabBadge}>{text}</span>;
}

/** notice="": 안내 상자를 그리지 않는다. noticeTone="warn": 되돌릴 수 없는 작업 화면의 머리 안내를 경고 톤으로(ADM-B2-PURGE-01, AGY 최종 시각 검수 msg_c1d5a0a2771b) */
export function AdminHeader({
  title,
  notice,
  noticeTone,
}: {
  current: AdminHref;
  title: string;
  /** 화면에 쓰지 않는다(호출 호환). 메뉴 이름은 2줄째 보라 칩이 보여 준다 */
  lead: string;
  notice?: string;
  noticeTone?: "warn";
}) {
  // AUTOKIT-SHELL-HEADER-REMOVE-01(주인님 12-15): 큰 제목·「이 화면에서 하는 일」 상자·「? 기능 안내」는 화면에서 뺀다. 제목은 화면 읽기용으로만, 되돌릴 수 없는 일의 경고(warn)만 남긴다
  return (
    <>
      <h1 className={styles.srOnly}>{title}</h1>
      {noticeTone === "warn" && notice && <p className={styles.warnNotice} role="note">{notice}</p>}
    </>
  );
}

/** 넓은 표: 좁은 화면에서는 이 영역 안에서만 가로로 밀린다(페이지 가로 스크롤 없음). 키보드로도 닿게 tabIndex */
export function TableWrap({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={ad.tableWrap} role="region" aria-label={`${label} (좁은 화면에서는 옆으로 밀어 봅니다)`} tabIndex={0}>
      {children}
    </div>
  );
}

const KST = 9 * 60 * 60 * 1000;
/** 한국 시각 'YYYY-MM-DD HH:mm'(없으면 '—') */
export function kstDateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(new Date(iso).getTime() + KST).toISOString().slice(0, 16).replace("T", " ");
}
/** 한국 날짜 'YYYY-MM-DD'(없으면 '—') */
export function kstDate(iso: string | null): string {
  return iso ? kstDateTime(iso).slice(0, 10) : "—";
}
/** 오늘(한국 날짜)에서 days 일 뺀 날짜 */
export function kstDaysAgo(days: number, now = new Date()): string {
  return new Date(now.getTime() + KST - days * 86_400_000).toISOString().slice(0, 10);
}
/** 긴 id 줄여 보이기(전체는 title) */
export function shortId(id: string | null): string {
  return id ? `${id.slice(0, 8)}…` : "—";
}
/** 마이크로달러 → 원(어림, 1달러 ≈ 1,450원: DEC08 보고서와 같은 기준) */
export function microUsdToWon(micro: number): string {
  const won = (micro / 1_000_000) * 1_450;
  return `${Math.round(won).toLocaleString("ko-KR")}원`;
}
export function formatBytes(n: number): string {
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}KB`;
  return `${(n / 1024 / 1024).toFixed(1)}MB`;
}
