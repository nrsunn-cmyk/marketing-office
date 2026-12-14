// 원본 Tistory_Auto_Posting_Kit_v1.01 app/_components/BlogSidebar.tsx + BlogShell.tsx(모바일 머리말·서랍, 데스크톱 고정 틀)를 그대로 옮김.
// 주소(BASE)·로그아웃(앱 로그아웃 양식)·계정 표시(서버가 넘김)만 앱에 맞춤
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { APP_VERSION } from "@/features/autokit/tistory/utils/version";

const BASE = "/admin/autokit/tistory";

const OVERVIEW_ITEM = { href: `${BASE}/dashboard`, icon: "🏠", label: "대시보드" };

const FLOW_STEPS = [
  {
    step: 1,
    href: `${BASE}/candidates`,
    icon: "🔍",
    label: "게시글 주제 수집",
    description: "트렌드·쇼츠·키워드 글감 수집",
  },
  {
    step: 2,
    href: `${BASE}/write/ai-form`,
    icon: "✏️",
    label: "AI 글쓰기",
    description: "프롬프트·이미지 포함 초안 생성",
  },
  {
    step: 3,
    href: `${BASE}/posts`,
    icon: "📝",
    label: "게시글 관리",
    description: "글 편집 및 티스토리 원스톱 전송",
  },
];

const UTILITY_ITEMS = [
  { href: `${BASE}/settings`, icon: "🔑", label: "API키·플랫폼연동" },
  { href: `${BASE}/guide`, icon: "📖", label: "연동 & 사용 매뉴얼" },
];

