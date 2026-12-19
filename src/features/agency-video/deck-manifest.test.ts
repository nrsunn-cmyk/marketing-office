import { describe, expect, it } from "vitest";
import { type DeckCaption, type DeckConcept, type DeckConfirmation, type DeckConfirmedAsset, validateDeckManifest } from "./deck-manifest";

/** AGENCY-P3-DECK-MANIFEST-01: 덱 조립 직전 입력 검사(씬 번호 고정·번호 일치·확정 판·원문 보존) */
const USER = "11111111-1111-4111-8111-111111111111";
const ASSET = (n: number) => `22222222-2222-4222-8222-${String(n).padStart(12, "0")}`;
const OK_CONF: DeckConfirmation = { confirmedBy: USER, confirmedAt: "2026-12-18T10:00:00+09:00" };
const img = (sceneNo: number, o: Partial<DeckConfirmedAsset> = {}): DeckConfirmedAsset => ({ sceneNo, assetId: ASSET(sceneNo), versionNo: 2, confirmation: OK_CONF, ...o });
const cap = (sceneNo: number, text = `씬 ${sceneNo} 캡션`): DeckCaption => ({ sceneNo, caption: { origin: "user", text, original: text } });
const concept = (nos: number[], o: Partial<DeckConcept> = {}): DeckConcept => ({ id: "A", plannedSceneNos: nos, images: nos.map((n) => img(n)), captions: nos.map((n) => cap(n)), ...o });
const codes = (xs: { code: string }[]) => xs.map((x) => x.code);

describe("정상 입력", () => {
  it("배열 순서가 섞여도 씬 번호순으로 내보내고, 확정 판·원문 그대로", () => {
    const c = concept([1, 2, 3], { images: [img(3), img(1), img(2, { versionNo: 7 })], captions: [cap(2), cap(3), cap(1, "  앞뒤 공백도 원문  ")] });
    const r = validateDeckManifest({ concepts: [c] });
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.slideCount).toBe(3 + 4 + 3);
    const s = r.concepts[0].scenes;
    expect(s.map((x) => x.sceneNo)).toEqual([1, 2, 3]);
    expect(s[1].image).toEqual({ assetId: ASSET(2), versionNo: 7 });
    expect(s[0].caption).toBe("  앞뒤 공백도 원문  ");
    expect(s[0].title).toBeNull();
  });

  it("확인받은 초안 문구는 통과, 무드보드·스토리라인은 장 수에 더함", () => {
    const c = concept([1], { captions: [{ sceneNo: 1, title: { origin: "draft", text: "초안 제목", confirmation: OK_CONF }, caption: { origin: "draft", text: "초안 캡션", confirmation: OK_CONF } }], hasMoodboard: true, hasStoryline: true });
    const r = validateDeckManifest({ concepts: [c] });
    expect(r.ok).toBe(true);
    expect(r.concepts[0].scenes[0].title).toBe("초안 제목");
    expect(r.slideCount).toBe(3 + 4 + 2 + 1);
  });
});

describe("씬 번호(고정·중복·누락·일치)", () => {
  it("기획서 번호 중복·잘못된 번호·빈 기획서는 오류", () => {
    expect(codes(validateDeckManifest({ concepts: [concept([1, 1])] }).errors)).toContain("PLAN_SCENE_DUPLICATE");
    // 기획서 2 + 빈 기획서 1 + 이미지 2 + 캡션 2
    expect(codes(validateDeckManifest({ concepts: [concept([0, 1.5])] }).errors)).toEqual(["SCENE_NO_INVALID", "SCENE_NO_INVALID", "PLAN_EMPTY", ...Array(4).fill("SCENE_NO_INVALID")]);
    expect(codes(validateDeckManifest({ concepts: [concept([])] }).errors)).toEqual(["PLAN_EMPTY"]);
  });

  it("이미지·캡션 중복은 오류", () => {
    const r = validateDeckManifest({ concepts: [concept([1, 2], { images: [img(1), img(1), img(2)], captions: [cap(1), cap(2), cap(2)] })] });
    expect(codes(r.errors)).toEqual(["IMAGE_SCENE_DUPLICATE", "CAPTION_SCENE_DUPLICATE"]);
    expect(r.concepts).toEqual([]);
  });

  it("기획에 있는데 이미지·캡션이 없으면 누락, 기획에 없는 번호면 오류(지어내거나 버리지 않음)", () => {
    const r = validateDeckManifest({ concepts: [concept([1, 2], { images: [img(1), img(3)], captions: [cap(2), cap(4)] })] });
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => `${e.code}@${e.where}`).sort()).toEqual(
      ["IMAGE_UNPLANNED@A.scene3.image", "CAPTION_UNPLANNED@A.scene4.caption", "CAPTION_MISSING@A.scene1.caption", "IMAGE_MISSING@A.scene2.image"].sort(),
    );
  });

  it("번호가 1부터 이어지지 않으면 경고만, 번호는 다시 매기지 않음", () => {
    const r = validateDeckManifest({ concepts: [concept([2, 5])] });
    expect(r.ok).toBe(true);
    expect(codes(r.warnings)).toEqual(["SCENE_NOT_CONTIGUOUS"]);
    expect(r.concepts[0].scenes.map((s) => s.sceneNo)).toEqual([2, 5]);
  });
});

