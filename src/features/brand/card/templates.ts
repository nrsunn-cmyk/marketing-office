import { contrast } from "../logo/design";
import type { BrandProfile } from "../types";

export const layouts = [
  "좌측 로고",
  "우측 로고",
  "중앙 정렬",
  "상단 로고",
  "하단 로고",
];
const motifs = [
  "가느다란 선",
  "이중 테두리",
  "모서리",
  "색 띠",
  "아치",
  "물결",
  "도트",
  "사선",
  "계단",
  "초승달",
];
const tones = ["화이트", "시그니처", "포인트", "파스텔", "잉크", "크림"];
export const templates = Array.from({ length: 300 }, (_, id) => {
  const layout = id % 5,
    motif = Math.floor(id / 5) % 10,
    tone = Math.floor(id / 50);
  return {
    id,
    layout,
    motif,
    tone,
    name: [layouts[layout], motifs[motif], tones[tone]].join(" · "),
  };
});
export type Template = (typeof templates)[number];
export function recommend(context: string) {
  const [layout, motif, tone, slogan] = /고급|뷰티|패션|호텔|우아|세련/.test(
    context,
  )
    ? ([2, 1, 4, "오래 기억될 나만의 품격"] as const)
    : /카페|음식|꽃|따뜻|공방|자연|식당/.test(context)
      ? ([3, 5, 5, "당신의 하루에 작은 여유를"] as const)
      : /디자|예술|창작|마케팅|강렬|대담|선명/.test(context)
        ? ([1, 2, 0, "익숙한 일상에 새로운 시선을"] as const)
        : /기술|IT|개발|혁신|미래|테크/i.test(context)
          ? ([4, 6, 1, "내일의 가능성을 오늘의 기술로"] as const)
          : /의료|병원|교육|상담|건강|부드러/.test(context)
            ? ([2, 4, 3, "당신의 속도에 맞춰 함께 걷습니다"] as const)
            : ([0, 0, 0, "약속을 지키며 신뢰를 쌓습니다"] as const);
  const score = (t: Template) =>
    4 * Number(t.layout === layout) +
    3 * Number(t.motif === motif) +
    2 * Number(t.tone === tone);
  return { slogan, ranked: [...templates].sort((a, b) => score(b) - score(a)) };
}

export const fields = {
  company: "상호명",
  name: "이름",
  role: "직함",
  phone: "전화번호",
  email: "이메일",
  web: "SNS / 웹사이트",
  address: "주소",
  slogan: "슬로건",
};
export type Info = Record<keyof typeof fields, string>;
export const backs = ["로고형", "QR코드형", "슬로건형", "약도형"] as const;
export type Back = (typeof backs)[number];
export const initial = { background: "", text: 100, logo: 100, x: 0, y: 0 };
export type Settings = typeof initial;
export const colors: BrandProfile["colors"] = [
  "#203B45",
  "#B27343",
  "#CAE5DE",
  "#18332E",
];
export function background(
  t: Template,
  p: BrandProfile["colors"],
  back: boolean,
) {
  return (
    back
      ? [p[0], "#ffffff", p[3], p[0], p[2], p[0]]
      : ["#ffffff", p[0], p[1], p[2], p[3], "#fff6e7"]
  )[t.tone];
}
// 메인 색이 배경에서 잘 안 보이거나 나머지 로고 색이 배경과 거의 같으면 한 색으로 그려야 한다.
export function logoFades(
  [main, sub, accent]: BrandProfile["colors"],
  bg: string,
) {
  return (
    contrast(main, bg) < 3 ||
    contrast(sub, bg) < 1.5 ||
    contrast(accent, bg) < 1.5
  );
}
export function safe(x: number, y: number, width: number, height: number) {
  // 사방 재단 여백 2 mm와 재단 안쪽 3 mm를 합쳐 약 59.06 px
  return x >= 60 && y >= 60 && x + width <= 1050 && y + height <= 578;
}
export function qrValue(info: Info) {
  const web = info.web.trim();
  if (web)
    return /^[\w.-]+\.[a-z]{2,}(?:[/?#]|$)/i.test(web) ? "https://" + web : web;
  return info.email
    ? "mailto:" + info.email
    : info.phone
      ? "tel:" + info.phone
      : "";
}
