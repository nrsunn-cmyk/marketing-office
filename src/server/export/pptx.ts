import { PPT_STATUS_LABELS, pptTemplateOf, type PptDeckStatus, type PptTemplate, type StoredSlide } from "@/domain/ppt-decks";
import { kstMinute, xmlText } from "./text";
import { zip, type ZipEntry } from "./zip";

/**
 * P3E-BACKEND-IMPL-01: .pptx 만들기(새 의존성 0, Master 결정 D1 A안). 최소 OOXML(PresentationML) 묶음을 직접 쓴다.
 * - 템플릿 값·좌표·글자 크기는 AGY P3E-TEMPLATES.md 그대로(PPT_TEMPLATES 상수). 템플릿은 키로 조회만 — 경로·파일 읽기 없음(ES3).
 * - 사용자 글(제목·요점·메모·자산 이름)은 xmlText 하나로만, 늘 <a:t> 요소 내용으로 넣는다(속성·CDATA 없음, ES1).
 * - 1번 슬라이드 = 표지(레이아웃 1), 나머지 = 본문(레이아웃 2). 메모가 있으면 메모 슬라이드. 끝 장을 따로 더하지 않는다(장 수 = 판의 장 수).
 * - 이미지 넣지 않음(D2): 본문 아래에 "사용 디자인 자산: 이름 (v판)" 글만.
 * - 개인정보 0: docProps 에는 구성안 제목만(만든 사람·회사 칸 없음).
 * - AGENCY-P3-PPTX-IMAGE-01: 선택 그림(images)을 본문 슬라이드 오른쪽 칸에 비율 유지로 넣는다. images 가 없거나 모두 비면 출력 바이트는 그 전과 같다.
 *   그림은 이미 정규화된 PNG·JPEG(서버 디코딩·회전 끝난 것)만 받는다. 크기 한도·축소·순차 처리는 호출하는 쪽 몫이다.
 */
export interface PptxInput {
  title: string;
  templateKey: string;
  status: PptDeckStatus;
  versionNo: number;
  slides: readonly StoredSlide[];
  /** 자산 id → 이름(같은 프로젝트 자산, 읽기 권한 안에서 찾은 것) */
  assetNames: ReadonlyMap<string, string>;
  exportedAt: Date;
  /** 슬라이드와 같은 자리의 선택 그림. 표지(0번)는 비워야 한다 */
  images?: ReadonlyArray<PptxImage | null | undefined>;
}

/** 정규화된 그림: width·height 는 EXIF 회전을 적용한 뒤 보이는 가로세로 */
export interface PptxImage {
  mime: "image/png" | "image/jpeg";
  bytes: Uint8Array;
  width: number;
  height: number;
}

const NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const NS_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const NS_REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const CT = "application/vnd.openxmlformats-officedocument";
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const PNS = `xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"`;

// 16:9, 1 in = 914400 EMU (AGY 1.3 표)
const W = 12192000;
const H = 6858000;
const FONT = '<a:latin typeface="Arial"/><a:ea typeface="맑은 고딕"/><a:cs typeface="맑은 고딕"/>';

export type Box = { x: number; y: number; w: number; h: number };
const BOX = {
  coverBar: { x: 685800, y: 1828800, w: 1097280, h: 73152 },
  coverTitle: { x: 685800, y: 2057400, w: 10820400, h: 1645920 },
  coverSub: { x: 685800, y: 3886200, w: 10820400, h: 1005840 },
  bodyBand: { x: 0, y: 0, w: W, h: 54864 },
  bodyTitle: { x: 685800, y: 457200, w: 10820400, h: 777240 },
  bodyRule: { x: 685800, y: 1298448, w: 10820400, h: 18288 },
  bodyText: { x: 685800, y: 1508760, w: 10820400, h: 4343400 },
  // 그림이 있을 때 본문을 왼쪽·오른쪽으로 나눔(사이 0.33in) — 글과 그림이 겹치지 않는다
  bodyTextHalf: { x: 685800, y: 1508760, w: 5257800, h: 4343400 },
  bodyImage: { x: 6248400, y: 1508760, w: 5257800, h: 4343400 },
  footLeft: { x: 685800, y: 6035040, w: 9326880, h: 411480 },
  footRight: { x: 10195560, y: 6035040, w: 1310640, h: 411480 },
} satisfies Record<string, Box>;

