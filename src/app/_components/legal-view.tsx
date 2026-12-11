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
      <h1 className={l.title}>{LEGAL_COPY[kind].title}</h1>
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
      {doc.summary && (
        <dl className={l.summary}>
          {doc.summary.map((c) => (
            <div key={c.label} className={l.sumCard}>
              <dt>{c.label}</dt>
              <dd>
                <b>{c.value}</b>
                <span>{c.desc}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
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
            {c.body.map((t) => (
              <p key={t}>{t}</p>
            ))}
            {c.list && (
              <ul>
                {c.list.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            )}
            {c.table && (
              <div className={l.tableWrap} tabIndex={0} role="region" aria-label={c.table.caption}>
                <table>
                  <thead>
                    <tr>
                      {c.table.head.map((t) => (
                        <th key={t} scope="col">
                          {t}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {c.table.rows.map((r) => (
                      <tr key={r[0]}>
                        {r.map((t, i) => (
                          <td key={i}>{t}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      ))}
      {other && (
        <Link href={`/${other}`} prefetch={false} className={l.cross}>
          {other === "terms" ? "서비스 이용약관 보기" : "개인정보 처리방침 보기"} <span aria-hidden="true">→</span>
        </Link>
      )}
    </div>
  );
}
