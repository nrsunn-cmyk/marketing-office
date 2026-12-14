"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type SideNavItem = {
  href?: string; // 없으면 이동 없는 단계 안내(음악 분석 원본처럼)
  label: string;
  icon?: string;
  step?: number;
  desc?: string;
  exact?: boolean; // 도구 첫 화면처럼 하위 주소에서 켜지면 안 되는 항목
};
export type SideNavGroup = { title?: string; items: readonly SideNavItem[] };

export function isActivePath(path: string, item: SideNavItem): boolean {
  if (!item.href) return false;
  return path === item.href || (!item.exact && path.startsWith(`${item.href}/`));
}

/** 원본 키트의 왼쪽 메뉴: 제목 → 묶음별 항목(번호 단계는 설명과 세로 연결선) */
export function SideNav({ label, title, sub, light, groups }: { label: string; title: string; sub: string; light?: boolean; groups: readonly SideNavGroup[] }) {
  const path = usePathname() ?? "";
  const c = light
    ? { box: "border-slate-200 bg-white", title: "text-slate-900", muted: "text-slate-500", item: "text-slate-700 hover:bg-slate-100", on: "border-blue-300 bg-blue-50 text-blue-700", num: "bg-slate-100 text-slate-500", numOn: "bg-blue-600 text-white", line: "bg-slate-200", rule: "border-slate-200" }
    : { box: "border-white/10 bg-black/30", title: "text-white", muted: "text-slate-400", item: "text-slate-300 hover:bg-white/5 hover:text-white", on: "border-cyan-500/50 bg-white/10 text-white", num: "bg-white/10 text-slate-400", numOn: "bg-cyan-500 text-white", line: "bg-white/10", rule: "border-white/10" };
  return (
    <aside aria-label={label} className={`mb-4 rounded-2xl border p-3 md:sticky md:top-4 md:mb-0 md:w-64 md:shrink-0 ${c.box}`}>
      <div className="mb-4 px-2">
        <p className={`text-base font-bold tracking-tight ${c.title}`}>{title}</p>
        <p className={`text-[11px] font-medium ${c.muted}`}>{sub}</p>
      </div>
      <nav className="flex flex-col gap-1">
        {groups.map((g, gi) => (
          <div key={g.title ?? gi} className={gi > 0 && g.title ? `mt-2 border-t pt-3 ${c.rule}` : ""}>
            {g.title && <p className={`px-2 pb-1.5 text-[10px] font-bold uppercase tracking-wider ${c.muted}`}>{g.title}</p>}
            <div className="flex flex-col gap-1">
              {g.items.map((item, i) => {
                const on = isActivePath(path, item);
                const cls = `flex gap-2.5 rounded-lg border px-2.5 py-2 text-xs font-bold transition-colors ${on ? c.on : `border-transparent ${c.item}`}`;
                const body =
                  item.step === undefined ? (
                    <span className="flex items-center gap-2">
                      {item.icon && <span aria-hidden>{item.icon}</span>}
                      {item.label}
                    </span>
                  ) : (
                    <>
                      <span className="flex flex-col items-center">
                        <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] ${on ? c.numOn : c.num}`}>{item.step}</span>
                        {i < g.items.length - 1 && <span className={`mt-1 w-px flex-1 ${c.line}`} />}
                      </span>
                      <span className="min-w-0">
                        <span className="block">
                          {item.icon && <span aria-hidden>{item.icon} </span>}
                          {item.label}
                        </span>
                        {item.desc && <span className={`mt-0.5 block text-[11px] font-medium leading-tight ${c.muted}`}>{item.desc}</span>}
                      </span>
                    </>
                  );
                return item.href ? (
                  <Link key={item.href} href={item.href} aria-current={on ? "page" : undefined} className={cls}>
                    {body}
                  </Link>
                ) : (
                  <div key={item.label} className={`${cls} cursor-default`}>
                    {body}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
    </aside>
  );
}
