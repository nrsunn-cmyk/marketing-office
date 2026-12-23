"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { archivePageSize, audioArchives, type ArchiveDetail, type ArchiveItem, type ArchiveMode } from "../../lib/archives-client";
import MusicReportView from "../studio/MusicReportView";
import SpeechReportView from "../studio/SpeechReportView";
import s from "./audio-vault.module.css";

const modes = [
  ["all", "전체"], ["music", "🎵 음악 · Suno 프롬프트"], ["speech", "🎙️ 음성 · 회의록"],
] as const;
const stamp = new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Seoul" });
const modeName = (mode: ArchiveMode) => mode === "music" ? "음악 · Suno" : "음성 · 회의록";
const errorMessage = (error: unknown) => error instanceof Error ? error.message : "요청에 실패했습니다. 다시 시도해 주세요.";
type Loaded<T> = { key: string; data: T } | { key: string; error: string };

function downloadMarkdown(item: ArchiveItem) {
  const name = [...item.title.replace(/[<>:"/\\|?*]/gu, "_")].filter(char => char.charCodeAt(0) >= 32).slice(0, 120).join("").trim() || "음악 분석";
  const url = URL.createObjectURL(new Blob([item.promptText], { type: "text/markdown;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name}.md`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AudioVault({ api = audioArchives }: { api?: typeof audioArchives }) {
  const [mode, setMode] = useState<ArchiveMode | "all">("all");
  const [search, setSearch] = useState("");
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(0);
  const [list, setList] = useState<Loaded<{items: ArchiveItem[]; total: number}>>();
  const [chosen, setChosen] = useState<{ key: string; id: string }>();
  const [detail, setDetail] = useState<Loaded<ArchiveDetail>>();
  const [reportId, setReportId] = useState("");
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const [copying, setCopying] = useState("");
  const [deleting, setDeleting] = useState("");
  const [confirmItem, setConfirmItem] = useState<ArchiveItem>();
  const dialog = useRef<HTMLDialogElement>(null);
  const detailPanel = useRef<HTMLDivElement>(null);

  const listKey = JSON.stringify([mode, search.trim(), page, revision]);
  const currentList = list?.key === listKey ? list : undefined;
  const items = currentList && "data" in currentList ? currentList.data.items : [];
  const total = currentList && "data" in currentList ? currentList.data.total : 0;
  const id = chosen?.key === listKey && items.some(item => item.id === chosen.id) ? chosen.id : items[0]?.id;
  const detailKey = id ? JSON.stringify([id, revision]) : "";
  const selected = detail?.key === detailKey ? detail : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void api.list(mode, search, page * archivePageSize, controller.signal)
        .then(result => {
          if (!controller.signal.aborted) setList({ key: listKey, data: result });
        })
        .catch(error => {
          if (!controller.signal.aborted) setList({ key: listKey, error: errorMessage(error) });
        });
    }, search.trim() ? 200 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [api, listKey, mode, page, search]);

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void api.detail(id, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) setDetail({ key: detailKey, data: result.item });
      })
      .catch(error => {
        if (!controller.signal.aborted) setDetail({ key: detailKey, error: errorMessage(error) });
      });
    return () => controller.abort();
  }, [api, detailKey, id]);

  useEffect(() => {
    if (confirmItem && !dialog.current?.open) dialog.current?.showModal();
  }, [confirmItem]);

  async function copy(item: ArchiveItem) {
    try {
      await navigator.clipboard.writeText(item.promptText);
      setFeedback({ text: item.mode === "music" ? "프롬프트를 복사했습니다." : "회의록을 복사했습니다." });
    } catch {
      setFeedback({ text: "복사 권한을 확인하거나 .md 파일을 내려받아 주세요.", error: true });
    }
  }

  async function copyFromList(item: ArchiveItem) {
    if (copying) return;
    setCopying(item.id);
    setFeedback(undefined);
    try {
      const full = selected && "data" in selected && selected.data.id === item.id
        ? selected.data : (await api.detail(item.id)).item;
      await copy(full);
    } catch (error) {
      setFeedback({ text: errorMessage(error), error: true });
    } finally {
      setCopying("");
    }
  }

  async function remove(item: ArchiveItem) {
    if (deleting) return;
    setDeleting(item.id);
    setFeedback(undefined);
    try {
      await api.remove(item.id);
      dialog.current?.close();
      if (items.length === 1 && page > 0) setPage(value => value - 1);
      setRevision(value => value + 1);
      setFeedback({ text: `「${item.title}」을(를) 삭제했습니다.` });
    } catch (error) {
      setFeedback({ text: errorMessage(error), error: true });
    } finally {
      setDeleting("");
    }
  }

  return (
    <section className={s.vault} aria-labelledby="audio-vault-title">
      <div className={s.heading}>
        <h2 id="audio-vault-title">음악 분석 보관함</h2>
        <Link href="/admin/autokit/audio">분석 화면</Link>
      </div>
      <div className={s.toolbar}>
        <label className={s.search}>보관함 검색
          <input type="search" value={search} maxLength={120} onChange={event => { setPage(0); setSearch(event.target.value); }} placeholder="파일명·장르·요약·프롬프트" />
        </label>
        <div className={s.buttons} role="group" aria-label="분석 유형">
          {modes.map(([value, label]) => <button key={value} type="button" aria-pressed={mode === value}
            onClick={() => { setPage(0); setMode(value); }}>{label}</button>)}
        </div>
      </div>
      {feedback && !confirmItem && <p role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
      {!currentList ? <p role="status">보관함을 불러오는 중…</p> :
        "error" in currentList ? <p role="alert">{currentList.error} <button type="button" onClick={() => setRevision(value => value + 1)}>다시 시도</button></p> :
        items.length === 0 ? <p className={s.empty}>{search.trim() || mode !== "all" ? "검색 조건에 맞는 분석 결과가 없습니다." : "아직 저장된 분석 결과가 없습니다. 분석을 마치면 보관함에 자동으로 저장됩니다."}</p> :
        <div className={s.columns}>
          <ul className={s.list} aria-label="저장한 분석 결과">
            {items.map(item => <li key={item.id} className={s.card} data-selected={id === item.id}>
              <div className={s.cardHeader}><span className={s.badge}>{modeName(item.mode)}</span>
                <time dateTime={item.createdAt}>{stamp.format(new Date(item.createdAt))}</time></div>
              <h3>{item.title}</h3>
              <p className={s.meta}>{[item.duration, item.genreOrLang, item.bpmOrMeta].filter(Boolean).join(" · ")}</p>
              <p className={s.preview}>{item.promptText || item.summary}</p>
              <div className={s.buttons}>
                <button type="button" disabled={!item.promptText || !!copying} onClick={() => void copyFromList(item)}>
                  {copying === item.id ? "전문 불러오는 중…" : item.mode === "music" ? "프롬프트 복사" : "회의록 복사"}
                </button>
                <button type="button" aria-pressed={id === item.id} onClick={() => {
                  setChosen({ key: listKey, id: item.id });
                  setReportId("");
                  if (matchMedia("(max-width:760px)").matches) detailPanel.current?.scrollIntoView({ block: "start" });
                }}>상세 보기</button>
                <button type="button" onClick={() => { setFeedback(undefined); setConfirmItem(item); }}>삭제</button>
              </div>
            </li>)}
            {(page > 0 || total > archivePageSize) && <li className={s.buttons} aria-label="보관함 목록 페이지">
              <button type="button" disabled={page === 0} onClick={() => setPage(value => value - 1)}>이전</button>
              <span>{page * archivePageSize + 1}–{page * archivePageSize + items.length} / {total}</span>
              <button type="button" disabled={(page + 1) * archivePageSize >= total} onClick={() => setPage(value => value + 1)}>다음</button>
            </li>}
          </ul>
          <div ref={detailPanel} className={s.detail} aria-label="분석 결과 상세">
            {!selected ? <p role="status">상세 내용을 불러오는 중…</p>
              : "error" in selected ? <p role="alert">{selected.error} <button type="button" onClick={() => setRevision(value => value + 1)}>다시 시도</button></p>
              : <ArchiveDetails item={selected.data} expanded={reportId === detailKey}
                  onToggle={() => setReportId(reportId === detailKey ? "" : detailKey)} onCopy={() => void copy(selected.data)} />}
          </div>
        </div>}
      <dialog ref={dialog} className={s.dialog} aria-labelledby="delete-archive-title"
        onClose={() => setConfirmItem(undefined)} onCancel={event => { if (deleting) event.preventDefault(); }}>
        {confirmItem && <>
          <h3 id="delete-archive-title">보관함에서 삭제할까요?</h3>
          <p>「{confirmItem.title}」의 보관본을 삭제합니다.</p>
          {feedback?.error && <p role="alert">{feedback.text}</p>}
          <div className={s.buttons}>
            <button type="button" autoFocus disabled={!!deleting} onClick={() => { setFeedback(undefined); dialog.current?.close(); }}>취소</button>
            <button type="button" disabled={!!deleting} onClick={() => void remove(confirmItem)}>{deleting ? "삭제 중…" : "삭제"}</button>
          </div>
        </>}
      </dialog>
    </section>
  );
}

function ArchiveDetails({ item, expanded, onToggle, onCopy }: {
  item: ArchiveDetail; expanded: boolean; onToggle: () => void; onCopy: () => void;
}) {
  return <>
    <div className={s.cardHeader}><span className={s.badge}>{modeName(item.mode)}</span><time dateTime={item.createdAt}>{stamp.format(new Date(item.createdAt))}</time></div>
    <h3>{item.title}</h3>
    <dl className={s.specs}>
      <div><dt>재생 시간</dt><dd>{item.duration || "—"}</dd></div>
      <div><dt>{item.mode === "music" ? "장르" : "언어"}</dt><dd>{item.genreOrLang || "—"}</dd></div>
      <div><dt>{item.mode === "music" ? "BPM·조성" : "실행 과제"}</dt><dd>{item.bpmOrMeta || "—"}</dd></div>
    </dl>
    {item.summary && <section><h4>요약</h4><p>{item.summary}</p></section>}
    <section>
      <h4>{item.mode === "music" ? "보관된 Suno v6 프롬프트" : "보관된 회의록 마크다운"}</h4>
      <pre className={s.prompt}>{item.promptText || "보관된 텍스트가 없습니다."}</pre>
      <div className={s.buttons}>
        <button type="button" disabled={!item.promptText} onClick={onCopy}>전체 복사</button>
        <button type="button" disabled={!item.promptText} onClick={() => downloadMarkdown(item)}>.md 내려받기</button>
        <button type="button" aria-expanded={expanded} onClick={onToggle}>{expanded ? "리포트 접기" : "전체 리포트 보기"}</button>
      </div>
    </section>
    {expanded && <div className={s.report}>
      {item.result.mode === "music"
        ? <MusicReportView data={item.result.data} onReset={onToggle} />
        : <SpeechReportView data={item.result.data} documentDate={item.createdAt.slice(0, 10)} />}
    </div>}
  </>;
}
