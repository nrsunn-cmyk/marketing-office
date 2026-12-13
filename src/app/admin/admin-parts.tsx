import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache, Suspense, type ReactNode } from "react";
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

/*
 * ADMIN-IA-IMPL-01(주인님 확정 1안, AGY Design/admin-ia-20261210/HANDOFF-FRONT.md): 메뉴 묶음·표시 이름만 바꾼다. URL 은 그대로.
 * 1층 고객 업무 흐름(① → ② → ③ 예정) / 2층 고객·설정 · 시스템 · 내부 업무실 바로가기 / 개발 문서 관리는 머리 오른쪽 칩.
 */
type NavItem = { href: string; label: string };
const FLOW: readonly NavItem[] = [
  { href: "/admin/inquiries", label: "① 공개 상담" },
  { href: "/admin/projects", label: "② 의뢰 진행" }, // 예전 「신청 프로젝트」(CLIENT-PROGRESS-01). 업무실 /projects(제작 프로젝트)와 헷갈리지 않게
  { href: "/admin/works", label: "③ 결과물 공개" }, // FLOW-B-FE-01: 예정 자리를 활성 링크로(AGY flow-b-works 인계서 화면 ③)
];
const GROUPS: readonly { label: string; items: readonly NavItem[] }[] = [
  { label: "고객 · 설정", items: [{ href: "/admin", label: "가입자·업무실" }, { href: "/admin/settings", label: "접수 설정" }] },
  { label: "시스템", items: [{ href: "/admin/ops", label: "운영 상태" }, { href: "/admin/audit", label: "감사 기록" }, { href: "/admin/usage", label: "이용 현황" }] },
  {
    label: "내부 업무실 바로가기",
    items: [{ href: "/admin/p3", label: "콘텐츠 제작 현황" }, { href: "/admin/p4", label: "게시·성과 관리" }],
  },
];

const PUBLISH_TOOLS: readonly NavItem[] = [
  { label: "쓰레드", href: "/admin/autokit/threads" },
  { label: "인스타", href: "/admin/autokit/insta" },
  { label: "블로그", href: "/admin/autokit/blog" },
];
const ANALYSIS_TOOLS: readonly NavItem[] = [
  { label: "이미지 분석", href: "/admin/autokit/image" },
  { label: "음악 분석", href: "/admin/autokit/audio" },
  { label: "영상 분석", href: "/admin/autokit/video" },
];
const DEV: NavItem = { href: "/admin/dev-docs", label: "개발 문서 관리" };

export type AdminHref = "/admin" | "/admin/usage" | "/admin/audit" | "/admin/p3" | "/admin/p4" | "/admin/inquiries" | "/admin/projects" | "/admin/works" | "/admin/settings" | "/admin/ops" | "/admin/dev-docs" | "/admin/autokit/threads" | "/admin/autokit/insta" | "/admin/autokit/blog" | "/admin/autokit/image" | "/admin/autokit/audio" | "/admin/autokit/video";