function cn(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

interface BlogSidebarProps {
  onNavigate?: () => void;
  userEmail: string;
}

function BlogSidebar({ onNavigate, userEmail }: BlogSidebarProps) {
  const pathname = usePathname() ?? "";

  const handleItemClick = () => {
    if (onNavigate) onNavigate();
  };

  return (
    <aside className="flex h-full w-full flex-col justify-between bg-white p-4 text-slate-800">
      <div>
        {/* 상단 브랜드 헤더 */}
        <div className="mb-5 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-3 px-1 mb-2">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 via-amber-500 to-orange-600 text-white font-black text-lg shadow-sm shadow-orange-500/20">
              T
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-base font-bold text-slate-900 tracking-tight">
                티스토리 포스팅 자동화
              </div>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="inline-flex items-center rounded-md bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold text-orange-700 ring-1 ring-inset ring-orange-600/20">
                  {APP_VERSION}
                </span>
                <span className="text-[11px] font-medium text-slate-400">플로우 위저드</span>
              </div>
            </div>
          </div>

          <a
            href={`${BASE}/posts`} hidden
            className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-500 hover:text-orange-600 transition-colors rounded-lg hover:bg-orange-50/50"
          >
            <span>←</span> 처음으로
          </a>
        </div>

        {/* 내비게이션 메뉴 */}
        <nav className="flex flex-col space-y-1">
          {/* 대시보드 */}
          <Link
            href={OVERVIEW_ITEM.href}
            onClick={handleItemClick}
            className={cn(
              "flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold transition-all",
              pathname === OVERVIEW_ITEM.href
                ? "bg-orange-50 text-orange-600 shadow-sm border border-orange-200/60"
                : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            )}
          >
            <span className="text-base">{OVERVIEW_ITEM.icon}</span>
            <span>{OVERVIEW_ITEM.label}</span>
          </Link>

          {/* 파이프라인 단계 헤더 */}
          <div className="pt-3 pb-1 px-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            글작성 파이프라인
          </div>

          {/* 플로우 스텝퍼 */}
          <div className="relative flex flex-col pt-1">
            {FLOW_STEPS.map((item, idx) => {
              const isActive =
                item.href === `${BASE}/posts`
                  ? pathname === BASE || pathname.startsWith(`${BASE}/posts`)
                  : pathname.startsWith(item.href);
              const isLast = idx === FLOW_STEPS.length - 1;

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={handleItemClick}
                  className="group relative flex gap-3 pb-2.5"
                >
                  {/* 스텝 번호 원형 + 연결 선 */}
                  <div className="flex flex-col items-center">
                    <span
                      className={cn(
                        "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold transition-all",
                        isActive
                          ? "bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-sm ring-4 ring-orange-100"
                          : "bg-slate-100 text-slate-500 group-hover:bg-slate-200 group-hover:text-slate-800"
                      )}
                    >
                      {item.step}
                    </span>
                    {!isLast && (
                      <span
                        className={cn(
                          "mt-1.5 w-0.5 flex-1 transition-colors",
                          isActive ? "bg-orange-200" : "bg-slate-200"
                        )}
                      />
                    )}
                  </div>

                  {/* 라벨 + 설명 */}
                  <div
                    className={cn(
                      "min-w-0 flex-1 rounded-xl px-2.5 py-1.5 transition-all border",
                      isActive
                        ? "bg-orange-50/70 border-orange-200/80 shadow-xs"
                        : "border-transparent group-hover:bg-slate-50"
                    )}
                  >
                    <p
                      className={cn(
                        "text-sm font-bold flex items-center gap-1.5",
                        isActive ? "text-orange-950" : "text-slate-800 group-hover:text-slate-900"
                      )}
                    >
                      <span>{item.icon}</span>
                      <span>{item.label}</span>
                    </p>
                    <p
                      className={cn(
                        "text-[11px] leading-relaxed line-clamp-1 mt-0.5",
                        isActive ? "text-orange-700/80" : "text-slate-400 group-hover:text-slate-500"
                      )}
                    >
                      {item.description}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>

          {/* 유틸리티 영역 */}
          <div className="pt-3 pb-1 px-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            도구 및 매뉴얼
          </div>

          <a
            className="nav-download"
            href={`${BASE}/api/extension-zip`}
            download
            onClick={handleItemClick}
            title="티스토리 자동 포스팅 크롬 확장 프로그램 최신버전 다운로드"
          >
            ⬇ 확장 프로그램 받기 ({APP_VERSION})
          </a>


          <div className="flex flex-col space-y-1">
            {UTILITY_ITEMS.map((item) => {
              const isActive = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={handleItemClick}
                  className={cn(
                    "flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold transition-all",
                    isActive
                      ? "bg-orange-50 text-orange-600 shadow-sm border border-orange-200/60"
                      : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  )}
                >
                  <span className="text-base">{item.icon}</span>
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      </div>

      {/* 하단 사용자 정보 및 로그아웃 */}
      <div className="mt-6 border-t border-slate-100 pt-3">
        <div className="mb-2 px-2 py-1 rounded-lg bg-slate-50 border border-slate-100">
          <p className="text-[10px] font-medium text-slate-400">접속 계정</p>
          <p className="truncate text-xs font-semibold text-slate-700">{userEmail || "확인 중..."}</p>
        </div>
        <form action="/auth/signout" method="post">
        <button
          type="submit"
          className="flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-center text-xs font-semibold text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 hover:border-red-100 border border-transparent"
        >
          <span>🚪</span> 로그아웃
        </button>
        </form>
      </div>
    </aside>
  );
}

/** 원본 BlogShell 의 사이드바 부분(본문은 ToolShell 이 그린다). */
export default function TistorySidebar({ userEmail }: { userEmail: string }) {
  const pathname = usePathname() ?? "";
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  // 라우트 변경 시 모바일 드로어 닫기
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 원본 그대로: 주소가 바뀌면 서랍을 닫는다
    setIsDrawerOpen(false);
  }, [pathname]);

  // 현재 페이지 타이틀 산출
  const getPageTitle = () => {
    if (pathname === `${BASE}/dashboard`) return "대시보드";
    if (pathname.startsWith(`${BASE}/candidates`)) return "1단계: 게시글 주제 수집";
    if (pathname.startsWith(`${BASE}/write`)) return "2단계: AI 글쓰기";
    if (pathname === BASE || pathname === `${BASE}/posts`) return "3단계: 게시글 관리";
    if (pathname.startsWith(`${BASE}/posts`)) return "게시글 상세 및 티스토리 전송";
    if (pathname.startsWith(`${BASE}/settings`)) return "API키 & 플랫폼 연동";
    if (pathname.startsWith(`${BASE}/guide`)) return "연동 & 사용 매뉴얼";
    return "티스토리 포스팅 자동화";
  };

  return (
    <>
      {/* 모바일 상단 슬림 헤더 (md:hidden) */}
      <header className="sticky top-0 z-40 flex h-14 w-full items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm md:hidden">
        <Link href={`${BASE}/dashboard`} className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-orange-500 to-amber-500 font-black text-sm text-white shadow-xs">
            T
          </div>
          <div className="flex flex-col">
            <span className="text-xs font-bold text-slate-900 leading-tight">티스토리 포스팅 자동화</span>
            <span className="text-[10px] font-semibold text-orange-600">{getPageTitle()}</span>
          </div>
        </Link>

        <button
          type="button"
          onClick={() => setIsDrawerOpen(true)}
          aria-label="메뉴 열기"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-xs hover:bg-slate-50 active:scale-95 transition-transform"
        >
          <span className="text-lg leading-none">☰</span>
        </button>
      </header>

      {/* 모바일 슬라이딩 드로어 (Drawer) + 배경 Dim */}
      {isDrawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs transition-opacity duration-300"
            onClick={() => setIsDrawerOpen(false)}
          />
          <div className="fixed inset-y-0 left-0 z-50 flex w-[280px] max-w-[85vw] flex-col bg-white shadow-2xl transition-transform duration-300 ease-out">
            <div className="flex h-14 items-center justify-between border-b border-slate-100 px-4">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-orange-500 text-xs font-bold text-white">
                  T
                </div>
                <span className="text-sm font-bold text-slate-900">전체 메뉴</span>
                <span className="rounded bg-orange-50 px-1 py-0.5 text-[9px] font-bold text-orange-600">
                  {APP_VERSION}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                aria-label="메뉴 닫기"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                ✕
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <BlogSidebar userEmail={userEmail} onNavigate={() => setIsDrawerOpen(false)} />
            </div>
          </div>
        </div>
      )}

      {/* 데스크톱 고정 좌측 사이드바 (md:flex) */}
      <div className="hidden md:sticky md:top-0 md:flex md:h-screen md:w-64 md:shrink-0 md:border-r md:border-slate-200 md:bg-white md:shadow-xs">
        <BlogSidebar userEmail={userEmail} />
      </div>
    </>
  );
}