describe("확정 판과 승인 기록", () => {
  it("자산 id·판 번호가 잘못되면 오류", () => {
    for (const bad of [{ assetId: "not-uuid" }, { versionNo: 0 }, { versionNo: 1.5 }]) {
      expect(codes(validateDeckManifest({ concepts: [concept([1], { images: [img(1, bad)] })] }).errors)).toEqual(["ASSET_INVALID"]);
    }
  });

  it("확정 기록 없음·사람 id·시각 형식 오류(시간대 없는 시각 포함)", () => {
    expect(codes(validateDeckManifest({ concepts: [concept([1], { images: [img(1, { confirmation: null })] })] }).errors)).toEqual(["CONFIRMATION_MISSING"]);
    for (const bad of [{ confirmedBy: "x" }, { confirmedAt: "2026-12-18" }, { confirmedAt: "2026-12-18T10:00:00" }, { confirmedAt: "2026-13-45T10:00:00Z" }]) {
      const r = validateDeckManifest({ concepts: [concept([1], { images: [img(1, { confirmation: { ...OK_CONF, ...bad } })] })] });
      expect(codes(r.errors), JSON.stringify(bad)).toEqual(["CONFIRMATION_INVALID"]);
    }
  });

  const confAt = (confirmedAt: string) => validateDeckManifest({ concepts: [concept([1], { images: [img(1, { confirmation: { ...OK_CONF, confirmedAt } })] })] });

  it("없는 달력 날짜는 자동 보정하지 않고 거절(평년 2/29·2/30·4/31·13월·00일·25시)", () => {
    for (const bad of [
      "2026-02-30T12:00:00Z",
      "2026-02-29T12:00:00Z",
      "2100-02-29T00:00:00Z",
      "2026-04-31T09:00:00+09:00",
      "2026-13-01T00:00:00Z",
      "2026-01-00T00:00:00Z",
      "2026-01-01T24:00:00Z",
      "2026-01-01T12:60:00Z",
      "2026-01-01T12:00:60Z",
      "2026-01-01T12:00:00+15:00",
      "2026-01-01T12:00:00+09:60",
    ]) {
      expect(codes(confAt(bad).errors), bad).toEqual(["CONFIRMATION_INVALID"]);
    }
  });

  it("윤년 2/29와 정상 시간대·초 생략·소수 초는 통과", () => {
    for (const good of [
      "2028-02-29T23:59:59Z",
      "2000-02-29T00:00:00+09:00",
      "2026-12-31T23:59:59.999-05:00",
      "2026-04-30T09:00+09:00",
      "2026-01-01T00:00:00+14:00",
      "2026-01-01T00:00:00-12:00",
    ]) {
      const r = confAt(good);
      expect(r.errors, good).toEqual([]);
      expect(r.ok, good).toBe(true);
    }
  });
});

