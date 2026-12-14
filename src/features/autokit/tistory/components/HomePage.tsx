'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { listCategories, listPosts } from '@/features/autokit/tistory/data-actions'
import CategoryManagementModal from './CategoryManagementModal'
import { ImageStorageNotice } from '@/features/autokit/tistory/components/settings/ImageStorageNotice'
import { retentionDaysLeft } from '@/features/autokit/tistory/utils/imageRetention'
import { useRetentionExempt } from '@/features/autokit/tistory/utils/useRetentionExempt'

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */
interface Category {
  id: number
  name: string
  slug: string
}

interface Post {
  id: number
  title: string
  excerpt: string
  published_at: string
  reading_minutes?: number
  categories: Category[]
}

const POSTS_PER_PAGE = 9

function formatDate(dateStr: string): string {
  const d = new Date(dateStr)
  const now = new Date()
  const diffMs = now.getTime() - d.getTime()
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))

  if (diffDays === 0) return '오늘'
  if (diffDays === 1) return '1일 전'
  if (diffDays < 7) return `${diffDays}일 전`

  const month = d.getMonth() + 1
  const day = d.getDate()
  return `${month}월 ${day}일`
}

export default function HomePage() {
  const retentionExempt = useRetentionExempt()

  const [categories, setCategories] = useState<Category[]>([])
  const [posts, setPosts] = useState<Post[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [loading, setLoading] = useState(true)

  const [activeCategory, setActiveCategory] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchInput, setSearchInput] = useState('')

  const [currentPage, setCurrentPage] = useState(1)
  const [isManageModalOpen, setIsManageModalOpen] = useState(false)

  useEffect(() => {
    listCategories().then(setCategories).catch(() => {})
  }, [])

  /* ---- Fetch posts (본인이 작성한 게시글만) ---- */
  useEffect(() => {
    let ignore = false
    async function loadPosts() {
      try {
        setLoading(true)

        const { posts: rows, total } = await listPosts(currentPage, activeCategory, searchQuery)
        if (ignore) return
        setPosts(rows)
        setTotalCount(total)
      } catch (err) {
        console.error('[Load Posts Error]:', err)
      } finally {
        if (!ignore) {
          setLoading(false)
        }
      }
    }

    loadPosts()
    return () => {
      ignore = true
    }
  }, [currentPage, activeCategory, searchQuery])

  const handleCategoryClick = (slug: string | null) => {
    setActiveCategory(slug)
    setCurrentPage(1)
  }

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    setSearchQuery(searchInput)
    setCurrentPage(1)
  }

  const totalPages = Math.ceil(totalCount / POSTS_PER_PAGE)

  const getPaginationNumbers = () => {
    const pages: (number | string)[] = []
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i)
    } else {
      pages.push(1)
      if (currentPage > 3) pages.push('...')
      const start = Math.max(2, currentPage - 1)
      const end = Math.min(totalPages - 1, currentPage + 1)
      for (let i = start; i <= end; i++) pages.push(i)
      if (currentPage < totalPages - 2) pages.push('...')
      pages.push(totalPages)
    }
    return pages
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      {/* =================== HERO =================== */}
      <section className="text-center mb-12">
        <h1 className="text-3xl sm:text-4xl font-black text-slate-900 tracking-tight leading-tight mb-3">
          주제, 키워드, 참고링크를 제시하면
        </h1>
        <p className="text-slate-500 text-base mb-8">
          자동으로 검색엔진에 최적화된 블로그를 만들어 드립니다
        </p>

        {/* 검색 폼 (입력창 + 검색하기 버튼) */}
        <form onSubmit={handleSearch} className="flex items-center gap-2 max-w-md mx-auto mb-8">
          <div className="relative flex-1">
            <input
              type="text"
              placeholder="블로그 제목으로 검색..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="w-full pl-9 py-2.5 text-sm rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            />
            <svg
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
          </div>
          <button
            type="submit"
            className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs rounded-xl transition-all shadow-md shadow-blue-500/20 cursor-pointer flex-shrink-0 flex items-center gap-1.5"
          >
            <span>🔍</span>
            <span>검색하기</span>
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/admin/autokit/tistory/write/ai-form"
            className="btn-3d-orange px-8 py-3.5 text-base rounded-xl font-black text-white shadow-xl flex items-center gap-2 no-underline"
          >
            <span className="text-lg">✨</span>
            <span>AI 맞춤 원고 & 이미지 즉시 생성</span>
          </Link>
          <Link
            href="/admin/autokit/tistory/guide"
            className="btn-3d-blue px-6 py-3.5 text-base rounded-xl font-bold text-white shadow-xl flex items-center gap-2 no-underline"
          >
            <span>📖</span>
            <span>연동 가이드 & 확장 다운로드</span>
          </Link>
        </div>
      </section>

      {/* =================== MAIN CONTENT =================== */}
      <div className="space-y-8">
        {/* 글·이미지 30일 보관 안내(2026-10-01) */}
        <ImageStorageNotice compact />

        {/* Category Section Header & Management Button */}
        <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <span className="text-xs font-extrabold text-slate-900 tracking-tight">🏷️ 카테고리 탐색</span>
            <span className="text-[11px] font-bold text-slate-400">({categories.length}개 분야)</span>
          </div>

          <button
            type="button"
            onClick={() => setIsManageModalOpen(true)}
            className="px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 flex items-center gap-1.5 cursor-pointer"
          >
            <span>⚙️ 카테고리 관리</span>
          </button>
        </div>

        {/* Category Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
          <button
            type="button"
            onClick={() => handleCategoryClick(null)}
            className={`px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-all ${
              activeCategory === null
                ? 'bg-blue-600 text-white shadow-md shadow-blue-500/30 scale-105'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-blue-50'
            }`}
          >
            전체
          </button>
          {categories.map((cat) => {
            const isActive = activeCategory === cat.slug;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleCategoryClick(cat.slug)}
                className={`px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-all ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-500/30 scale-105'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-blue-50'
                }`}
              >
                {cat.name}
              </button>
            );
          })}
        </div>

        {/* Posts List — 인스타/쓰레드처럼 한 행에 한 게시글씩 세로로 나열 */}
        {loading ? (
          <div className="flex flex-col gap-3">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 animate-pulse">
                <div className="h-4 bg-slate-100 rounded w-1/4" />
                <div className="h-5 bg-slate-100 rounded w-2/3" />
                <div className="h-3 bg-slate-100 rounded w-full" />
              </div>
            ))}
          </div>
        ) : posts.length === 0 ? (
          <div className="text-center py-16 bg-white border border-slate-200 rounded-2xl space-y-3">
            <p className="text-base font-bold text-slate-900">아직 작성한 게시글이 없습니다.</p>
            <p className="text-xs text-slate-400">새로운 AI 자동 포스트를 작성해 보세요!</p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {posts.map((post) => (
              <Link
                key={post.id}
                href={`/admin/autokit/tistory/posts/${post.id}`}
                className="group bg-white border border-slate-200 hover:border-blue-300 rounded-2xl p-5 transition-colors flex items-center gap-4 no-underline"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  {post.categories.length > 0 && (
                    <div className="flex items-center gap-2 flex-wrap">
                      {post.categories.map((c) => (
                        <span
                          key={c.id}
                          className="text-[11px] font-extrabold text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-md"
                        >
                          {c.name}
                        </span>
                      ))}
                    </div>
                  )}

                  <h2 className="text-base font-bold text-slate-900 group-hover:text-blue-600 transition-colors truncate">
                    {post.title}
                  </h2>

                  <p className="text-xs text-slate-500 truncate">{post.excerpt}</p>
                </div>

                <div className="shrink-0 flex flex-col items-end gap-1">
                  <span className="text-xs text-slate-400">{formatDate(post.published_at)}</span>
                  {/* 30일 보관 — 삭제까지 남은 날(utils/imageRetention.ts) */}
                  {(() => {
                    // 2026-11-12: 30일 열외 회원은 삭제 예정 배지 대신 보관 기한 없음
                    if (retentionExempt) {
                      return <span className="rounded-full px-2 py-0.5 text-[10px] font-bold bg-emerald-50 text-emerald-700">보관 기한 없음</span>
                    }
                    const left = retentionDaysLeft(post.published_at)
                    return (
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${left <= 7 ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-700'}`}>
                        {left === 0 ? '오늘 자동삭제 예정' : `${left}일 후 자동삭제`}
                      </span>
                    )
                  })()}
                </div>
              </Link>
            ))}
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-2 pt-6">
            {getPaginationNumbers().map((page, idx) =>
              typeof page === 'number' ? (
                <button
                  key={idx}
                  onClick={() => setCurrentPage(page)}
                  className={`w-9 h-9 rounded-xl text-xs font-bold transition-all ${
                    currentPage === page
                      ? 'bg-blue-600 text-white shadow-md shadow-blue-500/30'
                      : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  {page}
                </button>
              ) : (
                <span key={idx} className="px-2 text-slate-300 text-xs font-bold">
                  {page}
                </span>
              )
            )}
          </div>
        )}
      </div>

      {/* ★ 카테고리 관리 팝업 모달 마운트 */}
      <CategoryManagementModal
        isOpen={isManageModalOpen}
        onClose={() => setIsManageModalOpen(false)}
        onCategoriesUpdated={() => void listCategories().then(setCategories).catch(() => {})}
      />
    </div>
  )
}
