"use client";

import Link from "next/link";
import { useState } from "react";
import { clausesIn, LEGAL_COPY, LEGAL_SCOPES, type LegalDoc, type LegalKind, type LegalScope } from "./legal-docs";
import l from "./legal.module.css";

/** AGY 3안 모바일 아코디언: 첫 조항만 펼치고 나머지는 접는다. 접힌 본문도 HTML 에는 있다(인쇄하면 모두 나온다) */
export function LegalView({ kind, doc, other }: { kind: LegalKind; doc: LegalDoc; other: LegalKind | null }) {
  const [scope, setScope] = useState<LegalScope>("all");
  const [open, setOpen] = useState<Record<string, boolean>>({ [doc.clauses[0]?.id ?? ""]: true });
  return (
    <div className={l.page}>
      <p className={l.eyebrow}>NADAUM LEGAL · /{kind}</p>
      <h1 className={l.title}>{doc.title}</h1>
      <p className={l.meta}>
        시행일: {doc.effective} · 버전: {doc.version}
      </p>
      <div className={l.tabs} role="group" aria-label="범위 고르기">
        {LEGAL_SCOPES.map((t) => (
          <button key={t.key} type="button" className={l.tab} aria-pressed={scope === t.key} onClick={() => setScope(t.key)}>
            {t.label}
          </button>
        ))}
      </div>
      {clausesIn(doc.clauses, scope).map((c) => (
        <section key={c.id} className={l.item}>
          <h2 className={l.q}>
            <button
              type="button"
              id={`${c.id}-btn`}
              className={l.btn}
              aria-expanded={!!open[c.id]}
              aria-controls={c.id}
              onClick={() => setOpen((cur) => ({ ...cur, [c.id]: !cur[c.id] }))}
            >
              <span>{c.title}</span>
              <span className={l.badge}>{c.badge}</span>
            </button>
          </h2>
          <div id={c.id} className={l.body} hidden={!open[c.id]}>
            {c.blocks.map((b, i) =>
              b.type === "text" ? (
                <p key={i}>{b.text}</p>
              ) : b.type === "list" ? (
                <ul key={i}>
                  {b.items.map((t, n) => (
                    <li key={n}>{t}</li>
                  ))}
                </ul>
              ) : (
                <div key={i} className={l.tableWrap} tabIndex={0} role="region" aria-label={`${c.title} 표`}>
                  <table>
                    <thead>
                      <tr>
                        {b.head.map((t, n) => (
                          <th key={n} scope="col">
                            {t}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {b.rows.map((r, n) => (
                        <tr key={n}>
                          {r.map((t, k) => (
                            <td key={k}>{t}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ),
            )}
          </div>
        </section>
      ))}
      {other && (
        <Link href={`/${other}`} prefetch={false} className={l.cross}>
          {LEGAL_COPY[other].cross} <span aria-hidden="true">→</span>
        </Link>
      )}
    </div>
  );
}
