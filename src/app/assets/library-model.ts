/**
 * ASSET-LIB-02-UI-01 자료실 1안(카드 그리드 + 우측 상세) 화면 계산.
 * 인계서 Design/asset-library-20261209/ASSET-LIB-02-CONCEPT1-HANDOFF.md. 서버 코드는 가져오지 않는다.
 */

/** 화면 상태는 모두 주소에 둔다(뒤로 가기·새로 고침·공유가 그대로 된다) */
export interface LibraryView {
  cat: string | null;
  kind: string | null;
  q: string;
  sort: string | null;
  trash: boolean;
  sel?: string | null;
}

/** 자료실 주소. 기본값(전체·최신순·휴지통 아님)은 주소에 넣지 않는다 */
export function libraryHref(v: LibraryView, extra: Record<string, string | null | undefined> = {}): string {
  const p = new URLSearchParams();
  if (v.trash) p.set("trash", "1");
  if (v.cat) p.set("cat", v.cat);
  if (v.kind) p.set("kind", v.kind);
  if (v.q) p.set("q", v.q);
  if (v.sort && v.sort !== "new") p.set("sort", v.sort);
  if (v.sel) p.set("sel", v.sel);
  for (const [k, x] of Object.entries(extra)) if (x) p.set(k, x);
  const s = p.toString();
  return s ? `/assets?${s}` : "/assets";
}

const DAY = 24 * 60 * 60 * 1000;

/** 휴지통에서 자동 영구 삭제까지 남은 날(0 아래로 내려가지 않는다) */
export function trashDaysLeft(deletedAt: string, keepDays: number, now: number = Date.now()): number {
  const passed = Math.floor((now - new Date(deletedAt).getTime()) / DAY);
  return Math.max(0, keepDays - passed);
}

// 0일 = 보관 기간이 지나 이 요청 뒤 자동 정리될 자료(TRASH-SWEEP-01 after 정리). 화면에 한 번 남아 보일 수 있다
export const TRASH_PENDING_LABEL = "삭제 대기";
export const TRASH_PENDING_HELP = "곧 자동으로 영구 삭제됩니다. 되살리기가 안 될 수 있습니다.";

/** 휴지통 배지: "D-12" · 남은 0일이면 "삭제 대기" */
export function trashDayLabel(daysLeft: number): string {
  return daysLeft === 0 ? TRASH_PENDING_LABEL : `D-${daysLeft}`;
}

/** "512B" · "12.0KB" · "3.4MB" · "1.2GB" */
export function formatBytes(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n) || n < 0) return "";
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)}MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(1)}GB`;
}

/** 용량 막대 도움말(Tester O1): 막대는 저장을 마친 자료만 센다. 예약량은 서버만 알아 화면은 추정하지 않는다 */
export const QUOTA_HELP = "저장을 마친 자료 기준입니다. 휴지통 자료도 포함되며, 한도에 가까우면 올리는 중인 파일 때문에 업로드가 거절될 수 있습니다.";

/** 용량 막대 비율(0~100) */
export function usagePct(used: number, limit: number): number {
  if (!(limit > 0)) return 0;
  return Math.min(100, Math.max(0, (used / limit) * 100));
}

/** 썸네일이 없을 때 보이는 형식 글자: 파일은 확장자, 링크·메모는 이름 */
export function formatTag(a: { kind: string; display_name: string | null }): string {
  if (a.kind === "url") return "링크";
  if (a.kind === "text") return "메모";
  const m = /\.([a-z0-9]{1,5})$/i.exec(a.display_name ?? "");
  return m ? m[1]!.toUpperCase() : "파일";
}

/** 썸네일 그리는 방식: 이미지는 그림, 영상·음악은 상세에서 재생, 나머지는 형식 글자 */
export type ThumbMode = "image" | "video" | "audio" | "tag";

/** 그림·영상이 이미 불러오기에 실패했나. img: 다 받았는데 폭 0, video: 오류 또는 소스 없음(NETWORK_NO_SOURCE=3) */
export function mediaLoadFailed(el: { complete?: boolean; naturalWidth?: number; error?: unknown; networkState?: number }): boolean {
  if ("networkState" in el) return Boolean(el.error) || el.networkState === 3;
  return el.complete === true && el.naturalWidth === 0;
}

/** 영상 카드 첫 장면: 0.1초 지점을 보여 주는 미디어 조각(#t). 검은 첫 프레임을 피한다. 이미 조각이 있으면 바꾼다 */
export function videoPosterSrc(src: string): string {
  return `${src.split("#")[0]}#t=0.1`;
}
export function thumbMode(a: { category: string; thumb_url: string | null }): ThumbMode {
  if (!a.thumb_url) return "tag";
  if (a.category === "image") return "image";
  if (a.category === "video") return "video";
  if (a.category === "audio") return "audio";
  return "tag";
}

/** 업로드 대상 선택값("client:<id>" · "project:<id>") → 업로드 서버 owner. 고르지 않았거나 모양이 틀리면 null */
export function uploadOwnerOf(value: string): { clientId: string | null; projectId: string | null } | null {
  const m = /^(client|project):([0-9a-f-]{36})$/i.exec(value);
  if (!m) return null;
  return m[1] === "client" ? { clientId: m[2]!, projectId: null } : { clientId: null, projectId: m[2]! };
}