/** 화면 맨 위 「이 화면에서 하는 일」 한 줄(AGY 인계서 3절 확정본). 같은 메뉴 아래 상세 화면도 같은 문구 */
export const ADMIN_PURPOSE: Record<AdminHref, string> = {
  "/admin/inquiries": "홈페이지 상담 폼으로 들어온 의뢰를 확인하고 상태·메모·다음 연락일을 관리합니다. 접수 시 의뢰 진행이 자동 생성되며, 필요하면 업무실 고객·제작 프로젝트로 옮길 수 있습니다.",
  "/admin/projects": "의뢰받은 건의 7단계 진행 상황을 관리하고, 고객에게 공유할 자료와 중간 결과물을 올립니다.",
  "/admin/works": "완료된 의뢰에서 공개 사례 초안을 만들고, 고객 공개 동의를 받은 뒤 공개 포트폴리오(/works·홈)에 게시하거나 즉시 내립니다.",
  // ADMIN-HOME-TODAY-01(AGY 인계 1절, 카드 이름은 Codex 판단 '오늘까지 연락할 상담')
  "/admin": "오늘 먼저 확인해야 할 새 상담·오늘까지 연락할 상담·3일 넘게 멈춘 의뢰를 처리하고, 가입자·업무실 현황을 관리합니다.",
  "/admin/settings": "공개 상담 접수 켜기/끄기, 대표 전화번호, 새 상담 도착 시 받을 알림 채널을 설정합니다.",
  "/admin/ops": "상담 접수(서명 키)·예약 작업·계정·DB 버전을 한눈에 점검하고, 대기 중인 알림을 즉시 발송할 수 있습니다.",
  "/admin/audit": "생성·수정·승인·열람·삭제 등 전체 활동 기록을 기간·동작 이름·업무실별로 최신 순 조회합니다.",
  "/admin/usage": "기간별 업무실의 작업·결과물·브리프·AI 문구·자료 수와 AI 실행 횟수·예상 비용·월 상한(80% 경고)을 확인합니다.",
  "/admin/p3": "내부 마케팅 업무실의 프로젝트별 제작 브리프·홈페이지 문구 작성 상태와 한도·경고 건수를 집계해 봅니다.",
  "/admin/p4": "내부 마케팅 업무실의 게시 실행 승인·대기·완료 상태와 수동 게시 기록·성과 입력 건수를 집계합니다.",
  "/admin/autokit/threads": "쓰레드에 올릴 주제를 모아 AI로 글과 이미지를 만들고, 연결한 본인 계정에 즉시 또는 예약으로 게시합니다.",
  "/admin/autokit/insta": "인스타그램에 올릴 주제를 모아 AI로 캡션과 이미지(1장 또는 카드뉴스 4장)를 만들고, 연결한 본인 계정에 즉시 또는 예약으로 게시합니다.",
  "/admin/autokit/blog": "네이버 블로그에 올릴 주제를 모아 AI로 글과 이미지를 만들고 다듬은 뒤, 크롬 확장이 네이버 글쓰기 화면에 대신 입력합니다(마지막 발행은 직접).",
  "/admin/autokit/image": "이미지 한 장의 카메라·조명·색감·스타일을 분석해 재현용 프롬프트를 만들고, 시험 생성한 결과를 원본과 비교합니다.",
  "/admin/autokit/audio": "음원이나 녹음 파일을 올려 장르·조성·구조와 Suno 프롬프트, 또는 화자별 전사와 회의록을 얻습니다.",
  "/admin/autokit/video": "조회수가 잘 나온 쇼츠를 찾아 구조를 분석하고, 새 소재·대본·이미지와 영상 프롬프트까지 만듭니다.",
  "/admin/dev-docs": "AI 개발팀(CLI)의 작업 지침·진행 동기화·개발 승인을 관리하는 개발자 전용 도구입니다.",
};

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

/** 기존 관리자 화면 공통 안내(읽기 전용). 공개 상담 화면은 자기 안내를 넘긴다(AGY 확정 msg_ed6cda9e89ef) */
const READONLY_NOTICE = "운영 상태를 보기만 하는 화면입니다. 가입자 정보 수정·삭제·비밀번호 초기화는 여기서 할 수 없습니다. 이 화면을 열 때마다 열람 기록이 남습니다.";

/** 메뉴 링크 하나. 의뢰 진행·공개 상담에는 건수 배지(띄어쓰기는 화면 읽기 이름 「공개 상담 신규 3」용, 보이는 간격은 배지 여백 6px) */
function NavTab({ item, current, raised = false }: { item: NavItem; current: AdminHref; raised?: boolean }) {
  const active = item.href === current;
  return (
    <Link href={item.href} className={`${ad.tab} ${active ? ad.tabActive : ""} ${raised ? ad.toolButton : ""}`} aria-current={active ? "page" : undefined}>
      {item.label}
      {item.href === "/admin/projects" && (
        <>
          {" "}
          <Suspense fallback={null}>
            <ProjectBadge active={active} />
          </Suspense>
        </>
      )}
      {item.href === "/admin/inquiries" && (
        <>
          {" "}
          <Suspense fallback={null}>
            <InquiryBadge active={active} />
          </Suspense>
        </>
      )}
    </Link>
  );
}