const xfrm = (b: Box) => `<a:xfrm><a:off x="${b.x}" y="${b.y}"/><a:ext cx="${b.w}" cy="${b.h}"/></a:xfrm>`;
const fill = (hex: string) => `<a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>`;
const grpHead = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const bg = (hex: string) => `<p:bg><p:bgPr>${fill(hex)}<a:effectLst/></p:bgPr></p:bg>`;

/** 색 막대(글 없음) */
export const rect = (id: number, name: string, b: Box, hex: string) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(b)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill(hex)}<a:ln><a:noFill/></a:ln></p:spPr></p:sp>`;

/** font·spc 는 선택(AGENCY-P3-STORYBOARD-LAYOUT-01 원본 서식). 없으면 예전과 같은 바이트 */
export type Para = { text: string; sz: number; color: string; bold?: boolean; bullet?: boolean; spacing?: number; align?: "l" | "r"; font?: { latin: string; ea: string }; spc?: number };
/** 글꼴 이름은 속성값이라 xmlText(따옴표까지 엔티티)로만 넣는다. 이름 검사는 부르는 쪽 몫 */
const fontXml = (f: { latin: string; ea: string }) => `<a:latin typeface="${xmlText(f.latin)}"/><a:ea typeface="${xmlText(f.ea)}"/><a:cs typeface="${xmlText(f.ea)}"/>`;
const run = (p: Para) =>
  `<a:r><a:rPr lang="ko-KR" altLang="en-US" sz="${p.sz}"${p.bold ? ' b="1"' : ""}${p.spc !== undefined ? ` spc="${p.spc}"` : ""} dirty="0">${fill(p.color)}${p.font ? fontXml(p.font) : FONT}</a:rPr><a:t>${xmlText(p.text)}</a:t></a:r>`;
const para = (p: Para) => {
  const attrs = `${p.align === "r" ? ' algn="r"' : ""}${p.bullet ? ' marL="285750" indent="-285750"' : ""}`;
  const inner = `${p.spacing ? `<a:lnSpc><a:spcPct val="${p.spacing}"/></a:lnSpc>` : ""}${p.bullet ? '<a:buFont typeface="Arial"/><a:buChar char="•"/>' : "<a:buNone/>"}`;
  return `<a:p><a:pPr${attrs}>${inner}</a:pPr>${p.text ? run(p) : ""}<a:endParaRPr lang="ko-KR" altLang="en-US" sz="${p.sz}" dirty="0"/></a:p>`;
};
/** 글 상자. 사용자 글은 para → run → xmlText 로만 들어간다 */
/** autofit=false 면 글 상자 자동 크기 끔(noAutofit, 원본 MSO_AUTO_SIZE.NONE). 기본은 예전 그대로 normAutofit */
export const textBox = (id: number, name: string, b: Box, paras: readonly Para[], anchor: "t" | "ctr" | "b" = "t", autofit = true) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(b)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
  `<p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="${anchor}">${autofit ? "<a:normAutofit/>" : "<a:noAutofit/>"}</a:bodyPr><a:lstStyle/>${(paras.length ? paras : [{ text: "", sz: 1600, color: "000000" }]).map(para).join("")}</p:txBody></p:sp>`;

const lines = (s: string | null) => (s ?? "").split("\n").map((x) => x.trimEnd()).filter((x) => x.trim() !== "");

function assetLine(s: StoredSlide, names: ReadonlyMap<string, string>): string | null {
  if (!s.assets.length) return null;
  return `사용 디자인 자산: ${s.assets.map((a) => `${names.get(a.asset_id) ?? "알 수 없는 자산"} (v${a.version_no})`).join(", ")}`;
}

const MEDIA_EXT = { "image/png": "png", "image/jpeg": "jpeg" } as const;
const MAGIC = { "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "image/jpeg": [0xff, 0xd8, 0xff] } as const;
const MAX_SIDE = 2 ** 31 - 1;

/** 그림 입력 검사(형식·서명·가로세로). 사용자 글은 경로에 들어가지 않는다 */
function checkImages(images: PptxInput["images"], n: number): void {
  if (!images) return;
  if (images.length > n) throw new Error("그림 수가 슬라이드 수보다 많습니다");
  if (images[0]) throw new Error("표지에는 그림을 넣을 수 없습니다");
  for (const img of images) {
    if (!img) continue;
    const magic = MAGIC[img.mime];
    if (!magic || !(img.bytes instanceof Uint8Array) || img.bytes.length < magic.length || magic.some((b, k) => img.bytes[k] !== b)) throw new Error("그림 형식이 올바르지 않습니다");
    for (const v of [img.width, img.height]) if (!Number.isInteger(v) || v < 1 || v > MAX_SIDE) throw new Error("그림 크기가 올바르지 않습니다");
  }
}

/** 칸 안에 비율을 지켜 가운데 맞춤(EMU 정수) */
function fitBox(b: Box, w: number, h: number): Box {
  const wide = w / h >= b.w / b.h;
  const cx = wide ? b.w : Math.max(1, Math.round((b.h * w) / h));
  const cy = wide ? Math.max(1, Math.round((b.w * h) / w)) : b.h;
  return { x: b.x + Math.floor((b.w - cx) / 2), y: b.y + Math.floor((b.h - cy) / 2), w: cx, h: cy };
}

const picture = (id: number, rId: string, b: Box) =>
  `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Picture"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(b)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;

