import { z } from "zod";
const color=z.string().regex(/^#[0-9a-f]{6}$/i);
// 이 작업실에서 만든 자체 포함 벡터만 프로필로 읽는다. 화면에서는 img로만 표시한다.
const svg=z.string().max(950000).refine(v=>/^<svg\s[^>]*>[\s\S]*<\/svg>\s*$/i.test(v)
  && !/<(?!\/?(?:svg|g|path|circle|ellipse|rect|polygon|polyline|line|title|desc|defs|linearGradient|stop|clipPath)\b)|\son\w+\s*=|href\s*=|url\(\s*[^#]|javascript:|@import/i.test(v));
export const profileSchema=z.object({
  name:z.string().trim().min(1).max(150),industry:z.string().max(250),mood:z.string().max(500),
  font:z.string().max(200),slogan:z.string().max(500),colors:z.tuple([color,color,color,color]),svg,iconSvg:svg.optional()
});
export const profileTitle="브랜드 프로필 · BrandProfile v1";
