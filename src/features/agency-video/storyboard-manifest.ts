import { z } from "zod";
import { charLength } from "@/domain/channel-draft/constants";
import { isStoryboardFontName } from "./storyboard-font";
import { deckManifestSchema, validateDeckManifest, type DeckConfirmation, type DeckIssue, type DeckScene, type DeckText } from "./deck-manifest";

/**
 * AGENCY-P3-STORYBOARD-MANIFEST-01: 로사장 storyboard-deck v4.1 manifest 전체(meta·brand·brief·컨셉 상세·무드보드·스토리라인·요약·closing) 입력 검사.
 * - 씬(기획 번호·확정 이미지·캡션)은 validateDeckManifest 를 그대로 부른다. 무드보드·스토리라인 유무는 본문에서 계산해 넘긴다(따로 받은 boolean 과 다르면 오류).
 * - 모든 글은 DeckText(사용자 원문 그대로 / 초안은 확인 기록). 그림은 자산 판(assetId+versionNo)과 확정 기록. 빠진 값은 채우지 않고 오류.
 * - 원본 기준: 필수 meta.client·project·date, brand.primary·accent(#RRGGBB), brief 4목록, title_en, project_brief.key_points 1~4, key_concepts 1~4, 씬.
 *   개수 상한 key_points·key_concepts 4, storyline 6, palette 6 은 오류. 무드보드·요약 12장은 원본이 넘는 장을 버리지만 여기서는 자르지 않으려고 오류로 막는다.
 * - 글자 수·brief 3개 초과·씬 제목 없음·40장 초과는 경고만(줄이거나 자르지 않음).
 */

export const STORYBOARD_LIMITS = {
  conceptTitleChars: 40,
  keyPointBodyChars: 150,
  keyConceptBodyChars: 130,
  briefItemChars: 90,
  briefItemsRecommended: 3,
  storylineTextChars: 100,
  keyItemsMax: 4,
  storylineStepsMax: 6,
  paletteMax: 6,
  gridImagesMax: 12,
} as const;

// 기존 덱 검사와 같은 스키마 조각을 그대로 쓴다(복제 대신 꺼내 쓰기)
const deckConcept = deckManifestSchema.shape.concepts.element;
const textSchema = deckConcept.shape.captions.element.shape.caption;
const confirmationSchema = deckConcept.shape.images.element.shape.confirmation;
const imageRefSchema = z.object({ assetId: z.string(), versionNo: z.number(), confirmation: confirmationSchema });

const conceptSchema = deckConcept.extend({
  title_en: textSchema,
  title_kr: textSchema.nullable().optional(),
  tagline: textSchema.nullable().optional(),
  project_brief: z.object({
    intro: textSchema.nullable().optional(),
    palette: z.array(z.string()).optional(),
    key_points: z.array(z.object({ title: textSchema, body: textSchema })),
  }),
  key_concepts: z.array(z.object({ name: textSchema, body: textSchema })),
  moodboard: z.object({ caption: textSchema.nullable().optional(), images: z.array(imageRefSchema) }).nullable().optional(),
  storyline: z.array(z.object({ label: textSchema.nullable().optional(), text: textSchema, image: imageRefSchema.nullable().optional() })).optional(),
  summary: z.object({ images: z.array(imageRefSchema) }).nullable().optional(),
});

export const storyboardManifestSchema = z.object({
  meta: z.object({ client: textSchema, project: textSchema, date: textSchema, round: textSchema.nullable().optional(), subtitle: textSchema.nullable().optional() }),
  brand: z.object({
    primary: z.string(),
    accent: z.string(),
    ink: z.string().nullable().optional(),
    paper: z.string().nullable().optional(),
    font_kr: z.string().nullable().optional(),
    font_en: z.string().nullable().optional(),
    logo: imageRefSchema.nullable().optional(),
    logo_on_dark: imageRefSchema.nullable().optional(),
    scene_fit: z.enum(["contain", "cover"]).nullable().optional(),
  }),
  brief: z.object({ background: z.array(textSchema), objectives: z.array(textSchema), target: z.array(textSchema), key_points: z.array(textSchema) }),
  concepts: z.array(conceptSchema),
  closing: z.object({ headline: textSchema.nullable().optional(), body: textSchema.nullable().optional() }).nullable().optional(),
});

export type StoryboardManifestInput = z.infer<typeof storyboardManifestSchema>;

export type StoryboardIssueCode =
  | DeckIssue["code"]
  | "COLOR_INVALID"
  | "FONT_INVALID"
  | "LIST_EMPTY"
  | "LIST_TOO_MANY"
  | "LIST_LONG"
  | "FLAG_MISMATCH"
  | "SUMMARY_SPLIT"
  | "SCENE_TITLE_EMPTY";

