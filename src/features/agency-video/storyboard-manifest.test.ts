import { describe, expect, it } from "vitest";
import { validateStoryboardManifest } from "./storyboard-manifest";

/** AGENCY-P3-STORYBOARD-MANIFEST-01: 로사장 v4.1 manifest 전체 검사 */
const C = { confirmedBy: "11111111-2222-4333-8444-555555555555", confirmedAt: "2026-12-18T10:00:00+09:00" };
const u = (s: string) => ({ origin: "user" as const, text: s, original: s });
const img = (n: number) => ({ assetId: `aaaaaaaa-bbbb-4ccc-8ddd-${String(n).padStart(12, "0")}`, versionNo: 1, confirmation: C });

const concept = (id: string, scenes: number, o: Record<string, unknown> = {}) => ({
  id,
  plannedSceneNos: Array.from({ length: scenes }, (_, i) => i + 1),
  images: Array.from({ length: scenes }, (_, i) => ({ ...img(i + 1), sceneNo: i + 1 })),
  captions: Array.from({ length: scenes }, (_, i) => ({ sceneNo: i + 1, title: u(`씬 ${i + 1}`), caption: u(`캡션 ${i + 1}`) })),
  title_en: u(`Concept ${id}`),
  title_kr: u("국문 컨셉"),
  tagline: u("한 줄"),
  project_brief: { intro: u("소개"), palette: ["#112233", "#AABBCC"], key_points: [{ title: u("포인트"), body: u("본문") }] },
  key_concepts: [{ name: u("이름"), body: u("본문") }],
  moodboard: { caption: u("무드"), images: [img(90), img(91)] },
  storyline: [{ label: u("도입"), text: u("이야기"), image: img(92) }, { text: u("전개") }],
  summary: { images: [img(93)] },
  ...o,
});

const manifest = (o: Record<string, unknown> = {}) => ({
  meta: { client: u("나다움"), project: u("봄 캠페인"), date: u("2026-12-18"), subtitle: u("AI VIDEO KEY VISUAL") },
  brand: { primary: "#0A1F44", accent: "#FFB400", logo: img(80), logo_on_dark: img(81) },
  brief: { background: [u("배경")], objectives: [u("목표")], target: [u("대상")], key_points: [u("지킬 것")] },
  concepts: [concept("A", 2)],
  closing: { headline: u("감사합니다"), body: null },
  ...o,
});

const codes = (r: ReturnType<typeof validateStoryboardManifest>, kind: "errors" | "warnings" = "errors") => r[kind].map((e) => `${e.code}@${e.where}`);

