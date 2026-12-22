import type { PlacedImage } from "./storyboard-media";

/**
 * AGENCY-P3-STORYBOARD-PICTURE-01: 제안서 전용 생성기용 그림 도형(p:pic) 한 개. 순수 함수.
 * 로사장 v4.1 put_image/prep_image 규칙을 그림 파일을 고치지 않고 OOXML 로 옮긴다.
 * - contain: 비율을 지켜 상자 안에 가장 크게, 가운데 정렬(남는 곳은 비움 — 배경 상자는 호출하는 쪽 몫).
 * - cover: 상자를 꽉 채우고 넘치는 쪽을 가운데 기준으로 자른다(a:srcRect, 1/1000 % 단위).
 * - 그림 비율은 PlacedImage.image 의 width·height(EXIF 회전 뒤 보이는 크기)를 쓴다.
 * - 관계는 PlacedImage.rId 를 그대로 쓴다(새 관계를 만들지 않음). 이름은 고정 글자뿐이라 사용자 글이 들어가지 않는다.
 */

export type PictureFit = "contain" | "cover";

export interface EmuBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

// OOXML 좌표 상한(ST_Coordinate/ST_PositiveCoordinate)과 도형 id 범위(ST_DrawingElementId, 1은 그룹 자리라 2부터)
const MAX_COORD = 27273042316900;
const MAX_ID = 2 ** 32 - 1;
const RID_RE = /^rId[1-9][0-9]*$/;
const TARGET_RE = /^\.\.\/media\/image[1-9][0-9]*\.(?:png|jpeg)$/;

export function storyboardPicture(input: { placed: PlacedImage; id: number; box: EmuBox; fit: PictureFit }): { xml: string; box: EmuBox } {
  const { placed, id, box, fit } = input;
  if (!Number.isInteger(id) || id < 2 || id > MAX_ID) throw new Error("도형 id 가 올바르지 않습니다");
  for (const k of ["x", "y", "w", "h"] as const) {
    const v = box?.[k];
    const min = k === "w" || k === "h" ? 1 : 0;
    if (!Number.isSafeInteger(v) || v < min || v > MAX_COORD) throw new Error(`상자 ${k} 값이 올바르지 않습니다`);
  }
  if (!RID_RE.test(placed.rId) || !TARGET_RE.test(placed.target)) throw new Error("그림 관계가 올바르지 않습니다");
  const { width: iw, height: ih } = placed.image;
  if (!Number.isInteger(iw) || !Number.isInteger(ih) || iw < 1 || ih < 1) throw new Error("그림 크기가 올바르지 않습니다");
  if (fit !== "contain" && fit !== "cover") throw new Error("배치 방식이 올바르지 않습니다");

  const imgAspect = iw / ih;
  const boxAspect = box.w / box.h;
  let out = box;
  let srcRect = "";
  if (fit === "contain") {
    const wide = imgAspect >= boxAspect;
    const w = wide ? box.w : Math.max(1, Math.round(box.h * imgAspect));
    const h = wide ? Math.max(1, Math.round(box.w / imgAspect)) : box.h;
    out = { x: box.x + Math.floor((box.w - w) / 2), y: box.y + Math.floor((box.h - h) / 2), w, h };
  } else {
    // 남기는 비율(0~1]. 양쪽을 같은 양만큼 자른다. 합이 100% 를 넘지 않도록 49999 로 막는다
    const cut = (keep: number) => Math.min(49999, Math.round((1 - keep) * 50000));
    if (imgAspect > boxAspect) {
      const c = cut(boxAspect / imgAspect);
      if (c > 0) srcRect = `<a:srcRect l="${c}" r="${c}"/>`;
    } else if (imgAspect < boxAspect) {
      const c = cut(imgAspect / boxAspect);
      if (c > 0) srcRect = `<a:srcRect t="${c}" b="${c}"/>`;
    }
  }
  const xml =
    `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Picture ${id}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
    `<p:blipFill><a:blip r:embed="${placed.rId}"/>${srcRect}<a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr><a:xfrm><a:off x="${out.x}" y="${out.y}"/><a:ext cx="${out.w}" cy="${out.h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
  return { xml, box: out };
}