export interface StoryboardIssue {
  code: StoryboardIssueCode;
  where: string;
  message: string;
}

export interface StoryboardImageRef {
  assetId: string;
  versionNo: number;
}

/** 검사를 통과한 확정 판(글은 원문 그대로) */
export interface StoryboardManifest {
  meta: { client: string; project: string; date: string; round: string | null; subtitle: string | null };
  brand: {
    primary: string;
    accent: string;
    ink: string | null;
    paper: string | null;
    fontKr: string | null;
    fontEn: string | null;
    logo: StoryboardImageRef | null;
    logoOnDark: StoryboardImageRef | null;
    sceneFit: "contain" | "cover";
  };
  brief: { background: string[]; objectives: string[]; target: string[]; keyPoints: string[] };
  concepts: Array<{
    id: string;
    titleEn: string;
    titleKr: string | null;
    tagline: string | null;
    projectBrief: { intro: string | null; palette: string[]; keyPoints: Array<{ title: string; body: string }> };
    keyConcepts: Array<{ name: string; body: string }>;
    moodboard: { caption: string | null; images: StoryboardImageRef[] } | null;
    storyline: Array<{ label: string | null; text: string; image: StoryboardImageRef | null }>;
    scenes: DeckScene[];
    /** null 이면(요약 없음·빈 목록) 요약에 씬 이미지를 쓴다(원본 규칙) */
    summaryImages: StoryboardImageRef[] | null;
  }>;
  closing: { headline: string | null; body: string | null } | null;
}

