import { z } from "zod";
import { charLength } from "@/domain/channel-draft/constants";

/**
 * AGENCY-P3-DECK-MANIFEST-01: 광고 영상 제안서(덱) 조립 직전 입력 검사. 순수 함수(DB·화면·외부 호출 없음).
 * - 씬 번호(sceneNo)는 1단계 기획서에서 정한 번호를 끝까지 쓴다. 배열 순서로 번호를 다시 매기지 않는다.
 * - 기획·이미지·캡션의 씬 번호 집합이 같아야 한다. 빠진 이미지·문구는 지어내지 않고 오류로 멈춘다.
 * - 확정 이미지는 자산 판(assetId + versionNo)으로 고정하고, 누가·언제 확정했는지 기록이 있어야 한다.
 * - 사용자 문구는 원문 그대로여야 한다(공백 정리도 하지 않음). 초안 문구는 사람 확인 기록이 있어야 한다.
 * - 번호 불연속·글자 수 초과·40장 초과는 경고만. 문구를 줄이거나 장을 잘라 내지 않는다.
 */

export const DECK_LIMITS = {
  slidesRecommendedMax: 40,
  sceneTitleChars: 30,
  sceneCaptionChars: 140,
} as const;

/*
 * 외부 입력(DB·JSON) 구조 검사. 모양만 본다(칸 종류·필수 여부·origin 값·옵션 boolean).
 * 씬 번호 정수 여부·uuid·날짜 같은 값 검사는 아래 validateDeckManifest 가 기존 오류 코드로 한다.
 * 글은 변형하지 않는다(trim·정규화 없음).
 */
const confirmationSchema = z.object({
  /** 확정한 사람(사용자 id, uuid) */
  confirmedBy: z.string(),
  /** 확정 시각(ISO 8601, 시간대 포함) */
  confirmedAt: z.string(),
});

const assetSchema = z.object({
  sceneNo: z.number(),
  assetId: z.string(),
  versionNo: z.number(),
  confirmation: confirmationSchema.nullable(),
});

const textSchema = z.discriminatedUnion("origin", [
  z.object({ origin: z.literal("user"), text: z.string(), original: z.string() }),
  z.object({ origin: z.literal("draft"), text: z.string(), confirmation: confirmationSchema.nullable() }),
]);

const captionSchema = z.object({
  sceneNo: z.number(),
  title: textSchema.nullable().optional(),
  caption: textSchema,
});

const conceptSchema = z.object({
  id: z.string(),
  /** 1단계 기획서의 씬 번호 */
  plannedSceneNos: z.array(z.number()),
  images: z.array(assetSchema),
  captions: z.array(captionSchema),
  hasMoodboard: z.boolean().optional(),
  hasStoryline: z.boolean().optional(),
});

export const deckManifestSchema = z.object({ concepts: z.array(conceptSchema) });

export type DeckConfirmation = z.infer<typeof confirmationSchema>;
export type DeckConfirmedAsset = z.infer<typeof assetSchema>;
export type DeckText = z.infer<typeof textSchema>;
export type DeckCaption = z.infer<typeof captionSchema>;
export type DeckConcept = z.infer<typeof conceptSchema>;
export type DeckManifestInput = z.infer<typeof deckManifestSchema>;

export type DeckIssueCode =
  | "STRUCTURE_INVALID"
  | "CONCEPTS_EMPTY"
  | "CONCEPT_ID_INVALID"
  | "CONCEPT_ID_DUPLICATE"
  | "PLAN_EMPTY"
  | "SCENE_NO_INVALID"
  | "PLAN_SCENE_DUPLICATE"
  | "IMAGE_SCENE_DUPLICATE"
  | "CAPTION_SCENE_DUPLICATE"
  | "IMAGE_MISSING"
  | "IMAGE_UNPLANNED"
  | "CAPTION_MISSING"
  | "CAPTION_UNPLANNED"
  | "ASSET_INVALID"
  | "CONFIRMATION_MISSING"
  | "CONFIRMATION_INVALID"
  | "TEXT_EMPTY"
  | "TEXT_PLACEHOLDER"
  | "TEXT_ORIGINAL_CHANGED"
  | "DRAFT_UNCONFIRMED"
  | "SCENE_NOT_CONTIGUOUS"
  | "TEXT_TOO_LONG"
  | "SLIDE_LIMIT_EXCEEDED";

export interface DeckIssue {
  code: DeckIssueCode;
  /** 위치(예: "A.scene3.caption") */
  where: string;
  message: string;
}

export interface DeckScene {
  sceneNo: number;
  image: { assetId: string; versionNo: number };
  title: string | null;
  caption: string;
}

export interface DeckManifestResult {
  ok: boolean;
  errors: DeckIssue[];
  warnings: DeckIssue[];
  /** 예상 슬라이드 수: 표지·브리프·마무리 3 + 컨셉마다(섹션·프로젝트 브리프·키 컨셉·요약 4 + 무드보드·스토리라인 + 씬 수) */
  slideCount: number;
  /** 오류가 없을 때만: 컨셉별 씬을 씬 번호순으로 */
  concepts: Array<{ id: string; scenes: DeckScene[] }>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// 날짜·시각·시간대까지 있는 ISO 8601만(시간대 없는 값은 해석이 실행 환경마다 달라짐)
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-](\d{2}):(\d{2}))$/;

