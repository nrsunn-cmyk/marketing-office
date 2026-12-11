/** LEGAL-ADMIN-01: 게시한 문안(글)을 조항으로 나눈다. 글의 순서를 그대로 지킨다 */
export type LegalBlock = { type: "text"; text: string } | { type: "list"; items: string[] } | { type: "table"; head: string[]; rows: string[][] };
/** scope: 제목 끝의 [공개 상담]·[고객 계정] 표시. 없으면 all */
export type LegalClause = { title: string; scope: "all" | "consult" | "client"; blocks: LegalBlock[] };

const cells = (line: string) => line.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

/** 「## 제목」이나 「제1조 (…」로 시작하는 줄이 새 조항이다. 첫 조항 앞의 글은 제목이 빈 조항으로 돌려준다 */
export function parseLegalBody(body: string): LegalClause[] {
  const out: LegalClause[] = [];
  let cur: LegalClause | null = null;
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const heading = /^##\s+(.+)$/.exec(line)?.[1] ?? (/^제\d+조\s*\(/.test(line) ? line : null);
    if (heading) {
      const tag = /\s*\[(공개 상담|고객 계정)\]$/.exec(heading);
      cur = { title: tag ? heading.slice(0, tag.index) : heading, scope: !tag ? "all" : tag[1] === "공개 상담" ? "consult" : "client", blocks: [] };
      out.push(cur);
      continue;
    }
    if (!cur) out.push((cur = { title: "", scope: "all", blocks: [] }));
    const last = cur.blocks.at(-1);
    if (line.startsWith("- ")) {
      if (last?.type === "list") last.items.push(line.slice(2));
      else cur.blocks.push({ type: "list", items: [line.slice(2)] });
    } else if (line.startsWith("|")) {
      if (last?.type !== "table") cur.blocks.push({ type: "table", head: cells(line), rows: [] });
      else if (!/^\|[\s:|-]+$/.test(line)) last.rows.push(cells(line));
    } else cur.blocks.push({ type: "text", text: line });
  }
  return out;
}
