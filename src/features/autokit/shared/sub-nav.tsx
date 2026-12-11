"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** 도구 안의 화면 이동(원본 왼쪽 메뉴를 위쪽 한 줄로) */
export function SubNav({ label, items }: { label: string; items: readonly { href: string; label: string }[] }) {
  const path = usePathname();
  return (
    <nav aria-label={label} className="mb-4 flex flex-wrap gap-2 rounded-2xl bg-slate-950 p-2">
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={path === i.href ? "page" : undefined}
          className={`rounded-xl border px-3.5 py-2 text-xs font-bold ${path === i.href ? "border-cyan-500 bg-cyan-900 text-white" : "border-slate-700 text-slate-300 hover:text-white"}`}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
