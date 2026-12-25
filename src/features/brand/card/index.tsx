"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import type { CardProps } from "../types";
import { draw, type Content } from "./draw";
import {
  background,
  backs,
  colors,
  fields,
  initial,
  layouts,
  qrValue,
  recommend,
  templates,
  type Back,
  type Info,
  type Settings,
  type Template,
} from "./templates";
import s from "./card.module.css";

function usePicture(source: string) {
  const [image, setImage] = useState<HTMLImageElement>();
  useEffect(() => {
    if (!source) return;
    const pic = new Image();
    pic.onload = () => setImage(pic);
    pic.onerror = () => setImage(pic);
    pic.src = source;
    return () => {
      pic.onload = pic.onerror = null;
    };
  }, [source]);
  return source && image?.src === source ? image : undefined;
}

function Upload({
  label,
  change,
}: {
  label: string;
  change: (src: string) => void;
}) {
  const [error, setError] = useState("");
  return (
    <label>
      {label}
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          if (!file) return;
          if (
            !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
            file.size > 5 * 1024 * 1024
          ) {
            setError("PNG, JPG, WebP 파일을 5MB 이하로 올려 주세요.");
            return;
          }
          const reader = new FileReader();
          reader.onload = () => {
            setError("");
            change(String(reader.result));
          };
          reader.onerror = () => setError("파일을 읽지 못했습니다.");
          reader.readAsDataURL(file);
          e.currentTarget.value = "";
        }}
      />
      {error && <span role="alert">{error}</span>}
    </label>
  );
}

function Thumbnail({
  template,
  content,
  reverse,
}: {
  template: Template;
  content: Content;
  reverse: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    draw(canvas.current!, template, content, initial, reverse);
  }, [template, content, reverse]);
  return (
    <canvas
      ref={canvas}
      width={333}
      height={191}
      aria-label={reverse ? "뒷면" : "앞면"}
    />
  );
}

const adjustments = [
  ["text", "글자 크기", 70, 135, "%"],
  ["logo", "로고 크기", 50, 160, "%"],
  ["x", "가로 위치", -200, 200, "px"],
  ["y", "세로 위치", -160, 160, "px"],
] as const;