export interface StoryboardManifestResult {
  ok: boolean;
  errors: StoryboardIssue[];
  warnings: StoryboardIssue[];
  slideCount: number;
  manifest: StoryboardManifest | null;
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
// shortcut: 아래 셋은 deck-manifest.ts 안의 같은 규칙을 옮긴 것(그 파일이 export 하지 않음). 그 파일을 고칠 수 있게 되면 export 로 합친다.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-](\d{2}):(\d{2}))$/;
const PLACEHOLDER_RE = /TODO|\{\{/;
const BLANK_RE = /^[\s​-‍⁠﻿]*$/;

function isIsoInstant(s: unknown): boolean {
  const m = typeof s === "string" ? ISO_RE.exec(s) : null;
  if (!m) return false;
  const [y, mo, d, h, mi, sec = 0, oh = 0, om = 0] = m.slice(1).map((x) => (x === undefined ? undefined : Number(x)));
  const day = new Date(Date.UTC(y!, mo! - 1, d!));
  return day.getUTCFullYear() === y && day.getUTCMonth() === mo! - 1 && day.getUTCDate() === d && h! <= 23 && mi! <= 59 && sec <= 59 && oh <= 14 && om <= 59;
}

const STRUCTURE_MESSAGES: Record<string, string> = {
  invalid_type: "값의 종류가 맞지 않거나 필수 칸이 없습니다.",
  invalid_union: "허용하지 않는 origin 값입니다('user' 또는 'draft').",
  invalid_value: "허용하지 않는 값입니다.",
};

/** 외부 입력도 받는다. 구조가 틀리면 예외 없이 STRUCTURE_INVALID 목록을 돌려준다 */
export function validateStoryboardManifest(raw: unknown): StoryboardManifestResult {
  const parsed = storyboardManifestSchema.safeParse(raw);
  if (!parsed.success) {
    const errors = parsed.error.issues.map((i) => ({
      code: "STRUCTURE_INVALID" as const,
      where: i.path.length ? i.path.map(String).join(".") : "(입력 전체)",
      message: STRUCTURE_MESSAGES[i.code] ?? "입력 구조가 올바르지 않습니다.",
    }));
    return { ok: false, errors, warnings: [], slideCount: 0, manifest: null };
  }
  const input = parsed.data;
  const errors: StoryboardIssue[] = [];
  const warnings: StoryboardIssue[] = [];
  const err = (code: StoryboardIssueCode, where: string, message: string) => errors.push({ code, where, message });
  const warn = (code: StoryboardIssueCode, where: string, message: string) => warnings.push({ code, where, message });

  const confirmationOk = (c: DeckConfirmation | null | undefined, where: string) => {
    if (!c) return err("CONFIRMATION_MISSING", where, "확정 기록(누가·언제)이 없습니다.");
    if (!UUID_RE.test(c.confirmedBy ?? "") || !isIsoInstant(c.confirmedAt)) err("CONFIRMATION_INVALID", where, "확정 기록의 사람 id 또는 시각 형식이 올바르지 않습니다.");
  };
  /** 글 검사(덱 검사와 같은 규칙). 통과하든 아니든 원문을 돌려준다(오류가 있으면 결과 전체를 버린다) */
  const text = (t: DeckText, where: string, limit?: number): string => {
    if (BLANK_RE.test(t.text)) {
      err("TEXT_EMPTY", where, "문구가 비어 있습니다.");
      return t.text;
    }
    if (PLACEHOLDER_RE.test(t.text)) err("TEXT_PLACEHOLDER", where, "미완성 표시(TODO 또는 {{)가 남아 있습니다.");
    if (t.origin === "user") {
      if (t.text !== t.original) err("TEXT_ORIGINAL_CHANGED", where, "사용자가 준 원문과 다릅니다. 원문을 고쳐 쓰지 않습니다.");
    } else if (!t.confirmation) err("DRAFT_UNCONFIRMED", where, "초안 문구는 확인을 받은 뒤에 넣습니다.");
    else confirmationOk(t.confirmation, where);
    const n = charLength(t.text);
    if (limit !== undefined && n > limit) warn("TEXT_TOO_LONG", where, `${n}자입니다. ${limit}자 이하를 권장합니다(자동으로 줄이지 않음).`);
    return t.text;
  };
  const opt = (t: DeckText | null | undefined, where: string, limit?: number) => (t ? text(t, where, limit) : null);
  const image = (r: z.infer<typeof imageRefSchema>, where: string): StoryboardImageRef => {
    if (!UUID_RE.test(r.assetId) || !Number.isInteger(r.versionNo) || r.versionNo < 1) err("ASSET_INVALID", where, "자산 id 또는 판 번호가 올바르지 않습니다.");
    confirmationOk(r.confirmation, where);
    return { assetId: r.assetId, versionNo: r.versionNo };
  };
  const color = (v: string, where: string) => {
    if (!HEX_RE.test(v)) err("COLOR_INVALID", where, "색은 #RRGGBB 형식이어야 합니다.");
    return v;
  };
  const count = (n: number, where: string, min: number, max: number | null, label: string) => {
    if (n < min) err("LIST_EMPTY", where, `${label}이(가) 비어 있습니다.`);
    if (max !== null && n > max) err("LIST_TOO_MANY", where, `${label}은(는) 최대 ${max}개입니다(현재 ${n}개). 잘라 내지 않습니다.`);
  };

  // meta
  const meta = {
    client: text(input.meta.client, "meta.client"),
    project: text(input.meta.project, "meta.project"),
    date: text(input.meta.date, "meta.date"),
    round: opt(input.meta.round, "meta.round"),
    subtitle: opt(input.meta.subtitle, "meta.subtitle"),
  };

  // brand
  const b = input.brand;
  for (const k of ["font_kr", "font_en"] as const) {
    const f = b[k];
    if (f != null && !isStoryboardFontName(f)) {
      const label = k === "font_kr" ? "한글" : "영문";
      err("FONT_INVALID", `brand.${k}`, `${label} 글꼴 이름은 1~64자로 입력해 주세요. 앞뒤 공백, 제어 문자, 꺾쇠, 따옴표, & 및 미완성 표시는 사용할 수 없습니다.`);
    }
  }
  const brand: StoryboardManifest["brand"] = {
    primary: color(b.primary, "brand.primary"),
    accent: color(b.accent, "brand.accent"),
    ink: b.ink == null ? null : color(b.ink, "brand.ink"),
    paper: b.paper == null ? null : color(b.paper, "brand.paper"),
    fontKr: b.font_kr ?? null,
    fontEn: b.font_en ?? null,
    logo: b.logo ? image(b.logo, "brand.logo") : null,
    logoOnDark: b.logo_on_dark ? image(b.logo_on_dark, "brand.logo_on_dark") : null,
    sceneFit: b.scene_fit ?? "contain",
  };

  // brief
  const briefList = (k: "background" | "objectives" | "target" | "key_points") => {
    const items = input.brief[k];
    count(items.length, `brief.${k}`, 1, null, `brief.${k}`);
    if (items.length > STORYBOARD_LIMITS.briefItemsRecommended) warn("LIST_LONG", `brief.${k}`, `항목이 ${items.length}개입니다. ${STORYBOARD_LIMITS.briefItemsRecommended}개 이하를 권장합니다.`);
    return items.map((t, i) => text(t, `brief.${k}[${i}]`, STORYBOARD_LIMITS.briefItemChars));
  };
  const brief = { background: briefList("background"), objectives: briefList("objectives"), target: briefList("target"), keyPoints: briefList("key_points") };

  // 컨셉 상세(씬은 아래 validateDeckManifest)
  const L = STORYBOARD_LIMITS;
  const details = input.concepts.map((c, ci) => {
    const w = /^[A-Za-z0-9]{1,10}$/.test(c.id) ? c.id : `concepts[${ci}]`;
    const hasMoodboard = c.moodboard != null;
    const hasStoryline = (c.storyline ?? []).length > 0;
    for (const [flag, actual, label] of [[c.hasMoodboard, hasMoodboard, "hasMoodboard"], [c.hasStoryline, hasStoryline, "hasStoryline"]] as const) {
      if (flag !== undefined && flag !== actual) err("FLAG_MISMATCH", `${w}.${label}`, `${label}(${flag})이(가) 실제 내용 유무(${actual})와 다릅니다.`);
    }
    const pb = c.project_brief;
    count(pb.key_points.length, `${w}.project_brief.key_points`, 1, L.keyItemsMax, "project_brief.key_points");
    count((pb.palette ?? []).length, `${w}.project_brief.palette`, 0, L.paletteMax, "project_brief.palette");
    count(c.key_concepts.length, `${w}.key_concepts`, 1, L.keyItemsMax, "key_concepts");
    if (c.moodboard) count(c.moodboard.images.length, `${w}.moodboard.images`, 1, L.gridImagesMax, "moodboard.images");
    count((c.storyline ?? []).length, `${w}.storyline`, 0, L.storylineStepsMax, "storyline");
    if (c.summary) count(c.summary.images.length, `${w}.summary.images`, 0, L.gridImagesMax, "summary.images");
    for (const cap of c.captions) if (!cap.title) warn("SCENE_TITLE_EMPTY", `${w}.scene${cap.sceneNo}.title`, `씬 ${cap.sceneNo}번 제목이 비어 있습니다.`);
    return {
      flags: { hasMoodboard, hasStoryline },
      out: {
        id: c.id,
        titleEn: text(c.title_en, `${w}.title_en`, L.conceptTitleChars),
        titleKr: opt(c.title_kr, `${w}.title_kr`),
        tagline: opt(c.tagline, `${w}.tagline`),
        projectBrief: {
          intro: opt(pb.intro, `${w}.project_brief.intro`),
          palette: (pb.palette ?? []).map((v, i) => color(v, `${w}.project_brief.palette[${i}]`)),
          keyPoints: pb.key_points.map((k, i) => ({ title: text(k.title, `${w}.project_brief.key_points[${i}].title`), body: text(k.body, `${w}.project_brief.key_points[${i}].body`, L.keyPointBodyChars) })),
        },
        keyConcepts: c.key_concepts.map((k, i) => ({ name: text(k.name, `${w}.key_concepts[${i}].name`), body: text(k.body, `${w}.key_concepts[${i}].body`, L.keyConceptBodyChars) })),
        moodboard: c.moodboard ? { caption: opt(c.moodboard.caption, `${w}.moodboard.caption`), images: c.moodboard.images.map((r, i) => image(r, `${w}.moodboard.images[${i}]`)) } : null,
        storyline: (c.storyline ?? []).map((s, i) => ({ label: opt(s.label, `${w}.storyline[${i}].label`), text: text(s.text, `${w}.storyline[${i}].text`, L.storylineTextChars), image: s.image ? image(s.image, `${w}.storyline[${i}].image`) : null })),
        summaryImages: c.summary?.images.length ? c.summary.images.map((r, i) => image(r, `${w}.summary.images[${i}]`)) : null,
      },
    };
  });

  const closing = input.closing ? { headline: opt(input.closing.headline, "closing.headline"), body: opt(input.closing.body, "closing.body") } : null;

  // 씬·컨셉 id·장 수는 기존 덱 검사 그대로(무드보드·스토리라인 유무는 본문에서 계산한 값)
  const deck = validateDeckManifest({
    concepts: input.concepts.map((c, i) => ({ id: c.id, plannedSceneNos: c.plannedSceneNos, images: c.images, captions: c.captions, ...details[i].flags })),
  });
  errors.push(...deck.errors);
  warnings.push(...deck.warnings);
  // 입력 장 수는 기존 기준을 유지하고, 실제 추가 장 수는 슬라이드 구성 단계에서 계산한다.
  for (const [i, concept] of deck.concepts.entries()) {
    const { id, summaryImages } = details[i].out;
    if (summaryImages === null && concept.scenes.length > L.gridImagesMax) {
      const pages = Math.ceil(concept.scenes.length / L.gridImagesMax);
      warn("SUMMARY_SPLIT", `${id}.summary`, `씬 이미지 ${concept.scenes.length}개를 빠짐없이 담기 위해 자동 요약을 ${pages}장으로 나눕니다.`);
    }
  }

  const ok = errors.length === 0;
  const manifest: StoryboardManifest | null = ok
    ? { meta, brand, brief, concepts: details.map((d, i) => ({ ...d.out, scenes: deck.concepts[i].scenes })), closing }
    : null;
  return { ok, errors, warnings, slideCount: deck.slideCount, manifest };
}
