// 원고 본문 HTML 정리 — 블로그에 올려도 안전한 태그만 남긴다(스크립트·이벤트 속성·iframe 제거).
// AI 결과와 회원 편집 결과 모두 저장 전에 거친다.
// 앱: 원본의 sanitize-html 은 앱 의존성에 없어(새 의존성 금지) 이미 있는 cheerio 로 같은 허용 목록·규칙을 옮겼다.
import * as cheerio from "cheerio";

const ALLOWED_TAGS = new Set(["h2", "h3", "h4", "p", "br", "strong", "em", "b", "i", "u", "ul", "ol", "li", "blockquote", "a", "img", "figure", "figcaption", "table", "thead", "tbody", "tr", "th", "td", "hr", "code", "pre"]);
const ALLOWED_ATTRS: Record<string, string[]> = { a: ["href", "title", "rel", "target"], img: ["src", "alt", "width", "height"], th: ["colspan", "rowspan"], td: ["colspan", "rowspan"] };
// sanitize-html 기본값처럼 이 태그들은 안의 글자까지 버린다
const DROP_WITH_TEXT = "script, style, textarea, option, noscript";

function allowedUrl(tag: string, value: string): boolean {
  const v = value.replace(/[\u0000-\u0020]/g, "").toLowerCase();
  const scheme = /^([a-z][a-z0-9+.-]*):/.exec(v)?.[1];
  if (!scheme) return true; // 상대 주소(sanitize-html 기본 허용)
  return (tag === "img" ? ["https"] : ["https", "http", "mailto"]).includes(scheme);
}

export function sanitizeBody(html: string): string {
  const $ = cheerio.load(String(html ?? ""), null, false);
  $(DROP_WITH_TEXT).remove();
  $.root().find("*").addBack().contents().filter((_, n) => n.type === "comment").remove();
  $("h1").each((_, el) => { el.tagName = "h2"; });
  // 안쪽부터: 허용 안 된 태그는 껍데기만 벗기고 글자는 남긴다
  ($("*").get() as unknown as { tagName: string; attribs: Record<string, string> }[]).reverse().forEach((el) => {
    const tag = el.tagName.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) { $(el as never).replaceWith($(el as never).contents()); return; }
    const keep = ALLOWED_ATTRS[tag] ?? [];
    for (const name of Object.keys(el.attribs)) {
      if (!keep.includes(name) || ((name === "href" || name === "src") && !allowedUrl(tag, el.attribs[name]))) $(el as never).removeAttr(name);
    }
    if (tag === "a") {
      $(el as never).attr("rel", "noopener nofollow");
      if (el.attribs.target) $(el as never).attr("target", "_blank");
    }
  });
  return $.html().trim();
}

/** 글자 수(태그 제외) — 분량 확인용 */
export function textLength(html: string): number {
  return cheerio.load(String(html ?? ""), null, false).text().replace(/\s+/g, "").length;
}

/** 주소 이름: 영문 소문자·숫자·하이픈, 60자 이내 */
export function cleanSlug(raw: string): string {
  return String(raw ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 60).replace(/-$/, "");
}

/** 태그: 앞뒤 공백·# 제거, 중복 제거, 최대 10개·각 30자 */
export function cleanTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const out: string[] = [];
  for (const t of tags) {
    const v = String(t ?? "").replace(/^#+/, "").replace(/[,<>]/g, " ").trim().slice(0, 30);
    if (v && !out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v);
    if (out.length >= 10) break;
  }
  return out;
}