function slideXml(i: number, input: PptxInput, t: PptTemplate): string {
  const s = input.slides[i];
  const n = input.slides.length;
  const isCover = i === 0;
  const isLast = i === n - 1;
  const when = kstMinute(input.exportedAt);
  const shapes: string[] = [];
  const asset = assetLine(s, input.assetNames);
  if (isCover) {
    shapes.push(rect(2, "Accent", BOX.coverBar, t.coverAccent));
    shapes.push(textBox(3, "Title", BOX.coverTitle, [{ text: s.title, sz: 3600, color: t.coverTitle, bold: true }]));
    const sub: Para[] = lines(s.bullets).map((x) => ({ text: x, sz: 1400, color: t.coverSub }));
    sub.push({ text: `템플릿: ${t.label} · 판: v${input.versionNo} · 상태: ${PPT_STATUS_LABELS[input.status]}`, sz: 1400, color: t.coverSub });
    sub.push({ text: `내보낸 시각: ${when} (KST)`, sz: 1400, color: t.coverSub });
    shapes.push(textBox(4, "Subtitle", BOX.coverSub, sub));
    if (asset) shapes.push(textBox(5, "Assets", BOX.footLeft, [{ text: asset, sz: 1050, color: t.coverSub }], "b"));
  } else {
    shapes.push(rect(2, "Band", BOX.bodyBand, t.accent));
    shapes.push(textBox(3, "Title", BOX.bodyTitle, [{ text: s.title, sz: 2400, color: t.bodyTitle, bold: true }], "ctr"));
    shapes.push(rect(4, "Rule", BOX.bodyRule, t.border));
    const img = input.images?.[i];
    const body = lines(s.bullets);
    // 그림이 있고 요점이 없으면 빈 글 상자를 두지 않고 그림이 본문 칸 전체를 쓴다(겹침 없음)
    if (!img || body.length) shapes.push(textBox(5, "Body", img ? BOX.bodyTextHalf : BOX.bodyText, body.map((x) => ({ text: x, sz: 1600, color: t.bodyText, bullet: true, spacing: 135000 }))));
    if (img) shapes.push(picture(8, "rId3", fitBox(body.length ? BOX.bodyImage : BOX.bodyText, img.width, img.height)));
    const foot: Para[] = [];
    if (asset) foot.push({ text: asset, sz: 1050, color: t.mutedText });
    // 끝 장은 따로 만들지 않고 마지막 슬라이드 아래에 기준 판 1줄(AGY 3.2)
    if (isLast) foot.push({ text: `기준 판: v${input.versionNo} · 총 ${n}장 · ${when} (KST)`, sz: 1050, color: t.mutedText });
    if (foot.length) shapes.push(textBox(6, "Footer", BOX.footLeft, foot, "b"));
    shapes.push(textBox(7, "Page", BOX.footRight, [{ text: `${i + 1} / ${n}`, sz: 1050, color: t.mutedText, align: "r" }], "b"));
  }
  return slideDoc(isCover ? t.coverBg : t.bodyBg, shapes.join(""));
}