describe("원문 보존과 문구", () => {
  it("사용자 원문과 한 글자라도(공백 포함) 다르면 오류", () => {
    const c = concept([1], { captions: [{ sceneNo: 1, caption: { origin: "user", text: "봄 신상품", original: "봄 신상품 " } }] });
    expect(codes(validateDeckManifest({ concepts: [c] }).errors)).toEqual(["TEXT_ORIGINAL_CHANGED"]);
  });

  it("확인 안 받은 초안·빈 문구·미완성 표시는 오류", () => {
    const draft = concept([1], { captions: [{ sceneNo: 1, caption: { origin: "draft", text: "초안", confirmation: null } }] });
    expect(codes(validateDeckManifest({ concepts: [draft] }).errors)).toEqual(["DRAFT_UNCONFIRMED"]);
    expect(codes(validateDeckManifest({ concepts: [concept([1], { captions: [cap(1, "   ")] })] }).errors)).toEqual(["TEXT_EMPTY"]);
    expect(codes(validateDeckManifest({ concepts: [concept([1], { captions: [cap(1, "TODO 캡션")] })] }).errors)).toEqual(["TEXT_PLACEHOLDER"]);
    expect(codes(validateDeckManifest({ concepts: [concept([1], { captions: [cap(1, "{{caption}}")] })] }).errors)).toEqual(["TEXT_PLACEHOLDER"]);
  });

  it("글자 수 초과(코드 포인트 기준)는 경고만, 문구는 줄이지 않음", () => {
    const long = "가".repeat(141);
    const title = "🎬".repeat(31);
    const c = concept([1], { captions: [{ sceneNo: 1, title: { origin: "user", text: title, original: title }, caption: { origin: "user", text: long, original: long } }] });
    const r = validateDeckManifest({ concepts: [c] });
    expect(r.ok).toBe(true);
    expect(r.warnings.map((w) => w.where)).toEqual(["A.scene1.caption", "A.scene1.title"]);
    expect(r.concepts[0].scenes[0].caption).toBe(long);
    // 경계: 140자·30자는 경고 없음
    const edge = concept([1], { captions: [{ sceneNo: 1, title: { origin: "user", text: "🎬".repeat(30), original: "🎬".repeat(30) }, caption: cap(1, "가".repeat(140)).caption }] });
    expect(validateDeckManifest({ concepts: [edge] }).warnings).toEqual([]);
  });
});

describe("컨셉과 장 수", () => {
  it("컨셉 없음·id 잘못·중복은 오류", () => {
    expect(codes(validateDeckManifest({ concepts: [] }).errors)).toEqual(["CONCEPTS_EMPTY"]);
    expect(codes(validateDeckManifest({ concepts: [concept([1], { id: "../A" })] }).errors)).toEqual(["CONCEPT_ID_INVALID"]);
    expect(codes(validateDeckManifest({ concepts: [concept([1]), concept([1])] }).errors)).toEqual(["CONCEPT_ID_DUPLICATE"]);
  });

  it("40장을 넘으면 경고만 하고 씬을 잘라 내지 않음", () => {
    const nos = Array.from({ length: 18 }, (_, i) => i + 1);
    const r = validateDeckManifest({ concepts: [concept(nos), concept(nos, { id: "B" })] });
    expect(r.ok).toBe(true);
    expect(r.slideCount).toBe(3 + 2 * (4 + 18));
    expect(codes(r.warnings)).toEqual(["SLIDE_LIMIT_EXCEEDED"]);
    expect(r.concepts.map((c) => c.scenes.length)).toEqual([18, 18]);
    // 경계: 딱 40장이면 경고 없음 (3 + 4 + 33)
    expect(validateDeckManifest({ concepts: [concept(Array.from({ length: 33 }, (_, i) => i + 1))] }).warnings).toEqual([]);
  });
});

