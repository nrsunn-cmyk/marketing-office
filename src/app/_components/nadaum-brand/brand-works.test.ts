import { existsSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

/** #works 카드 레일 데이터 계약·분류 필·카드·상세 dialog 뼈대(AGY PORTFOLIO-WORKS-SPEC-01 → MAIN-CINEMA-V3-HANDOFF 3절 4) */
vi.mock("./nadaum.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));

const { PortfolioWorks, railStep } = await import("./brand-works");
const { NadaumHome } = await import("./nadaum-home");
const { SERVICE_OPTIONS } = await import("./brand-copy");
const { readPreset } = await import("./brand-contact");
const { PORTFOLIO_COPY, PORTFOLIO_ITEMS, filterItems, hasVerifiedWorks, safeLiveUrl, showFilters } = await import("./portfolio-data");
type Item = import("./portfolio-data").PortfolioItem;

/** 시험 전용 합성 사례(화면 데이터에는 넣지 않는다) */
const sample = (id: string, kind: Item["kind"], category: Item["category"]): Item => ({
  id,
  kind,
  category,
  categoryLabel: category === "website" ? "홈페이지 제작" : category === "detail" ? "상세페이지 제작" : "로고 제작",
  initials: "TST",
  title: `합성 사례 ${id}`,
  tagline: `합성 한 줄 ${id}`,
  summary: `합성 요약 ${id}`,
  thumbnailSrc: `/brand/nadaum/works/${id}.webp`,
  thumbnailAlt: `합성 사례 ${id} 대표 화면`,
  presetServices: ["홈페이지 제작"],
});
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");

describe("사례 데이터(v3 1안 카드 레일 7종 + 가상 업체 예시 1건)", () => {
  it("콘셉트 시안 8건: 모두 concept·링크 없음(가상 예시를 실제 사례로 세지 않는다)", () => {
    expect(PORTFOLIO_ITEMS.map((w) => w.category)).toEqual(["website", "video", "logo", "image", "detail", "sns", "music", "website"]);
    expect(PORTFOLIO_ITEMS.map((w) => w.title)).toEqual([
      "AETHER PAVILION",
      "VIOLET HOLOGRAM",
      "SOLARIS MONOGRAM",
      "QUANTUM GALLERY",
      "ATELIER SERUM",
      "NOVA CAMPAIGN",
      "SONIC HORIZON",
      "DAMDAM SPACE",
    ]);
    for (const w of PORTFOLIO_ITEMS) {
      expect(w.kind).toBe("concept");
      expect(w.liveUrl).toBeUndefined();
      expect(w.thumbnailAlt).toContain("콘셉트 시안");
    }
    expect(hasVerifiedWorks(PORTFOLIO_ITEMS)).toBe(false);
    // 가상 업체 예시는 카드 한 줄·설명·업종에 모두 가상임을 밝힌다
    const demo = PORTFOLIO_ITEMS.find((w) => w.id === "website-damdam-space")!;
    for (const s of [demo.tagline, demo.summary, demo.industry]) expect(s).toContain("가상");
  });

  it("상담 미리 선택은 DB 계약 서비스 안에서만: 카드마다 서비스 하나씩(AI 음악은 '음악 제작', 가상 예시는 홈페이지), 기타 한 줄 미리 채움 없음", () => {
    expect(PORTFOLIO_ITEMS.map((w) => w.presetServices)).toEqual([["홈페이지 제작"], ["쇼츠·릴스 영상"], ["로고 제작"], ["광고·상품 이미지"], ["상세페이지 제작"], ["SNS 콘텐츠"], ["음악 제작"], ["홈페이지 제작"]]);
    for (const w of PORTFOLIO_ITEMS) expect(w.presetOther).toBeUndefined();
    // 카드가 없는 서비스는 '프로그램 개발'·'앱 개발'·'기타'뿐(CLIENT-PROGRESS-01 에서 폼에만 더함)
    const used = new Set(PORTFOLIO_ITEMS.flatMap((w) => w.presetServices));
    expect(SERVICE_OPTIONS.filter((o) => !used.has(o))).toEqual(["프로그램 개발", "앱 개발", "기타"]);
  });

  it("첫 화면: 카드 8장(분류 필 8개, '전체'만 눌림), 닫힌 dialog, 배지는 모두 '콘셉트 시안'", () => {
    const html = renderToString(createElement(NadaumHome));
    expect(html).not.toContain("프로젝트 준비 중");
    expect((html.match(/<button type="button" class="workCard" aria-haspopup="dialog"/g) ?? []).length).toBe(8);
    const chips = [...html.matchAll(/aria-pressed="(true|false)"[^>]*>([^<]+)</g)].map((m) => [m[2], m[1]]);
    expect(chips).toEqual(PORTFOLIO_COPY.filters.map((f, i) => [f.label, i === 0 ? "true" : "false"]));
    expect(html).toMatch(/<dialog class="workDialog"(?![^>]*\sopen)[^>]*>/);
    expect((html.match(new RegExp(`>${PORTFOLIO_COPY.kind.concept}</span>`, "g")) ?? []).length).toBe(8); // 배지만(사진 대체 글자 제외)
    expect(html).not.toContain(PORTFOLIO_COPY.kind.verified);
    expect(html).not.toContain(PORTFOLIO_COPY.live);
  });

  it("넣는 사례는 계약을 지킨다(공개 허락 사례·콘셉트 시안만, 실제 있는 사진·https 링크·폼 서비스 이름, id 중복 없음)", () => {
    const ids = new Set<string>();
    for (const w of PORTFOLIO_ITEMS) {
      expect(["verified", "concept"]).toContain(w.kind);
      expect(w.thumbnailSrc.startsWith("/brand/nadaum/")).toBe(true);
      expect(existsSync(join(process.cwd(), "public", w.thumbnailSrc)), w.thumbnailSrc).toBe(true);
      expect(w.thumbnailAlt.trim()).not.toBe("");
      if (w.liveUrl) expect(safeLiveUrl(w.liveUrl)).toBe(w.liveUrl);
      expect(w.presetServices.length).toBeGreaterThan(0);
      for (const p of w.presetServices) expect(SERVICE_OPTIONS).toContain(p);
      expect(ids.has(w.id)).toBe(false);
      ids.add(w.id);
    }
  });
});

describe("규칙", () => {
  it("분류 필은 4건 이상일 때만", () => {
    const three = ["a", "b", "c"].map((id) => sample(id, "verified", "website"));
    expect(showFilters(three)).toBe(false);
    expect(showFilters([...three, sample("d", "concept", "detail")])).toBe(true);
  });

  it("분류로 거른다(전체는 그대로)", () => {
    const items = [sample("a", "verified", "website"), sample("b", "concept", "detail"), sample("c", "verified", "logo")];
    expect(filterItems(items, "all").map((i) => i.id)).toEqual(["a", "b", "c"]);
    expect(filterItems(items, "detail").map((i) => i.id)).toEqual(["b"]);
    expect(filterItems(items, "music")).toEqual([]);
  });

  it("외부 링크는 https 만", () => {
    expect(safeLiveUrl("https://example.com/")).toBe("https://example.com/");
    expect(safeLiveUrl("http://example.com/")).toBeNull();
    expect(safeLiveUrl("javascript:alert(1)")).toBeNull();
    expect(safeLiveUrl("/상대경로")).toBeNull();
    expect(safeLiveUrl(undefined)).toBeNull();
  });

  it("실제 사례 여부는 verified 만 센다(콘셉트 시안은 세지 않음)", () => {
    expect(hasVerifiedWorks([sample("a", "concept", "website")])).toBe(false);
    expect(hasVerifiedWorks([sample("a", "concept", "website"), sample("b", "verified", "detail")])).toBe(true);
  });

  it("레일 이전·다음은 보이는 폭의 90%씩(0 폭이어도 최소 1px)", () => {
    expect(railStep(1000, 1)).toBe(900);
    expect(railStep(1000, -1)).toBe(-900);
    expect(railStep(0, 1)).toBe(1);
  });

  it("상담 미리 선택 신호: 새 모양(서비스+기타 글자)과 예전 배열 모양을 모두 읽고, 이상한 값은 버린다", () => {
    expect(readPreset({ services: ["기타"], other: " AI 음악 " })).toEqual({ services: ["기타"], other: "AI 음악" });
    expect(readPreset({ services: ["로고 제작"] })).toEqual({ services: ["로고 제작"] });
    expect(readPreset(["홈페이지 제작", 3])).toEqual({ services: ["홈페이지 제작"] });
    expect(readPreset({ services: "x", other: "  " })).toEqual({ services: [] });
    expect(readPreset(null)).toEqual({ services: [] });
  });
});

describe("카드·dialog 뼈대(합성 사례로 그려 봄)", () => {
  it("1~3건: 필 없음, 카드는 button, 배지·분류·제목·한 줄, 장식 ↗·이니셜은 화면 읽기에서 숨김, 닫힌 dialog, 이전·다음 단추 이름", () => {
    const html = renderToString(createElement(PortfolioWorks, { items: [sample("a", "verified", "website"), sample("b", "concept", "detail")] }));
    const t = text(html);
    expect(html).not.toContain("aria-pressed");
    expect((html.match(/<button type="button" class="workCard" aria-haspopup="dialog"/g) ?? []).length).toBe(2);
    for (const s of ["실제 사례", "콘셉트 시안", "홈페이지 제작", "합성 사례 a", "합성 한 줄 b"]) expect(t).toContain(s);
    expect(html).toContain('alt="합성 사례 a 대표 화면"');
    expect(html).toContain('<span class="thumbArrow" aria-hidden="true">↗</span>');
    expect(html).toContain('<span class="avatar" aria-hidden="true">TST</span>');
    expect(html).toMatch(/<dialog class="workDialog"(?![^>]*\sopen)[^>]*>/); // 처음엔 닫힘
    expect(html).toContain(`aria-label="${PORTFOLIO_COPY.prev}"`);
    expect(html).toContain(`aria-label="${PORTFOLIO_COPY.next}"`);
  });

  it("문구는 AGY 명세·v3 시안 그대로", () => {
    expect(PORTFOLIO_COPY).toMatchObject({
      kind: { verified: "실제 사례", concept: "콘셉트 시안" },
      close: "닫기",
      live: "새 창으로 사이트 보기 ↗",
      cta: "이 서비스로 상담하기",
      prev: "이전 작품",
      next: "다음 작품",
    });
    expect(PORTFOLIO_COPY.filters.map((f) => f.label)).toEqual(["전체", "홈페이지 제작", "상세페이지", "로고 제작", "광고·상품 이미지", "SNS 콘텐츠", "쇼츠·릴스 영상", "AI 음악"]);
  });
});