/** 슬라이드 문서 한 장: 단색 배경 + 도형들 */
export const slideDoc = (bgHex: string, shapes: string) =>
  `${HEAD}<p:sld ${PNS}><p:cSld>${bg(bgHex)}<p:spTree>${grpHead}${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;

function notesXml(text: string): string {
  const paras = text
    .split("\n")
    .map((x) => `<a:p><a:r><a:rPr lang="ko-KR" altLang="en-US" dirty="0"/><a:t>${xmlText(x)}</a:t></a:r></a:p>`)
    .join("");
  return `${HEAD}<p:notes ${PNS}><p:cSld><p:spTree>${grpHead}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${paras}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;
}

function themeXml(name: string, scheme: readonly string[]): string {
  const slots = ["dk1", "lt1", "dk2", "lt2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"];
  const clr = slots.map((s, i) => `<a:${s}><a:srgbClr val="${scheme[i]}"/></a:${s}>`).join("");
  const font = (k: string) => `<a:${k}><a:latin typeface="Arial"/><a:ea typeface="맑은 고딕"/><a:cs typeface="맑은 고딕"/></a:${k}>`;
  const solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const ln = (w: number) => `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr">${solid}<a:prstDash val="solid"/><a:miter lim="800000"/></a:ln>`;
  return (
    `${HEAD}<a:theme xmlns:a="${NS_A}" name="${name}"><a:themeElements><a:clrScheme name="${name}">${clr}</a:clrScheme>` +
    `<a:fontScheme name="${name}">${font("majorFont")}${font("minorFont")}</a:fontScheme>` +
    `<a:fmtScheme name="${name}"><a:fillStyleLst>${solid}${solid}${solid}</a:fillStyleLst><a:lnStyleLst>${ln(6350)}${ln(12700)}${ln(19050)}</a:lnStyleLst>` +
    `<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>` +
    `<a:bgFillStyleLst>${solid}${solid}${solid}</a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`
  );
}

const CLR_MAP = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
const lvl1 = (sz: number) => `<a:lvl1pPr><a:defRPr sz="${sz}">${FONT}</a:defRPr></a:lvl1pPr>`;
const rels = (items: ReadonlyArray<[string, string, string]>) =>
  `${HEAD}<Relationships xmlns="${NS_REL}">${items.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join("")}</Relationships>`;

/** 문서 뼈대에 넣을 슬라이드 한 장. xml 은 이 모듈·전용 생성기의 도형 함수로만 만든다(사용자 XML 경로 없음) */
export interface PackageSlide {
  xml: string;
  layout: 1 | 2;
  /** 비어 있지 않은 메모만(없으면 null) */
  notes: string | null;
  /** rId1(레이아웃)·rId2(메모) 다음에 붙는 관계 */
  rels: ReadonlyArray<[string, string, string]>;
  /** 이 장 바로 뒤에 넣는 그림 파일 */
  media: readonly ZipEntry[];
}

/**
 * 공통 문서 뼈대(Content_Types·docProps·발표 본체·테마·마스터·레이아웃·메모 마스터) + 슬라이드.
 * buildPptx 에서 그대로 떼어 낸 것이라 일반 덱 출력 바이트는 같다. AGENCY-P3-STORYBOARD-PPTX-01 이 함께 쓴다.
 */
