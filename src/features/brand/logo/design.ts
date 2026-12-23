import type { Font } from "opentype.js";
import type { Benchmark, BrandProfile } from "../types";

export type Brief = Pick<BrandProfile, "name" | "industry" | "mood" | "slogan"> & {
  color: string;
  layout: "가로" | "세로" | "심볼" | "워드마크";
};
export type Draft = Brief & {
  colors: BrandProfile["colors"];
  font: "Bold" | "Regular";
  motif: number;
  turn: number;
};
export const motifs = ["돋아나는 잎", "연결 고리", "떠오르는 해", "빛의 조각"];

export function contrast(a: string, b: string) {
  function luminance(hex: string) {
    return [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
      const n = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
      return sum + weight * (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
    }, 0);
  }
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const palettes: [RegExp, Draft["colors"]][] = [
  [/녹|초록|그린|자연|식물|친환경|green/i, ["#125948","#194134","#70B590","#EFF8EE"]],
  [/빨강|레드|붉|red/i, ["#B6273D","#52202F","#FA9767","#FFF4F2"]],
  [/분홍|핑크|장미|pink/i, ["#A13368","#612143","#EF99C1","#FFF2F6"]],
  [/주황|오렌지|친근|따뜻|orange/i, ["#B64619","#492A1A","#FFA642","#FFF6EB"]],
  [/골드|금색|노랑|옐로|고급|gold|yellow/i, ["#80561F","#37291D","#E7B45D","#FFF9EB"]],
  [/보라|퍼플|창의|purple/i, ["#613BAB","#322454","#AD87EE","#F7F3FF"]],
  [/검정|블랙|미니멀|모던|black/i, ["#20232A","#434752","#88929F","#F5F5F3"]],
  [/파랑|블루|푸른|blue/i, ["#204AC3","#163459","#38A9D3","#EFF5FF"]],
];

export function propose(input: Brief, benchmark: Benchmark): Draft[] {
  const color = input.color.trim();
  const hints = [benchmark.direction, ...benchmark.insights, benchmark.preset, input.mood, input.industry].join(" ");
  const palette = palettes.find(([rule]) => rule.test(color)) ??
    palettes.find(([rule]) => rule.test(hints)) ?? palettes[7];
  const main = /^#?[0-9a-f]{6}$/i.test(color) ? "#" + color.replace("#", "") : palette[1][0];
  const seed = Array.from(hints + input.name).reduce((n, c) => n + c.codePointAt(0)!, 0);
  const first = /자연|꽃|잎|농장/.test(hints) ? 0 : /연결|기술|테크/.test(hints) ? 1 :
    /햇|태양|아침/.test(hints) ? 2 : /빛|별|반짝/.test(hints) ? 3 : seed % 4;
  return motifs.map((_, i) => {
    const [, secondary, accent, bg] = palette[1];
    const vertical = /세로|위아래/.test(hints);
    return {
      ...input,
      layout: input.layout === "가로" && (i % 2 === 1) !== vertical ? "세로" : input.layout,
      colors: [main, secondary, accent, contrast(main, bg) < 3 ? "#111827" : bg],
      font: (i >= 2) !== /가늘|섬세|고급/.test(hints) ? "Regular" : "Bold",
      motif: (first + i) % 4, turn: 0,
    };
  });
}

export function vary(draft: Draft): Draft {
  const [main, sub, accent, bg] = draft.colors;
  return { ...draft, turn: (draft.turn + 1) % 8, colors: [main, accent, sub, bg] };
}

function outline(font: Font, text: string, width: number, height: number, x: number, y: number, color: string, tracking = 0) {
  if (!text) return "";
  const path = font.getPath(text, 0, 0, 100, { letterSpacing: tracking, kerning: false });
  const box = path.getBoundingBox();
  const scale = Math.min(width / Math.max(1, box.x2 - box.x1), height / Math.max(1, box.y2 - box.y1));
  return `<path fill="${color}" transform="translate(${x} ${y}) scale(${scale}) translate(${-(box.x2 + box.x1)/2} ${-(box.y2 + box.y1)/2})" d="${path.toPathData(2)}"/>`;
}

function svg(w: number, h: number, body: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
}

export function draw(draft: Draft, font: Font): BrandProfile {
  const { name, industry, mood, slogan, colors, layout, motif, turn } = draft;
  if (colors.some(c => !/^#[\da-f]{6}$/i.test(c))) throw Error("색상값을 확인해 주세요.");
  const [main, sub, accent] = colors;
  const shape = [
    `<path d="M48 94Q3 83 4 32Q51 35 48 94M54 74Q47 10 95 5Q99 63 54 74"/><circle cx="28" cy="16" r="11" fill="${accent}"/>`,
    `<path d="M42 18h40v40H66V34H42ZM58 82H18V42h16v24h24Z"/><path fill="${accent}" d="M0 50 50 0l10 10-50 50Zm40 40 50-50 10 10-50 50Z"/>`,
    `<circle cx="50" cy="36" r="29" fill="${accent}"/><path d="M1 53Q26 35 50 53T99 53v15Q74 86 50 68T1 68ZM15 79Q27 70 50 81T85 81Q50 108 15 79"/>`,
    `<path d="M44 4Q46 44 86 52Q46 58 44 98Q38 58 0 52Q38 44 44 4"/><path fill="${accent}" d="M81 0Q83 16 100 19Q83 22 81 38Q79 22 62 19Q79 16 81 0"/>`,
  ][motif];
  // 변형은 심볼을 기울이지 않고 가운데를 기준으로 크기만 줄인다.
  const size = 1 - turn * 0.04, offset = 50 - 50 * size;
  const mark = `<g fill="${main}" transform="translate(${offset} ${offset}) scale(${size})">${shape}</g>`;
  const word = layout === "워드마크", row = layout === "가로";
  const iconSvg = svg(128, 128, word ? outline(font, Array.from(name)[0], 98, 98, 64, 64, main) :
    `<g transform="translate(14 14)">${mark}</g>`);
  const w = row ? 480 : 360, h = row || word ? 156 : 264;
  const center = row ? 302 : 180, baseline = row || word ? 78 : 191;
  const symbol = word ? "" : `<g transform="translate(${row ? "20 28" : "130 20"})">${mark}</g>`;
  const title = outline(font, name, 314, word ? 66 - turn * 3 : 66, center, baseline - (slogan ? 16 : 0), main, word ? motif * 0.055 + turn * 0.02 : 0);
  const tagline = outline(font, slogan, 300, 21, center, baseline + 40, sub, 0.07);
  const detail = word ? [
    '<circle cx="180" cy="143" r="5"/>',
    '<path d="M140 139h80v5h-80z"/>',
    '<path d="m170 141 10-6 10 6-10 6z"/>',
    '<path d="M126 139h42v4h-42zm66 0h42v4h-42z"/>',
  ][motif] : "";
  return { name, industry, mood, slogan, colors, font: "Pretendard " + draft.font, iconSvg,
    svg: layout === "심볼" ? iconSvg : svg(w, h, symbol + title + tagline + `<g fill="${accent}">${detail}</g>`) };
}
