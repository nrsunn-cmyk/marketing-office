import type { BitMatrix } from "qrcode";
import type { BrandProfile } from "../types";
import {
  background,
  logoFades,
  safe,
  type Back,
  type Info,
  type Settings,
  type Template,
} from "./templates";

export type Content = {
  info: Info;
  palette: BrandProfile["colors"];
  font: string;
  logo?: HTMLImageElement;
  /** 배경이 투명한 브랜드 프로필 로고일 때만 참. 직접 올린 사진은 색을 바꾸지 않는다. */
  brandLogo: boolean;
  map?: HTMLImageElement;
  qr?: BitMatrix;
  back: Back;
};

function decorate(c: CanvasRenderingContext2D, motif: number, color: string) {
  c.fillStyle = c.strokeStyle = color;
  c.lineWidth = 5;
  c.beginPath();
  switch (motif) {
    case 0:
      c.fillRect(73, 40, 964, 6);
      c.fillRect(73, 592, 964, 6);
      break;
    case 1:
      for (const d of [38, 49]) c.strokeRect(d, d, 1110 - 2 * d, 638 - 2 * d);
      break;
    case 2:
      c.lineWidth = 16;
      c.moveTo(46, 165);
      c.lineTo(46, 46);
      c.lineTo(180, 46);
      c.moveTo(930, 592);
      c.lineTo(1064, 592);
      c.lineTo(1064, 473);
      c.stroke();
      break;
    case 3:
      c.fillRect(0, 0, 53, 638);
      c.fillRect(1057, 0, 53, 638);
      break;
    case 4:
      c.arc(555, 320, 531, Math.PI, Math.PI * 2);
      c.lineTo(1086, 638);
      c.moveTo(24, 320);
      c.lineTo(24, 638);
      c.stroke();
      break;
    case 5:
      c.moveTo(0, 582);
      c.bezierCurveTo(320, 480, 680, 700, 1110, 554);
      c.lineTo(1110, 638);
      c.lineTo(0, 638);
      c.fill();
      break;
    case 6:
      for (let i = 0; i < 20; i++)
        for (const y of [39, 599]) {
          c.beginPath();
          c.arc(80 + i * 50, y, 8, 0, 2 * Math.PI);
          c.fill();
        }
      break;
    case 7:
      c.moveTo(850, 0);
      c.lineTo(1110, 0);
      c.lineTo(1110, 155);
      c.fill();
      c.moveTo(0, 483);
      c.lineTo(260, 638);
      c.lineTo(0, 638);
      c.fill();
      break;
    case 8:
      for (let i = 0; i < 4; i++) {
        c.fillRect(i * 48, 638 - (4 - i) * 33, 48, 140);
        c.fillRect(1062 - i * 48, 0, 48, (4 - i) * 33);
      }
      break;
    case 9:
      c.lineWidth = 52;
      c.arc(0, 0, 146, 0, Math.PI / 2);
      c.stroke();
      c.beginPath();
      c.arc(1110, 638, 146, Math.PI, Math.PI * 1.5);
      c.stroke();
  }
}