export function pptxPackage(p: {
  title: string;
  exportedAt: Date;
  themeName: string;
  scheme: readonly string[];
  masterBg: string;
  mediaTypes: ReadonlyArray<PptxImage["mime"]>;
  slides: readonly PackageSlide[];
  compressMedia?: boolean;
}): Uint8Array {
  const n = p.slides.length;
  const withNotes = p.slides.map((s, i) => (s.notes !== null ? i : -1)).filter((i) => i >= 0);
  const files: ZipEntry[] = [];

  const overrides = [
    ["/ppt/presentation.xml", `${CT}.presentationml.presentation.main+xml`],
    ["/ppt/slideMasters/slideMaster1.xml", `${CT}.presentationml.slideMaster+xml`],
    ["/ppt/slideLayouts/slideLayout1.xml", `${CT}.presentationml.slideLayout+xml`],
    ["/ppt/slideLayouts/slideLayout2.xml", `${CT}.presentationml.slideLayout+xml`],
    ["/ppt/notesMasters/notesMaster1.xml", `${CT}.presentationml.notesMaster+xml`],
    ["/ppt/theme/theme1.xml", `${CT}.theme+xml`],
    ["/ppt/theme/theme2.xml", `${CT}.theme+xml`],
    ["/ppt/presProps.xml", `${CT}.presentationml.presProps+xml`],
    ["/ppt/viewProps.xml", `${CT}.presentationml.viewProps+xml`],
    ["/ppt/tableStyles.xml", `${CT}.presentationml.tableStyles+xml`],
    ["/docProps/core.xml", "application/vnd.openxmlformats-package.core-properties+xml"],
    ["/docProps/app.xml", `${CT}.extended-properties+xml`],
    ...p.slides.map((_, i) => [`/ppt/slides/slide${i + 1}.xml`, `${CT}.presentationml.slide+xml`]),
    ...withNotes.map((i) => [`/ppt/notesSlides/notesSlide${i + 1}.xml`, `${CT}.presentationml.notesSlide+xml`]),
  ];
  // [Content_Types].xml 을 첫 항목으로(일부 프로그램이 순서를 본다)
  files.push({
    name: "[Content_Types].xml",
    data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[...new Set(p.mediaTypes)].sort().map((m) => `<Default Extension="${MEDIA_EXT[m]}" ContentType="${m}"/>`).join("")}${overrides.map(([p, c]) => `<Override PartName="${p}" ContentType="${c}"/>`).join("")}</Types>`,
  });
  files.push({
    name: "_rels/.rels",
    data: `${HEAD}<Relationships xmlns="${NS_REL}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="${REL}/extended-properties" Target="docProps/app.xml"/></Relationships>`,
  });
  const iso = p.exportedAt.toISOString().replace(/\.\d{3}Z$/, "Z");
  files.push({
    name: "docProps/core.xml",
    data: `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlText(p.title)}</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified></cp:coreProperties>`,
  });
  files.push({
    name: "docProps/app.xml",
    data: `${HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Office PowerPoint</Application><PresentationFormat>와이드스크린</PresentationFormat><Slides>${n}</Slides><Notes>${withNotes.length}</Notes></Properties>`,
  });

  // 발표 자료 본체: 마스터 → 메모 마스터 → 슬라이드 목록 → 크기(스키마 순서)
  const presRels: Array<[string, string, string]> = [
    ["rId1", "slideMaster", "slideMasters/slideMaster1.xml"],
    ["rId2", "theme", "theme/theme1.xml"],
    ["rId3", "presProps", "presProps.xml"],
    ["rId4", "viewProps", "viewProps.xml"],
    ["rId5", "tableStyles", "tableStyles.xml"],
    ["rId6", "notesMaster", "notesMasters/notesMaster1.xml"],
    ...p.slides.map((_, i): [string, string, string] => [`rId${100 + i}`, "slide", `slides/slide${i + 1}.xml`]),
  ];
  files.push({
    name: "ppt/presentation.xml",
    data: `${HEAD}<p:presentation ${PNS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId r:id="rId6"/></p:notesMasterIdLst><p:sldIdLst>${p.slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${100 + i}"/>`).join("")}</p:sldIdLst><p:sldSz cx="${W}" cy="${H}"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle>${lvl1(1800)}</p:defaultTextStyle></p:presentation>`,
  });
  files.push({ name: "ppt/_rels/presentation.xml.rels", data: rels(presRels) });
  files.push({ name: "ppt/presProps.xml", data: `${HEAD}<p:presentationPr ${PNS}/>` });
  files.push({ name: "ppt/viewProps.xml", data: `${HEAD}<p:viewPr ${PNS}><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>` });
  files.push({ name: "ppt/tableStyles.xml", data: `${HEAD}<a:tblStyleLst xmlns:a="${NS_A}" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>` });
  files.push({ name: "ppt/theme/theme1.xml", data: themeXml(p.themeName, p.scheme) });
  files.push({ name: "ppt/theme/theme2.xml", data: themeXml("메모", p.scheme) });

  // 마스터·레이아웃(그림 없이 배경만, 실제 모양은 슬라이드가 그린다)
  files.push({
    name: "ppt/slideMasters/slideMaster1.xml",
    data: `${HEAD}<p:sldMaster ${PNS}><p:cSld>${bg(p.masterBg)}<p:spTree>${grpHead}</p:spTree></p:cSld>${CLR_MAP}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/><p:sldLayoutId id="2147483650" r:id="rId2"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle>${lvl1(2400)}</p:titleStyle><p:bodyStyle>${lvl1(1600)}</p:bodyStyle><p:otherStyle>${lvl1(1050)}</p:otherStyle></p:txStyles></p:sldMaster>`,
  });
  files.push({ name: "ppt/slideMasters/_rels/slideMaster1.xml.rels", data: rels([["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"], ["rId2", "slideLayout", "../slideLayouts/slideLayout2.xml"], ["rId3", "theme", "../theme/theme1.xml"]]) });
  for (const [k, type, name] of [[1, "title", "표지"], [2, "obj", "제목 및 내용"]] as const) {
    files.push({
      name: `ppt/slideLayouts/slideLayout${k}.xml`,
      data: `${HEAD}<p:sldLayout ${PNS} type="${type}" preserve="1"><p:cSld name="${name}"><p:spTree>${grpHead}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
    });
    files.push({ name: `ppt/slideLayouts/_rels/slideLayout${k}.xml.rels`, data: rels([["rId1", "slideMaster", "../slideMasters/slideMaster1.xml"]]) });
  }
  files.push({
    name: "ppt/notesMasters/notesMaster1.xml",
    data: `${HEAD}<p:notesMaster ${PNS}><p:cSld><p:spTree>${grpHead}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="685800" y="4400550"/><a:ext cx="5486400" cy="3600450"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="ko-KR"/></a:p></p:txBody></p:sp></p:spTree></p:cSld>${CLR_MAP}<p:notesStyle>${lvl1(1200)}</p:notesStyle></p:notesMaster>`,
  });
  files.push({ name: "ppt/notesMasters/_rels/notesMaster1.xml.rels", data: rels([["rId1", "theme", "../theme/theme2.xml"]]) });

  p.slides.forEach((s, i) => {
    files.push({ name: `ppt/slides/slide${i + 1}.xml`, data: s.xml });
    const r: Array<[string, string, string]> = [["rId1", "slideLayout", `../slideLayouts/slideLayout${s.layout}.xml`]];
    if (s.notes !== null) {
      r.push(["rId2", "notesSlide", `../notesSlides/notesSlide${i + 1}.xml`]);
      files.push({ name: `ppt/notesSlides/notesSlide${i + 1}.xml`, data: notesXml(s.notes) });
      files.push({ name: `ppt/notesSlides/_rels/notesSlide${i + 1}.xml.rels`, data: rels([["rId1", "notesMaster", "../notesMasters/notesMaster1.xml"], ["rId2", "slide", `../slides/slide${i + 1}.xml`]]) });
    }
    files.push(...s.media);
    r.push(...s.rels);
    files.push({ name: `ppt/slides/_rels/slide${i + 1}.xml.rels`, data: rels(r) });
  });
  return zip(files, p.compressMedia);
}