/** 형식과 실제 달력 값을 함께 본다. Date.parse 는 2월 30일을 3월 2일로 고쳐 받으므로 쓰지 않는다 */
function isIsoInstant(s: unknown): boolean {
  const m = typeof s === "string" ? ISO_RE.exec(s) : null;
  if (!m) return false;
  const [y, mo, d, h, mi, sec = 0, oh = 0, om = 0] = m.slice(1).map((x) => (x === undefined ? undefined : Number(x)));
  // Date.UTC 는 넘친 날을 다음 달로 넘기므로, 되돌려 읽은 연·월·일이 같아야 실제 날짜다(윤년 2/29 포함)
  const day = new Date(Date.UTC(y!, mo! - 1, d!));
  return (
    day.getUTCFullYear() === y && day.getUTCMonth() === mo! - 1 && day.getUTCDate() === d &&
    h! <= 23 && mi! <= 59 && sec <= 59 && oh <= 14 && om <= 59
  );
}
const CONCEPT_ID_RE = /^[A-Za-z0-9]{1,10}$/;
const PLACEHOLDER_RE = /TODO|\{\{/;
// 공백·줄바꿈과 폭 없는 문자(U+200B~U+200D, U+2060, U+FEFF)만 있으면 빈 문구로 본다
const BLANK_RE = /^[\s​-‍⁠﻿]*$/;

const isSceneNo = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1;

const STRUCTURE_MESSAGES: Record<string, string> = {
  invalid_type: "값의 종류가 맞지 않거나 필수 칸이 없습니다.",
  invalid_union: "허용하지 않는 origin 값입니다('user' 또는 'draft').",
  invalid_value: "허용하지 않는 값입니다.",
};

/** 외부 입력도 받는다. 구조가 틀리면 예외 없이 STRUCTURE_INVALID 목록과 빈 결과를 돌려준다 */
export function validateDeckManifest(raw: unknown): DeckManifestResult {
  const parsed = deckManifestSchema.safeParse(raw);
  if (!parsed.success) {
    const errors = parsed.error.issues.map((i) => ({
      code: "STRUCTURE_INVALID" as const,
      where: i.path.length ? i.path.map(String).join(".") : "(입력 전체)",
      message: STRUCTURE_MESSAGES[i.code] ?? "입력 구조가 올바르지 않습니다.",
    }));
    return { ok: false, errors, warnings: [], slideCount: 0, concepts: [] };
  }
  const input = parsed.data;
  const errors: DeckIssue[] = [];
  const warnings: DeckIssue[] = [];
  const err = (code: DeckIssueCode, where: string, message: string) => errors.push({ code, where, message });
  const warn = (code: DeckIssueCode, where: string, message: string) => warnings.push({ code, where, message });

  const confirmationOk = (c: DeckConfirmation | null | undefined, where: string) => {
    if (!c) return err("CONFIRMATION_MISSING", where, "확정 기록(누가·언제)이 없습니다.");
    if (!UUID_RE.test(c.confirmedBy ?? "") || !isIsoInstant(c.confirmedAt)) {
      err("CONFIRMATION_INVALID", where, "확정 기록의 사람 id 또는 시각 형식이 올바르지 않습니다.");
    }
  };

  /** 문구 검사. 통과하면 저장할 글(원문 그대로)을 돌려준다 */
  const textOk = (t: DeckText, where: string, limit: number): string | null => {
    if (BLANK_RE.test(t.text)) {
      err("TEXT_EMPTY", where, "문구가 비어 있습니다.");
      return null;
    }
    if (PLACEHOLDER_RE.test(t.text)) err("TEXT_PLACEHOLDER", where, "미완성 표시(TODO 또는 {{)가 남아 있습니다.");
    if (t.origin === "user") {
      if (t.text !== t.original) err("TEXT_ORIGINAL_CHANGED", where, "사용자가 준 원문과 다릅니다. 원문을 고쳐 쓰지 않습니다.");
    } else if (!t.confirmation) {
      err("DRAFT_UNCONFIRMED", where, "초안 문구는 확인을 받은 뒤에 넣습니다.");
    } else {
      confirmationOk(t.confirmation, where);
    }
    const n = charLength(t.text);
    if (n > limit) warn("TEXT_TOO_LONG", where, `${n}자입니다. ${limit}자 이하를 권장합니다(자동으로 줄이지 않음).`);
    return t.text;
  };

  /** 씬 번호별로 모으고 잘못된 번호·중복을 알린다 */
  const bySceneNo = <T extends { sceneNo: number }>(items: readonly T[], where: string, dup: DeckIssueCode, label: string) => {
    const map = new Map<number, T>();
    for (const it of items) {
      if (!isSceneNo(it.sceneNo)) {
        err("SCENE_NO_INVALID", where, `${label}의 씬 번호(${String(it.sceneNo)})는 1 이상의 정수여야 합니다.`);
      } else if (map.has(it.sceneNo)) {
        err(dup, `${where}.scene${it.sceneNo}`, `${label}에 씬 ${it.sceneNo}번이 두 번 있습니다.`);
      } else {
        map.set(it.sceneNo, it);
      }
    }
    return map;
  };

  const concepts = Array.isArray(input?.concepts) ? input.concepts : [];
  if (concepts.length === 0) err("CONCEPTS_EMPTY", "concepts", "컨셉이 하나 이상 있어야 합니다.");

  let slideCount = 3;
  const seenIds = new Set<string>();
  const out: DeckManifestResult["concepts"] = [];

  for (const [ci, c] of concepts.entries()) {
    const id = typeof c.id === "string" ? c.id : "";
    const w = CONCEPT_ID_RE.test(id) ? id : `concepts[${ci}]`;
    if (!CONCEPT_ID_RE.test(id)) err("CONCEPT_ID_INVALID", w, "컨셉 id 는 영문·숫자 1~10자여야 합니다.");
    else if (seenIds.has(id)) err("CONCEPT_ID_DUPLICATE", w, `컨셉 id '${id}' 가 중복입니다.`);
    seenIds.add(id);

    const planned: number[] = [];
    const plannedSet = new Set<number>();
    for (const n of c.plannedSceneNos ?? []) {
      if (!isSceneNo(n)) err("SCENE_NO_INVALID", `${w}.plan`, `기획서 씬 번호(${String(n)})는 1 이상의 정수여야 합니다.`);
      else if (plannedSet.has(n)) err("PLAN_SCENE_DUPLICATE", `${w}.plan.scene${n}`, `기획서에 씬 ${n}번이 두 번 있습니다.`);
      else {
        plannedSet.add(n);
        planned.push(n);
      }
    }
    planned.sort((a, b) => a - b);
    if (planned.length === 0) err("PLAN_EMPTY", `${w}.plan`, "기획서 씬이 하나도 없습니다.");
    else if (planned.some((n, i) => n !== i + 1)) warn("SCENE_NOT_CONTIGUOUS", `${w}.plan`, `씬 번호가 1부터 이어지지 않습니다(${planned.join(", ")}). 번호는 다시 매기지 않습니다.`);

    const images = bySceneNo(c.images ?? [], `${w}.images`, "IMAGE_SCENE_DUPLICATE", "이미지");
    const captions = bySceneNo(c.captions ?? [], `${w}.captions`, "CAPTION_SCENE_DUPLICATE", "캡션");

    for (const n of images.keys()) if (!plannedSet.has(n)) err("IMAGE_UNPLANNED", `${w}.scene${n}.image`, `기획서에 없는 씬 ${n}번 이미지입니다.`);
    for (const n of captions.keys()) if (!plannedSet.has(n)) err("CAPTION_UNPLANNED", `${w}.scene${n}.caption`, `기획서에 없는 씬 ${n}번 캡션입니다.`);

    const scenes: DeckScene[] = [];
    for (const n of planned) {
      const sw = `${w}.scene${n}`;
      const img = images.get(n);
      const cap = captions.get(n);
      if (!img) err("IMAGE_MISSING", `${sw}.image`, `씬 ${n}번 확정 이미지가 없습니다. 다른 이미지로 채우지 않습니다.`);
      else {
        if (!UUID_RE.test(img.assetId ?? "") || !isSceneNo(img.versionNo)) err("ASSET_INVALID", `${sw}.image`, "자산 id 또는 판 번호가 올바르지 않습니다.");
        confirmationOk(img.confirmation, `${sw}.image`);
      }
      if (!cap) err("CAPTION_MISSING", `${sw}.caption`, `씬 ${n}번 캡션이 없습니다. 문구를 지어내지 않습니다.`);
      const caption = cap ? textOk(cap.caption, `${sw}.caption`, DECK_LIMITS.sceneCaptionChars) : null;
      const title = cap?.title ? textOk(cap.title, `${sw}.title`, DECK_LIMITS.sceneTitleChars) : null;
      if (img && caption !== null) scenes.push({ sceneNo: n, image: { assetId: img.assetId, versionNo: img.versionNo }, title, caption });
    }

    slideCount += 4 + (c.hasMoodboard ? 1 : 0) + (c.hasStoryline ? 1 : 0) + planned.length;
    out.push({ id, scenes });
  }

  if (slideCount > DECK_LIMITS.slidesRecommendedMax) {
    warn("SLIDE_LIMIT_EXCEEDED", "deck", `예상 ${slideCount}장으로 ${DECK_LIMITS.slidesRecommendedMax}장을 넘습니다. 장을 잘라 내지 않습니다.`);
  }

  const ok = errors.length === 0;
  return { ok, errors, warnings, slideCount, concepts: ok ? out : [] };
}
