"use client";

import { useState } from "react";
import type { Font } from "opentype.js";
import type { LogoProps } from "../types";
import { contrast, draw, motifs, propose, vary, type Brief, type Draft } from "./design";
import styles from "./logo.module.css";

async function loadFonts() {
  const { parse } = await import("opentype.js");
  async function read(url: URL) {
    const res = await fetch(url);
    if (!res.ok) throw Error("글꼴을 불러올 수 없습니다.");
    return parse(await res.arrayBuffer(), { lowMemory: true });
  }
  const [Bold, Regular] = await Promise.all([
    read(new URL("../../../../node_modules/pretendard/dist/public/static/Pretendard-Bold.otf", import.meta.url)),
    read(new URL("../../../../node_modules/pretendard/dist/public/static/Pretendard-Regular.otf", import.meta.url)),
  ]);
  return { Bold, Regular };
}

function uri(svg: string) {
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

async function png(svg: string) {
  const image = new Image();
  image.src = uri(svg);
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = Math.round(2048 * image.height / image.width);
  const context = canvas.getContext("2d");
  if (!context) throw Error();
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const link = document.createElement("a");
  link.href = canvas.toDataURL("image/png");
  link.download = "logo.png";
  link.click();
}

const layouts = ["가로", "세로", "심볼", "워드마크"] as const;
const labels = ["메인", "보조", "포인트", "배경"];

export default function LogoStudio({ profile, reference, benchmark, busy, onConfirm }: LogoProps) {
  const [brief, setBrief] = useState<Brief>({
    name: profile?.name ?? "", industry: profile?.industry ?? "", mood: profile?.mood ?? "",
    color: profile?.colors[0] ?? "", slogan: profile?.slogan ?? "", layout: "가로",
  });
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [index, setIndex] = useState(0);
  const [source, setSource] = useState("");
  const current = JSON.stringify([brief, benchmark]);
  const changed = source !== current;
  const [fonts, setFonts] = useState<Record<Draft["font"], Font>>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const selected = drafts[index];
  const logos = fonts ? drafts.map(draft => draw(draft, fonts[draft.font])) : [];
  const logo = logos[index];
  const disabled = loading || busy;
  const ratio = logo ? contrast(logo.colors[0], logo.colors[3]) : 0;
  const small = logo?.slogan && selected.layout !== "심볼" ? contrast(logo.colors[1], logo.colors[3]) : 21;

  async function generate() {
    const input = { ...brief, name: brief.name.trim().normalize(), slogan: brief.slogan.trim().normalize() };
    if (!input.name) return setError("브랜드명을 입력해 주세요.");
    if (input.color.trim().startsWith("#") && !/^#[a-f\d]{6}$/i.test(input.color.trim())) {
      return setError("HEX 색상은 # 뒤에 여섯 자리를 입력해 주세요.");
    }
    setLoading(true);
    setError("");
    try {
      const loaded = fonts ?? await loadFonts();
      if (Array.from(input.name + input.slogan).some(c => !loaded.Bold.charToGlyphIndex(c))) {
        return setError("글꼴이 지원하지 않는 문자가 있어요. 브랜드명과 슬로건에서 이모지나 특수 문자를 확인해 주세요.");
      }
      setFonts(loaded);
      setSource(current);
      setDrafts(propose(input, benchmark));
      setIndex(0);
    } catch {
      setError("한글 글꼴을 불러오지 못했습니다. 연결을 확인하고 다시 시도해 주세요.");
    } finally {
      setLoading(false);
    }
  }

  function edit(patch: Partial<Draft>) {
    setDrafts(drafts.map((draft, i) => i === index ? { ...draft, ...patch } : draft));
  }

  return <div className={styles.studio}>
    <aside className={styles.panel}>
      <h3>브랜드 기본 정보</h3>
      <fieldset disabled={disabled}>
        {([
          ["name", "브랜드명 (필수)", "예) 나다움 / NADAUM", 40],
          ["industry", "업종", "예) 라이프스타일 편집숍", 80],
          ["mood", "분위기", "예) 미니멀, 친근한", 100],
          ["color", "선호 색상", "예) 초록 또는 #125948", 40],
          ["slogan", "슬로건 (선택)", "브랜드를 소개하는 한 문장", 70],
        ] as const).map(([key, label, placeholder, limit]) =>
          <label key={key}>{label}<input value={brief[key]} placeholder={placeholder} maxLength={limit}
            onChange={e => setBrief({ ...brief, [key]: e.target.value })}/></label>)}
        <label>로고 유형<select value={brief.layout} onChange={e => setBrief({ ...brief, layout: e.target.value as Brief["layout"] })}>
          <option value="가로">조합형 · 심볼과 글자</option><option>심볼</option><option>워드마크</option>
        </select></label>
      </fieldset>
      {reference}
      <button type="button" className={styles.primary} onClick={generate} disabled={disabled}>{loading ? "시안 만드는 중…" : "시안 4개 만들기"}</button>
      {error && <p role="alert" className={styles.warning}>{error}</p>}
    </aside>
    <section className={styles.panel} aria-label="로고 시안 편집">
      <h3>로고 시안</h3>
      {!logo ? <div className={styles.empty}>
        {profile && <div className={styles.saved} style={{ backgroundColor: profile.colors[3], backgroundImage: `url("${uri(profile.svg)}")` }} role="img" aria-label="저장한 로고"/>}
        <strong>{profile ? profile.name + " · 저장한 로고" : "브랜드명으로 시작해 보세요"}</strong>
        <p>시안 네 개를 비교하고 마음에 드는 로고의 색상과 배치를 다듬을 수 있어요.</p>
      </div> : <>
        <div className={styles.grid}>
          {logos.map((item, i) => <button type="button" key={i} aria-pressed={i === index} disabled={disabled} onClick={() => setIndex(i)}>
            <span style={{ backgroundColor: item.colors[3], backgroundImage: `url("${uri(item.svg)}")` }}/>
            {i + 1}안 · {drafts[i].layout === "워드마크" ? ["점","밑줄","마름모","평행선"][drafts[i].motif] : motifs[drafts[i].motif]}
          </button>)}
        </div>
        <h3>{index + 1}안 편집 · {logo.name}</h3>
        <fieldset className={styles.grid} disabled={disabled}>
          <label>글꼴<select disabled={selected.layout === "심볼"} value={selected.font} onChange={e => edit({ font: e.target.value as Draft["font"] })}>
            <option value="Bold">Pretendard 굵게</option><option value="Regular">Pretendard 보통</option>
          </select></label>
          <label>배치<select value={selected.layout} onChange={e => edit({ layout: e.target.value as Draft["layout"] })}>
            {layouts.map(key => <option key={key}>{key}</option>)}
          </select></label>
          {logo.colors.map((color, i) => <label key={i}>{labels[i]} · {color.toUpperCase()}
            <input type="color" value={color} onChange={e => {
              const colors: Draft["colors"] = [...logo.colors];
              colors[i] = e.target.value;
              edit({ colors });
            }}/>
          </label>)}
        </fieldset>
        <p className={ratio < 3 || small < 4.5 ? styles.warning : ""} role="status">
          배경 대비 {ratio.toFixed(1)}:1{small !== 21 && " · 슬로건 " + small.toFixed(1) + ":1"}
          {(ratio < 3 || small < 4.5) && " · 글자나 배경 색을 조절해 주세요."}
        </p>
        <div className={styles.actions}>
          <button type="button" disabled={disabled} onClick={() => edit(vary(selected))}>선택한 시안 변형</button>
          <a href={uri(logo.svg)} download="logo.svg">SVG 저장</a>
          <button type="button" disabled={disabled} onClick={() => png(logo.svg).catch(() => setError("PNG 저장에 실패했습니다."))}>투명 PNG 저장</button>
        </div>
        {changed && <p className={styles.warning}>입력이 변경됐어요. 새 시안을 만든 뒤 확정해 주세요.</p>}
        <button className={styles.primary} type="button" disabled={disabled || changed} onClick={() => onConfirm(logo).catch(() => setError("로고 저장에 실패했습니다."))}>로고 확정 및 저장</button>
      </>}
    </section>
  </div>;
}