describe("validateStoryboardManifest", () => {
  it.each(["font_kr", "font_en"])("%s 글꼴 오류를 확정 전에 해당 항목에 표시한다", (field) => {
    const check = (name: string) => validateStoryboardManifest(manifest({ brand: { ...manifest().brand, [field]: name } }));
    for (const name of ['Noto "Sans"', "A&B Font", "<Font>", "O'Neil", "가".repeat(65), "Pretendard\t", " Pretendard", "Pretendard ", "A\nB", "", "TODO", "\u200B"]) {
      const r = check(name);
      expect(codes(r)).toEqual([`FONT_INVALID@brand.${field}`]);
      expect(r.manifest).toBeNull();
    }
    for (const name of ["Noto Sans KR", "나눔고딕", "A".repeat(64)]) expect(check(name).ok).toBe(true);
  });

  it("자동 요약만 12개 초과 시 컨셉별 분할을 안내하고 모든 씬을 유지한다", () => {
    const concepts = [
      concept("A", 12, { summary: undefined }),
      concept("B", 13, { summary: undefined }),
      concept("C", 20, { summary: null }),
      concept("D", 25, { summary: { images: [] } }),
      concept("E", 13),
    ];
    const r = validateStoryboardManifest(manifest({ concepts }));
    expect(r.ok).toBe(true);
    const split = r.warnings.filter((w) => w.code === "SUMMARY_SPLIT");
    expect(split.map((w) => w.where)).toEqual(["B.summary", "C.summary", "D.summary"]);
    expect(split[2].message).toContain("3장");
    expect(r.manifest?.concepts.map((c) => c.scenes.length)).toEqual([12, 13, 20, 25, 13]);
  });

  it("정상 입력: 원문 그대로 확정 판, 장 수 = 3 + (4 + 무드보드 + 스토리라인 + 씬)", () => {
    const keep = "  앞뒤 공백 유지 😀  ";
    const r = validateStoryboardManifest(manifest({ meta: { client: u(keep), project: u("봄"), date: u("2026-12-18") } }));
    expect(codes(r)).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.slideCount).toBe(3 + 4 + 1 + 1 + 2);
    const m = r.manifest!;
    expect(m.meta).toEqual({ client: keep, project: "봄", date: "2026-12-18", round: null, subtitle: null });
    expect(m.brand).toMatchObject({ primary: "#0A1F44", ink: null, sceneFit: "contain", logo: { assetId: img(80).assetId, versionNo: 1 } });
    const c = m.concepts[0];
    expect(c.titleEn).toBe("Concept A");
    expect(c.moodboard!.images).toHaveLength(2);
    expect(c.storyline.map((s) => [s.label, s.text, s.image?.assetId ?? null])).toEqual([["도입", "이야기", img(92).assetId], [null, "전개", null]]);
    expect(c.scenes.map((s) => [s.sceneNo, s.caption])).toEqual([[1, "캡션 1"], [2, "캡션 2"]]);
    expect(c.summaryImages).toHaveLength(1);
    expect(m.closing).toEqual({ headline: "감사합니다", body: null });
  });

  it("51장(컨셉 3 × 무드보드·스토리라인·씬 10)은 경고만, 씬 30개 모두 보존", () => {
    const r = validateStoryboardManifest(manifest({ concepts: ["A", "B", "C"].map((id) => concept(id, 10)) }));
    expect(r.ok).toBe(true);
    expect(r.slideCount).toBe(51);
    expect(codes(r, "warnings")).toContain("SLIDE_LIMIT_EXCEEDED@deck");
    expect(r.manifest!.concepts.flatMap((c) => c.scenes)).toHaveLength(30);
  });

  it("무드보드·스토리라인 유무는 본문에서 계산, 따로 준 boolean 이 다르면 오류", () => {
    const none = validateStoryboardManifest(manifest({ concepts: [concept("A", 2, { moodboard: null, storyline: [] })] }));
    expect(none.ok).toBe(true);
    expect(none.slideCount).toBe(3 + 4 + 2);
    const bad = validateStoryboardManifest(manifest({ concepts: [concept("A", 2, { moodboard: null, hasMoodboard: true, hasStoryline: false })] }));
    expect(codes(bad)).toEqual(["FLAG_MISMATCH@A.hasMoodboard", "FLAG_MISMATCH@A.hasStoryline"]);
    expect(bad.manifest).toBeNull();
    const same = validateStoryboardManifest(manifest({ concepts: [concept("A", 2, { hasMoodboard: true, hasStoryline: true })] }));
    expect(same.ok).toBe(true);
  });

  it("필수·개수 기준(원본 v4.1): 색, brief 빈 목록, key_points·key_concepts 1~4, storyline 6, palette 6, 무드보드·요약 12장, 빈 무드보드", () => {
    const many = (n: number, f: (i: number) => unknown) => Array.from({ length: n }, (_, i) => f(i));
    const r = validateStoryboardManifest(
      manifest({
        brand: { primary: "red", accent: "#FFB40", ink: "#12345G", paper: "#FFFFFF" },
        brief: { background: [], objectives: [u("목표")], target: [u("대상")], key_points: [u("지킬 것")] },
        concepts: [
          concept("A", 1, {
            project_brief: { palette: [...many(6, () => "#000000"), "#zzzzzz"], key_points: [] },
            key_concepts: many(5, () => ({ name: u("n"), body: u("b") })),
            storyline: many(7, () => ({ text: u("t") })),
            moodboard: { images: many(13, (i) => img(i + 100)) },
            summary: { images: many(13, (i) => img(i + 200)) },
          }),
          concept("B", 1, { moodboard: { images: [] }, project_brief: { key_points: many(5, () => ({ title: u("t"), body: u("b") })) }, key_concepts: [] }),
        ],
      }),
    );
    expect(codes(r).sort()).toEqual(
      [
        "COLOR_INVALID@brand.primary",
        "COLOR_INVALID@brand.accent",
        "COLOR_INVALID@brand.ink",
        "LIST_EMPTY@brief.background",
        "LIST_EMPTY@A.project_brief.key_points",
        "LIST_TOO_MANY@A.project_brief.palette",
        "COLOR_INVALID@A.project_brief.palette[6]",
        "LIST_TOO_MANY@A.key_concepts",
        "LIST_TOO_MANY@A.moodboard.images",
        "LIST_TOO_MANY@A.storyline",
        "LIST_TOO_MANY@A.summary.images",
        "LIST_TOO_MANY@B.project_brief.key_points",
        "LIST_EMPTY@B.key_concepts",
        "LIST_EMPTY@B.moodboard.images",
      ].sort(),
    );
    expect(r.manifest).toBeNull();
  });

  it("씬 밖 글도 덱 규칙: 빈 글·TODO·원문 변경·초안 미확인·확인 기록 형식, 그림은 자산 판·확정 기록", () => {
    const r = validateStoryboardManifest(
      manifest({
        meta: { client: u("​ "), project: { origin: "draft", text: "초안", confirmation: null }, date: { origin: "user", text: "2026-12-18", original: "2026-12-19" } },
        brand: { primary: "#000000", accent: "#FFFFFF", logo: { ...img(1), assetId: "not-uuid" }, logo_on_dark: { ...img(2), confirmation: null }, font_kr: "TODO" },
        concepts: [concept("A", 1, { key_concepts: [{ name: u("이름"), body: u("{{본문}}") }], storyline: [{ text: { origin: "draft", text: "확인됨", confirmation: { ...C, confirmedAt: "2026-02-30T10:00:00Z" } } }] })],
      }),
    );
    expect(codes(r).sort()).toEqual(
      [
        "TEXT_EMPTY@meta.client",
        "DRAFT_UNCONFIRMED@meta.project",
        "TEXT_ORIGINAL_CHANGED@meta.date",
        "ASSET_INVALID@brand.logo",
        "CONFIRMATION_MISSING@brand.logo_on_dark",
        "FONT_INVALID@brand.font_kr",
        "TEXT_PLACEHOLDER@A.key_concepts[0].body",
        "CONFIRMATION_INVALID@A.storyline[0].text",
      ].sort(),
    );
  });

  it("경고만(통과): brief 4개, 글자 수 초과(brief 90·title_en 40·키 컨셉 130·스토리라인 100), 씬 제목 없음", () => {
    const r = validateStoryboardManifest(
      manifest({
        brief: { background: [u("a"), u("b"), u("c"), u("d")], objectives: [u("가".repeat(91))], target: [u("대상")], key_points: [u("지킬 것")] },
        concepts: [
          concept("A", 2, {
            title_en: u("x".repeat(41)),
            key_concepts: [{ name: u("n"), body: u("나".repeat(131)) }],
            storyline: [{ text: u("다".repeat(101)) }],
            captions: [{ sceneNo: 1, caption: u("캡션") }, { sceneNo: 2, title: null, caption: u("캡션") }],
          }),
        ],
      }),
    );
    expect(r.ok).toBe(true);
    expect(codes(r, "warnings").sort()).toEqual(
      [
        "LIST_LONG@brief.background",
        "TEXT_TOO_LONG@brief.objectives[0]",
        "TEXT_TOO_LONG@A.title_en",
        "TEXT_TOO_LONG@A.key_concepts[0].body",
        "TEXT_TOO_LONG@A.storyline[0].text",
        "SCENE_TITLE_EMPTY@A.scene1.title",
        "SCENE_TITLE_EMPTY@A.scene2.title",
      ].sort(),
    );
  });

  it("씬 오류는 기존 덱 검사 그대로 전달(빠진 이미지·캡션은 채우지 않음)", () => {
    const r = validateStoryboardManifest(manifest({ concepts: [concept("A", 2, { images: [{ ...img(1), sceneNo: 1 }], captions: [{ sceneNo: 1, title: u("t"), caption: u("c") }] })] }));
    expect(codes(r)).toEqual(["IMAGE_MISSING@A.scene2.image", "CAPTION_MISSING@A.scene2.caption"]);
    expect(r.manifest).toBeNull();
  });

  it("요약 그림이 없거나 빈 목록이면 null(씬 그림 사용, 원본 규칙)", () => {
    for (const summary of [undefined, null, { images: [] }]) {
      const r = validateStoryboardManifest(manifest({ concepts: [concept("A", 1, { summary })] }));
      expect(r.ok, JSON.stringify(summary)).toBe(true);
      expect(r.manifest!.concepts[0].summaryImages).toBeNull();
    }
  });

  it("구조 오류는 예외 없이 STRUCTURE_INVALID(필수 칸 없음·scene_fit 값·origin·입력 전체)", () => {
    const noClient = manifest();
    delete (noClient.meta as Record<string, unknown>).client;
    expect(codes(validateStoryboardManifest(noClient))).toEqual(["STRUCTURE_INVALID@meta.client"]);
    expect(codes(validateStoryboardManifest(manifest({ brand: { primary: "#000000", accent: "#000000", scene_fit: "fill" } })))).toEqual(["STRUCTURE_INVALID@brand.scene_fit"]);
    expect(codes(validateStoryboardManifest(manifest({ concepts: [concept("A", 1, { title_en: { origin: "ai", text: "x" } })] })))).toEqual(["STRUCTURE_INVALID@concepts.0.title_en.origin"]);
    for (const raw of [null, undefined, 1, "x", [], {}]) {
      const r = validateStoryboardManifest(raw);
      expect(r.ok).toBe(false);
      expect(r.errors.every((e) => e.code === "STRUCTURE_INVALID")).toBe(true);
    }
  });
});