export function draw(
  canvas: HTMLCanvasElement,
  t: Template,
  data: Content,
  settings: Settings,
  reverse: boolean,
) {
  const c = canvas.getContext("2d")!;
  const { info, palette, logo, map, qr, back } = data;
  const bg = settings.background || background(t, palette, reverse);
  const [r, g, b] = [1, 3, 5].map(
    (i) => parseInt(bg.slice(i, i + 2), 16) / 255,
  );
  const ink =
    0.2126 * r ** 2.2 + 0.7152 * g ** 2.2 + 0.0722 * b ** 2.2 > 0.2
      ? "#101820"
      : "#ffffff";
  c.setTransform(canvas.width / 1110, 0, 0, canvas.height / 638, 0, 0);
  c.fillStyle = bg;
  c.fillRect(0, 0, 1110, 638);
  const accent = palette[(t.tone + 1) % 4];
  decorate(
    c,
    t.motif,
    accent.toLowerCase() === bg.toLowerCase() ? ink : accent,
  );
  c.save();
  c.translate(settings.x, settings.y);
  let unsafe = false;
  function label(
    value: string,
    x: number,
    y: number,
    size: number,
    width: number,
    weight = 500,
    center = false,
  ) {
    if (!value) return;
    c.font =
      weight +
      " " +
      (size * settings.text) / 100 +
      "px " +
      (data.font || "Pretendard") +
      ", sans-serif";
    c.fillStyle = ink;
    c.textAlign = center ? "center" : "left";
    c.textBaseline = "middle";
    const m = c.measureText(value);
    const w = Math.min(width, m.width);
    const left = x + settings.x - (center ? w / 2 : 0);
    if (
      !safe(
        left,
        y + settings.y - m.actualBoundingBoxAscent,
        w,
        m.actualBoundingBoxAscent + m.actualBoundingBoxDescent,
      )
    )
      unsafe = true;
    c.fillText(value, x, y, width);
  }
  function picture(
    pic: HTMLImageElement | HTMLCanvasElement,
    x: number,
    y: number,
    w: number,
    h: number,
  ) {
    const pw = pic instanceof HTMLImageElement ? pic.naturalWidth : pic.width;
    const ph = pic instanceof HTMLImageElement ? pic.naturalHeight : pic.height;
    const k = Math.min(w / pw, h / ph);
    c.drawImage(pic, x - (pw * k) / 2, y - (ph * k) / 2, pw * k, ph * k);
  }
  function tinted(pic: HTMLImageElement) {
    const layer = document.createElement("canvas");
    // 인쇄용 고해상도에서도 흐려지지 않게 캔버스 너비로 그린다.
    layer.width = canvas.width;
    layer.height = Math.round(
      (canvas.width * pic.naturalHeight) / pic.naturalWidth,
    );
    const l = layer.getContext("2d")!;
    l.drawImage(pic, 0, 0, layer.width, layer.height);
    l.globalCompositeOperation = "source-in";
    l.fillStyle = ink;
    l.fillRect(0, 0, layer.width, layer.height);
    return layer;
  }
  function mark(x: number, y: number, w: number, h: number) {
    const k = settings.logo / 100;
    if (logo)
      picture(
        data.brandLogo && logoFades(palette, bg) ? tinted(logo) : logo,
        x,
        y,
        w * k,
        h * k,
      );
    else
      label(info.company, x, y, Math.min(74, h * 0.65) * k, w * k, 800, true);
  }
  if (reverse) {
    const cx = [480, 630, 555, 555, 555][t.layout];
    const cy = [319, 319, 319, 285, 350][t.layout];
    if (back === "로고형") {
      mark(cx, cy - (logo ? 45 : 0), 610, 275);
      if (logo) label(info.company, cx, cy + 155, 41, 750, 700, true);
    } else if (back === "슬로건형") {
      mark(cx, cy - 110, 390, 118);
      label(info.slogan, cx, cy + 64, 57, 805, 700, true);
    } else {
      const code = back === "QR코드형";
      mark(cx, cy - 177, 375, 82);
      if (code && qr) {
        const step = Math.floor(278 / (qr.size + 8)),
          length = step * (qr.size + 8);
        const left = cx - Math.floor(length / 2),
          top = cy + 4 - Math.floor(length / 2);
        c.fillStyle = "#fff";
        c.fillRect(left, top, length, length);
        c.fillStyle = "#000";
        for (let row = 0; row < qr.size; row++)
          for (let col = 0; col < qr.size; col++) {
            if (qr.get(row, col))
              c.fillRect(
                left + (col + 4) * step,
                top + (row + 4) * step,
                step,
                step,
              );
          }
      } else if (!code && map) picture(map, cx, cy + 4, 700, 264);
      label(
        code ? info.web || info.email || info.phone : info.address,
        cx,
        cy + 184,
        30,
        805,
        600,
        true,
      );
    }
  } else {
    const side = t.layout < 2,
      center = t.layout === 2;
    const x = [511, 105, 555, 103, 103][t.layout];
    const y = [139, 139, 227, 208, 103][t.layout];
    const width = side ? 485 : 850;
    if (side) mark(t.layout ? 851 : 253, 301, 306, 208);
    else
      mark(center && !logo ? 555 : 300, t.layout === 4 ? 504 : 121, 395, 103);
    if (logo)
      label(
        info.company,
        side ? (t.layout ? 851 : 253) : 815,
        side ? 452 : t.layout === 4 ? 504 : 121,
        33,
        side ? 326 : 375,
        700,
        true,
      );
    label(info.name, x, y, 63, width, 800, center);
    label(info.role, x, y + 61, 32, width, 600, center);
    [info.phone, info.email, info.web, info.address]
      .filter(Boolean)
      .forEach((value, i) => {
        label(
          value,
          x,
          y + (side ? 161 : 119) + i * (side ? 58 : 47),
          32,
          width,
          500,
          center,
        );
      });
  }
  c.restore();
  return unsafe;
}