describe("외부 입력 구조(QA D2·D3)", () => {
  const structure = (raw: unknown) => {
    let r: ReturnType<typeof validateDeckManifest> | undefined;
    expect(() => (r = validateDeckManifest(raw))).not.toThrow();
    expect(r!.ok).toBe(false);
    expect(r!.concepts).toEqual([]);
    expect(r!.slideCount).toBe(0);
    expect(r!.errors.length).toBeGreaterThan(0);
    expect(new Set(codes(r!.errors))).toEqual(new Set(["STRUCTURE_INVALID"]));
    return r!;
  };
  const base = () => concept([1]) as unknown as Record<string, unknown>;

  it("QA 5종: 예외 없이 구조 오류와 경로를 돌려줌", () => {
    expect(structure({ concepts: [null] }).errors[0].where).toBe("concepts.0");
    expect(structure({ concepts: [{ ...base(), plannedSceneNos: 3 }] }).errors[0].where).toBe("concepts.0.plannedSceneNos");
    expect(structure({ concepts: [{ ...base(), images: {} }] }).errors[0].where).toBe("concepts.0.images");
    expect(structure({ concepts: [{ ...base(), images: [null] }] }).errors[0].where).toBe("concepts.0.images.0");
    expect(structure({ concepts: [{ ...base(), captions: [{ sceneNo: 1 }] }] }).errors[0].where).toBe("concepts.0.captions.0.caption");
  });

  it("입력 자체가 이상하거나 칸 종류가 틀려도 예외 없음", () => {
    for (const raw of [null, undefined, 1, "x", [], {}, { concepts: null }, { concepts: "A" }]) structure(raw);
    expect(structure(null).errors[0].where).toBe("(입력 전체)");
    structure({ concepts: [{ ...base(), images: [img(1, { confirmation: { confirmedBy: USER } as unknown as DeckConfirmation })] }] });
    structure({ concepts: [{ ...base(), captions: [{ sceneNo: "1", caption: cap(1).caption }] }] });
    structure({ concepts: [{ ...base(), captions: [{ sceneNo: 1, caption: { origin: "user", text: 5, original: 5 } }] }] });
  });

  it("origin 은 user·draft 만(D3), 오류 문구는 한글", () => {
    const r = structure({ concepts: [{ ...base(), captions: [{ sceneNo: 1, caption: { origin: "ai", text: "글", confirmation: OK_CONF } }] }] });
    expect(r.errors[0].where).toBe("concepts.0.captions.0.caption.origin");
    expect(r.errors[0].message).toMatch(/[가-힣]/);
    structure({ concepts: [{ ...base(), captions: [{ sceneNo: 1, caption: { text: "글", original: "글" } }] }] });
  });

  it("옵션은 boolean 만(문자열 'false' 거절)", () => {
    expect(structure({ concepts: [{ ...base(), hasMoodboard: "false" }] }).errors[0].where).toBe("concepts.0.hasMoodboard");
    structure({ concepts: [{ ...base(), hasStoryline: 1 }] });
    const ok = validateDeckManifest({ concepts: [{ ...base(), hasMoodboard: false, hasStoryline: true }] });
    expect(ok.ok).toBe(true);
    expect(ok.slideCount).toBe(3 + 4 + 1 + 1);
  });
});

describe("빈 문구와 원문 무변형", () => {
  it("폭 없는 공백(U+200B 등)·공백·줄바꿈만 있는 문구는 빈 문구", () => {
    for (const blank of ["​", "​ ​", " \n\t", "⁠﻿", "　"]) {
      expect(codes(validateDeckManifest({ concepts: [concept([1], { captions: [cap(1, blank)] })] }).errors), JSON.stringify(blank)).toEqual(["TEXT_EMPTY"]);
    }
  });

  it("이모지·줄바꿈·폭 없는 문자가 섞인 유효 원문은 그대로", () => {
    const texts = ["🎬 첫 장면\r\n두 번째 줄", "가​나", "  앞뒤 공백\t", "👨‍👩‍👧 가족"];
    for (const t of texts) {
      const r = validateDeckManifest({ concepts: [concept([1], { captions: [cap(1, t)] })] });
      expect(r.ok, JSON.stringify(t)).toBe(true);
      expect(r.concepts[0].scenes[0].caption).toBe(t);
    }
  });

  it("구조 검사를 통과한 입력은 기존 오류 코드 그대로(의미 검사는 바뀌지 않음)", () => {
    expect(codes(validateDeckManifest({ concepts: [concept([1], { id: "../A" })] }).errors)).toEqual(["CONCEPT_ID_INVALID"]);
    expect(codes(validateDeckManifest({ concepts: [concept([1], { images: [img(1, { assetId: "x" })] })] }).errors)).toEqual(["ASSET_INVALID"]);
    expect(codes(validateDeckManifest({ concepts: [] }).errors)).toEqual(["CONCEPTS_EMPTY"]);
  });
});
