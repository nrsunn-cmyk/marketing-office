import type { StoryboardImageRef } from "@/features/agency-video/storyboard-manifest";
import type { StoryboardSlide, StoryboardSlides } from "@/features/agency-video/storyboard-slides";
import type { PptxImage } from "./pptx";
import type { ZipEntry } from "./zip";

/**
 * AGENCY-P3-STORYBOARD-MEDIA-01: 제안서 전용 생성기용 순수 함수. 슬라이드 목록과 성공한 그림 수집 결과를 받아
 * 실제로 쓴 그림만 ppt/media/imageN.(png|jpeg) 로 한 번씩 등록하고, 슬라이드마다 rId3 부터 관계를 붙인다.
 * - 같은 PptxImage 객체(수집기가 같은 자산 판에 같은 객체를 준다)는 파일 하나, 한 장 안에서는 관계 하나. 다른 판은 다른 객체라 따로.
 * - 그림 자리 순서·빈 자리(null)를 그대로 둔다. 빈 자리에는 관계를 만들지 않는다.
 * - 로고: 씬 장에는 넣지 않는다. 나머지 장은 호출하는 쪽이 정한 배경(밝음/어두움)의 로고를 쓰고, 없으면 생략.
 * - 장 수·자리 수·빈 자리 위치가 슬라이드 목록과 다르면 거절(그림이 엉뚱한 장에 붙지 않게).
 * - rId1·rId2 는 레이아웃·메모 자리로 비워 둔다(기존 pptx.ts 와 같은 규칙).
 */

export type SlideBackground = "light" | "dark";

export interface StoryboardMediaInput {
  deck: StoryboardSlides;
  /** collectStoryboardImages 성공 결과의 slideImages·logo */
  images: { slideImages: ReadonlyArray<ReadonlyArray<PptxImage | null>>; logo: { light: PptxImage | null; dark: PptxImage | null } };
  /** 장마다 배경 밝기(로고 판 고르기용). 씬 장 값은 쓰지 않는다 */
  backgrounds: readonly SlideBackground[];
}

export interface PlacedImage {
  rId: string;
  /** 슬라이드 rels 의 Target (../media/imageN.ext) */
  target: string;
  image: PptxImage;
}

export interface StoryboardMedia {
  /** zip 에 그대로 넣을 그림 항목(처음 쓴 순서) */
  media: ZipEntry[];
  /** [Content_Types].xml Default 로 넣을 확장자(쓰인 것만, 이름순) */
  contentTypes: Array<{ extension: "png" | "jpeg"; contentType: PptxImage["mime"] }>;
  slides: Array<{
    /** 그림 자리 순서 그대로, 빈 자리는 null */
    images: Array<PlacedImage | null>;
    logo: PlacedImage | null;
    /** 슬라이드 rels 에 더할 그림 관계(rId3 부터, 중복 없음) */
    rels: Array<[rId: string, type: "image", target: string]>;
  }>;
}

const EXT = { "image/png": "png", "image/jpeg": "jpeg" } as const;

/** 슬라이드 안 그림 자리(storyboard-images 와 같은 규칙) */
function refsOf(s: StoryboardSlide): Array<StoryboardImageRef | null> {
  switch (s.kind) {
    case "scene":
      return [s.image];
    case "moodboard":
    case "summary":
      return s.images;
    case "storyline":
      return s.steps.map((x) => x.image);
    default:
      return [];
  }
}

export function buildStoryboardMedia(input: StoryboardMediaInput): StoryboardMedia {
  const { slides } = input.deck;
  const { slideImages, logo } = input.images;
  if (slideImages.length !== slides.length) throw new Error("그림 목록의 장 수가 슬라이드 수와 다릅니다");
  if (input.backgrounds.length !== slides.length) throw new Error("배경 목록의 장 수가 슬라이드 수와 다릅니다");

  const names = new Map<PptxImage, string>();
  const media: ZipEntry[] = [];
  const used = new Set<PptxImage["mime"]>();
  const register = (img: PptxImage): string => {
    if (!(img.mime in EXT)) throw new Error("그림 형식이 올바르지 않습니다");
    let name = names.get(img);
    if (!name) {
      name = `media/image${names.size + 1}.${EXT[img.mime]}`;
      names.set(img, name);
      media.push({ name: `ppt/${name}`, data: img.bytes });
      used.add(img.mime);
    }
    return `../${name}`;
  };

  const out = slides.map((s, i) => {
    const refs = refsOf(s);
    const imgs = slideImages[i];
    if (imgs.length !== refs.length) throw new Error(`${i + 1}번째 장의 그림 수가 맞지 않습니다`);
    const bg = input.backgrounds[i];
    if (bg !== "light" && bg !== "dark") throw new Error(`${i + 1}번째 장의 배경 값이 올바르지 않습니다`);

    const rels: StoryboardMedia["slides"][number]["rels"] = [];
    const rIdOf = new Map<PptxImage, string>();
    const place = (img: PptxImage): PlacedImage => {
      const target = register(img);
      let rId = rIdOf.get(img);
      if (!rId) {
        rId = `rId${3 + rels.length}`;
        rIdOf.set(img, rId);
        rels.push([rId, "image", target]);
      }
      return { rId, target, image: img };
    };
    const images = refs.map((r, k) => {
      const img = imgs[k];
      if ((r === null) !== (img === null || img === undefined)) throw new Error(`${i + 1}번째 장 ${k + 1}번째 그림 자리가 비어 있음 여부가 맞지 않습니다`);
      return img ? place(img) : null;
    });
    const logoImg = s.kind === "scene" ? null : logo[bg];
    return { images, logo: logoImg ? place(logoImg) : null, rels };
  });

  const contentTypes = [...used].sort().map((m) => ({ extension: EXT[m], contentType: m }));
  return { media, contentTypes, slides: out };
}