/** .pptx 바이트. 템플릿 키가 3종이 아니면 오류(경로로 쓰지 않는다) */
export function buildPptx(input: PptxInput): Uint8Array {
  const t = pptTemplateOf(input.templateKey);
  if (!t) throw new Error("알 수 없는 템플릿입니다");
  const n = input.slides.length;
  if (n < 1 || n > 40) throw new Error("슬라이드 수가 범위를 벗어났습니다");
  checkImages(input.images, n);
  let mediaNo = 0;
  const slides = input.slides.map((s, i): PackageSlide => {
    const img = input.images?.[i];
    // 관계 번호는 메모 유무와 상관없이 rId3 고정, 파일 이름은 덱 전체 순번(사용자 글 없음)
    const media = img ? `media/image${++mediaNo}.${MEDIA_EXT[img.mime]}` : null;
    return {
      xml: slideXml(i, input, t),
      layout: i === 0 ? 1 : 2,
      notes: s.notes && s.notes.trim() ? s.notes : null,
      rels: media ? [["rId3", "image", `../${media}`]] : [],
      media: img && media ? [{ name: `ppt/${media}`, data: img.bytes }] : [],
    };
  });
  return pptxPackage({
    title: input.title,
    exportedAt: input.exportedAt,
    themeName: t.label,
    scheme: t.scheme,
    masterBg: t.bodyBg,
    mediaTypes: (input.images ?? []).flatMap((img) => (img ? [img.mime] : [])),
    slides,
  });
}

export const PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