/** notice="": 안내 상자를 그리지 않는다. noticeTone="warn": 되돌릴 수 없는 작업 화면의 머리 안내를 경고 톤으로(ADM-B2-PURGE-01, AGY 최종 시각 검수 msg_c1d5a0a2771b) */
export function AdminHeader({
  current,
  title,
  lead,
  notice = READONLY_NOTICE,
  noticeTone,
}: {
  current: AdminHref;
  title: string;
  lead: string;
  notice?: string;
  noticeTone?: "warn";
}) {
  return (
    <>
      {/* ADMIN-CINEMA-V3-01: 로고·9탭을 바이올렛 오로라 콘솔 헤더 패널로 감싼다(문구·탭·링크 그대로, 스타일용 래퍼 하나) */}
      <div className={ad.console}>
        {/* 개발 문서 칩도 이 nav 안에 둔다(활성 메뉴는 늘 nav 안에 하나, zz-admin-a11y) */}
        <nav aria-label="관리자 화면" className={ad.navRows}>
          <div className={ad.consoleTop}>
            {/* 개발자 도구는 업무 메뉴와 떨어뜨린다(점선 칩) */}
            <Link href={DEV.href} className={`${ad.devChip} ${current === DEV.href ? ad.devChipActive : ""}`} aria-current={current === DEV.href ? "page" : undefined}>
              {DEV.label}
            </Link>
          </div>
          <div className={ad.navRow}>
            <span className={ad.navGroupLabel}>고객 업무 흐름</span>
            <ul className={ad.tabs}>
              {FLOW.map((t, i) => (
                <li key={t.href} className={ad.flowItem}>
                  <NavTab item={t} current={current} />
                  {i < FLOW.length - 1 && (
                    <span className={ad.flowArrow} aria-hidden="true">
                      →
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
          <div className={ad.navRow}>
            <div className={ad.navGroup}>
              <span className={ad.navGroupLabel}>분석 도구</span>
              <ul className={ad.tabs}>
                {ANALYSIS_TOOLS.map((item) => (
                  <li key={item.href}>
                    <NavTab item={item} current={current} raised />
                  </li>
                ))}
              </ul>
            </div>
            <div className={ad.navGroup}>
              <span className={ad.navGroupLabel}>자동화 도구</span>
              <ul className={ad.tabs}>
                {PUBLISH_TOOLS.map((item) => (
                  <li key={item.href}>
                    <NavTab item={item} current={current} raised />
                  </li>
                ))}
                {["티스토리", "워드프레스+구글"].map((label) => (
                  <li key={label}>
                    <span className={`${ad.tab} ${ad.toolButton} ${ad.navPillSoon}`} aria-disabled="true">
                      {label} <span className={ad.soonBadge}>예정</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className={ad.navRow}>
            {GROUPS.map((g) => (
              <div key={g.label} className={ad.navGroup}>
                <span className={ad.navGroupLabel}>{g.label}</span>
                <ul className={ad.tabs}>
                  {g.items.map((t) => (
                    <li key={t.href}>
                      <NavTab item={t} current={current} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </nav>
      </div>
      <h1 className={styles.title}>{title}</h1>
      <p className={`${ad.purpose} ${current === DEV.href ? ad.purposeDev : ""}`} role="note">
        <strong className={ad.purposeLabel}>{current === DEV.href ? "개발자 도구" : "이 화면에서 하는 일"}</strong> {ADMIN_PURPOSE[current]}
      </p>
      <p className={styles.muted}>{lead}</p>
      {notice && (
        <p className={`${styles.notice} ${ad.readonly}${noticeTone === "warn" ? ` ${ad.noticeWarn}` : ""}`} role="note">
          {notice}
        </p>
      )}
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
