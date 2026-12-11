import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { clausesIn, LEGAL_DOCS, type LegalDoc } from "./legal-docs";
import { LegalFooterLinks, LegalFullLink } from "./legal-links";
import { LegalView } from "./legal-view";

const doc: LegalDoc = {
  effective: "합성",
  version: "합성",
  clauses: [
    { id: "a", scope: "consult", badge: "공개 상담", title: "합성 1", body: ["본문 1"] },
    { id: "b", scope: "client", badge: "고객 계정", title: "합성 2", body: ["본문 2"] },
    { id: "c", scope: "all", badge: "공통", title: "합성 3", body: ["본문 3"], table: { caption: "표", head: ["곳"], rows: [["합성사"]] } },
  ],
};
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

describe("LEGAL-PRIVACY-TERMS-01", () => {
  it("문안이 없으면 링크를 그리지 않는다", () => {
    const none = { privacy: null, terms: null };
    expect(html(createElement(LegalFooterLinks, { docs: none }))).toBe("");
    expect(html(createElement(LegalFullLink, { kind: "privacy", docs: none }))).toBe("");
  });
  it("문안이 있는 문서만 링크가 나오고, 전문 보기는 새 탭", () => {
    const docs = { privacy: doc, terms: null };
    const h = html(createElement(LegalFooterLinks, { docs }));
    expect(h).toContain('href="/privacy"');
    expect(h).not.toContain("/terms");
    expect(html(createElement(LegalFullLink, { kind: "privacy", docs }))).toContain('target="_blank" rel="noopener noreferrer"');
  });
  it("첫 조항만 펼치고, 접힌 본문도 HTML 에 있다", () => {
    const h = html(createElement(LegalView, { kind: "privacy", doc, other: null }));
    expect(h.match(/aria-expanded="true"/g)).toHaveLength(1);
    expect(h.match(/hidden=""/g)).toHaveLength(2);
    for (const c of doc.clauses) expect(h).toContain(c.body[0]);
  });
  it("범위를 고르면 공통 조항은 늘 남는다", () => {
    expect(clausesIn(doc.clauses, "client").map((c) => c.id)).toEqual(["b", "c"]);
  });
  it("공개 문안에 초안 표시(【】, 확정 필요, 가안)가 남아 있지 않다", () => {
    expect(JSON.stringify(LEGAL_DOCS)).not.toMatch(/【|】|확정 필요|확인 필요|가안|draft/);
  });
});