export default function CardStudio({
  profile,
  benchmark,
  reference,
  busy,
  onExport,
}: CardProps) {
  const [values, setValues] = useState<Partial<Info>>({});
  const [back, setBack] = useState<Back>("로고형");
  const [customLogo, setCustomLogo] = useState("");
  const [symbolOnly, setSymbolOnly] = useState(false);
  const [mapSrc, setMapSrc] = useState("");
  const [chosen, setChosen] = useState<Template>();
  const [layout, setLayout] = useState(-1);
  const [page, setPage] = useState(0);
  const [side, setSide] = useState(0);
  const [settings, setSettings] = useState([initial, initial]);
  const [crop, setCrop] = useState(true);
  const [guides, setGuides] = useState(true);
  const [warning, setWarning] = useState("");
  const [order, setOrder] = useState("");
  const [copy, setCopy] = useState("");
  const front = useRef<HTMLCanvasElement>(null);
  const rear = useRef<HTMLCanvasElement>(null);
  const svg = (symbolOnly && profile?.iconSvg) || profile?.svg;
  const source =
    customLogo ||
    (svg ? "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg) : "");
  const logo = usePicture(source),
    map = usePicture(mapSrc);
  const info: Info = useMemo(
    () => ({
      company: profile?.name || "",
      name: "",
      role: "",
      phone: "",
      email: "",
      web: "",
      address: "",
      slogan: profile?.slogan || "",
      ...values,
    }),
    [values, profile],
  );
  const palette = profile?.colors || colors;
  const context = [
    benchmark.direction,
    profile?.industry,
    info.role,
    benchmark.preset,
    profile?.mood,
    ...benchmark.insights,
  ].join(" ");
  const { ranked, slogan } = useMemo(() => recommend(context), [context]);
  const active = chosen || ranked[0];
  const filtered = ranked.filter((t) => layout === -1 || layout === t.layout);
  const pages = filtered.length / 12;
  const current = settings[side];
  const change = (patch: Partial<Settings>) =>
    setSettings((old) =>
      old.map((item, i) => (i === side ? { ...item, ...patch } : item)),
    );
  const qrText = qrValue(info);
  const qr = useMemo(
    () =>
      qrText
        ? QRCode.create(qrText, { errorCorrectionLevel: "M" }).modules
        : undefined,
    [qrText],
  );
  const sample = !source && !Object.values(info).some((value) => value.trim());
  const content: Content = useMemo(
    () => ({
      info: sample
        ? {
            ...info,
            company: "온유 스튜디오",
            name: "한서윤",
            role: "브랜드 디자이너",
            phone: "010 0000 0000",
            email: "hello@example.com",
            web: "example.com",
            address: "서울특별시 성동구",
            slogan: "작은 차이로 완성하는 일상",
          }
        : info,
      palette,
      back,
      font: profile?.font || "",
      logo: logo?.naturalWidth ? logo : undefined,
      brandLogo: !customLogo,
      map: map?.naturalWidth ? map : undefined,
      qr,
    }),
    [info, palette, back, profile, logo, customLogo, map, qr, sample],
  );

  useEffect(() => {
    const unsafe = [
      draw(front.current!, active, content, settings[0], false),
      draw(rear.current!, active, content, settings[1], true),
    ];
    const id = requestAnimationFrame(() =>
      setWarning(["앞면", "뒷면"].filter((_, i) => unsafe[i]).join("·")),
    );
    return () => cancelAnimationFrame(id);
  }, [active, content, settings]);
  const missing =
    source && !content.logo
      ? logo
        ? "로고를 읽지 못했습니다. 다른 사진을 선택하거나 초기화해 주세요."
        : "로고를 불러오는 중입니다."
      : back === "약도형" && !content.map
        ? map
          ? "약도를 읽지 못했습니다. 다시 올려 주세요."
          : "뒷면에 쓸 약도 이미지를 올려 주세요."
        : back === "QR코드형" && !qr
          ? "QR코드에 쓸 웹사이트, 이메일 또는 전화번호를 입력해 주세요."
          : back === "슬로건형" && !info.slogan.trim()
            ? "뒷면에 쓸 슬로건을 입력해 주세요."
            : !info.company.trim() && !content.logo
              ? "상호명을 입력하거나 로고를 올려 주세요."
              : "";
  function requestOrder() {
    setCopy("");
    setOrder(
      [
        "다음 정보를 바탕으로 앞뒤 명함을 독창적으로 재디자인해 주세요. 기존 시안의 문구·심볼·배치를 모방하지 마세요.",
        "완성 90×50mm, 사방 2mm 재단 여백, 안쪽 3mm 안전선, 300dpi 인쇄용 양면 PDF.",
        "글자는 기울이지 않고 수평으로 놓고, 화면의 20~30%는 비우고, 포인트 색은 5~15%만 쓰세요. 그라데이션과 글로우는 쓰지 말고 그림 요소는 하나로 통일하세요.",
        "선택 시안 " +
          active.name +
          " / 뒷면 " +
          back +
          " / 색상 " +
          palette.join(", "),
        ...settings.map(
          (item, i) =>
            (i ? "뒷면" : "앞면") +
            " 배경 " +
            (item.background || background(active, palette, !!i)) +
            " 글자 " +
            item.text +
            "% 로고 " +
            item.logo +
            "% 위치 " +
            item.x +
            ", " +
            item.y +
            "px",
        ),
        ...Object.entries(fields).map(
          ([key, title]) =>
            info[key as keyof Info] && title + " " + info[key as keyof Info],
        ),
        profile?.industry,
        profile?.mood,
        ...benchmark.insights,
        benchmark.direction,
        content.logo
          ? "첨부할 브랜드 로고를 사용하세요."
          : "상호명을 워드마크로 사용하세요.",
        back === "약도형" ? "첨부할 약도를 사용하세요." : "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
  return (
    <div className={s.studio}>
      <aside className={s.controls}>
        <h3>명함 정보</h3>
        <p>
          {profile
            ? "브랜드 프로필에서 로고와 색상을 가져왔어요."
            : "로고가 없으면 상호명이 로고 자리에 들어갑니다."}
        </p>
        <div className={s.row}>
          {palette.map((color, i) => (
            <span key={i} style={{ background: color }} title={color} />
          ))}
        </div>
        {profile?.iconSvg && !customLogo && (
          <label>
            <input type="checkbox" checked={symbolOnly} onChange={e=>setSymbolOnly(e.target.checked)} />
            전체 로고 대신 파비콘 사용
          </label>
        )}
        <Upload label="로고 올리기" change={setCustomLogo} />
        {customLogo && (
          <button onClick={() => setCustomLogo("")}>올린 로고 해제</button>
        )}
        {Object.entries(fields).map(([key, title]) => (
          <label key={key}>
            {title}
            <input
              maxLength={160}
              value={info[key as keyof Info]}
              onChange={(e) => setValues({ ...values, [key]: e.target.value })}
            />
          </label>
        ))}
        <button onClick={() => setValues({ ...values, slogan })}>
          추천 문구 적용 · {slogan}
        </button>
        <label>
          뒷면 디자인
          <select
            value={back}
            onChange={(e) => {
              setBack(e.target.value as Back);
              setSide(1);
            }}
          >
            {backs.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
        </label>
        {back === "QR코드형" && (
          <p>
            QR 내용 ·{" "}
            {qrText || "웹사이트 → 이메일 → 전화번호 순으로 사용합니다."}
          </p>
        )}
        {back === "약도형" && <Upload label="약도 이미지" change={setMapSrc} />}
        {reference}
      </aside>
      <section className={s.preview}>
        {sample && (
          <p>예시 정보로 보여드려요. 명함 정보를 입력하면 예시가 사라집니다.</p>
        )}
        <div className={s.row}>
          <h3>양면 미리보기</h3>
          <label>
            <input
              type="checkbox"
              checked={guides}
              onChange={(e) => setGuides(e.target.checked)}
            />
            재단선과 안전선
          </label>
        </div>
        <div className={s.pair}>
          {["앞면", "뒷면"].map((label, i) => (
            <button
              key={label}
              aria-pressed={side === i}
              onClick={() => setSide(i)}
            >
              <div className={guides ? s.guided : s.paper}>
                <canvas
                  ref={i ? rear : front}
                  width={1110}
                  height={638}
                  aria-label={label + " 시안"}
                />
              </div>
              {label}
              {side === i ? " 편집 중" : ""}
            </button>
          ))}
        </div>
        <p>
          완성 90 × 50 mm · 작업 94 × 54 mm · 300 dpi{" "}
          {guides && "· 빨간 선은 재단선, 파란 점선은 안전선입니다."}
        </p>
        {warning && (
          <strong role="alert">
            {warning} 글자가 안전선을 벗어났어요. 위치나 크기를 조정해 주세요.
          </strong>
        )}
        <div className={s.adjust}>
          {adjustments.map(([key, title, min, max, unit]) => (
            <label key={key}>
              {title} {current[key]}
              {unit}
              <input
                type="range"
                value={current[key]}
                min={min}
                max={max}
                onChange={(e) => change({ [key]: Number(e.target.value) })}
              />
            </label>
          ))}
          <label>
            배경색
            <input
              type="color"
              value={current.background || background(active, palette, !!side)}
              onChange={(e) => change({ background: e.target.value })}
            />
          </label>
          <button onClick={() => change(initial)}>이 면 초기화</button>
        </div>
        <div className={s.row}>
          <label>
            <input
              type="checkbox"
              checked={crop}
              onChange={(e) => setCrop(e.target.checked)}
            />
            PDF 재단선
          </label>
          {(["pdf", "png"] as const).map((format) => (
            <button
              className={s.export}
              key={format}
              disabled={!!missing || busy}
              onClick={() =>
                onExport(front.current!, rear.current!, crop, format)
              }
            >
              {format === "pdf" ? "양면 PDF" : "고해상도 PNG"}
            </button>
          ))}
          <a
            target="_blank"
            rel="noopener noreferrer"
            href="https://www.bizhows.com/"
          >
            비즈하우스 인쇄 주문 ↗
          </a>
          <button onClick={requestOrder}>ChatGPT 재디자인 주문서 만들기</button>
        </div>
        {missing && <p role="status">{missing}</p>}
        {order && (
          <div>
            <textarea
              aria-label="재디자인 주문서"
              rows={6}
              value={order}
              onChange={(e) => {
                setOrder(e.target.value);
                setCopy("");
              }}
            />
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(order);
                  setCopy("복사했습니다.");
                } catch {
                  setCopy("주문서를 선택해 직접 복사해 주세요.");
                }
              }}
            >
              주문서 복사
            </button>{" "}
            {copy}
          </div>
        )}
        <div className={s.row}>
          <h3>템플릿 {templates.length}종</h3>
          <select
            aria-label="템플릿 배치"
            value={layout}
            onChange={(e) => {
              setLayout(Number(e.target.value));
              setPage(0);
            }}
          >
            <option value={-1}>전체 배치</option>
            {layouts.map((l, i) => (
              <option key={l} value={i}>
                {l}
              </option>
            ))}
          </select>
          <button
            onClick={() => {
              setChosen(undefined);
              setLayout(-1);
              setPage(0);
              setSettings([initial, initial]);
            }}
          >
            맞춤 추천 적용
          </button>
        </div>
        <p>
          업종·직함·참고 방향에 따른 추천순 · 선택한 시안 {active.id + 1} ·{" "}
          {active.name}
        </p>
        <div className={s.grid}>
          {filtered.slice(page * 12, page * 12 + 12).map((t) => (
            <button
              key={t.id}
              aria-pressed={active === t}
              onClick={() => {
                setChosen(t);
                setSettings([initial, initial]);
              }}
            >
              <div className={s.samples}>
                <Thumbnail template={t} content={content} reverse={false} />
                <Thumbnail template={t} content={content} reverse />
              </div>
              {t.id + 1} · {t.name}
            </button>
          ))}
        </div>
        <div className={s.row}>
          <button disabled={!page} onClick={() => setPage(page - 1)}>
            이전
          </button>
          {page + 1} / {pages}
          <button
            disabled={page + 1 >= pages}
            onClick={() => setPage(page + 1)}
          >
            다음
          </button>
        </div>
      </section>
    </div>
  );
}
