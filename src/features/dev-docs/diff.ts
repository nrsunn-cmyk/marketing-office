import type { LineChange, LineRange } from "./contract";

/**
 * DEV-DOCS-01 수정안 충돌 판정(운영지침 「지침 원문과 수정안」 2번).
 * 기준 판(base) 이후 지금 원문(current)에서 바뀐 줄 범위를 기준 판 줄 번호로 구하고, 수정안이 고치려는 범위와 겹치면 충돌.
 * 줄 비교는 LCS(최장 공통 부분열). 문서는 수백~수천 줄이라 O(n·m) 표로 충분하다(위아래 같은 줄은 먼저 잘라 낸다).
 */

export const splitLines = (s: string): string[] => {
  const t = s.replace(/\r\n?/g, "\n");
  const lines = t.split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
};

/** base → current 에서 바뀐 기준 판 줄 범위. 끼워 넣기만 있는 곳은 {start: k+1, end: k}(k 줄 뒤) 로 나타낸다 */
export function changedRanges(base: string, current: string): LineRange[] {
  const a = splitLines(base);
  const b = splitLines(current);
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const A = a.slice(pre, a.length - suf);
  const B = b.slice(pre, b.length - suf);
  if (A.length === 0 && B.length === 0) return [];
  if (A.length * B.length > 4_000_000) return [{ start: pre + 1, end: pre + A.length }]; // 너무 크면 가운데 전체를 바뀐 것으로
  // LCS 표(뒤에서부터)
  const n = A.length;
  const m = B.length;
  const L: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i]![j] = A[i] === B[j] ? L[i + 1]![j + 1]! + 1 : Math.max(L[i + 1]![j]!, L[i]![j + 1]!);
  const out: LineRange[] = [];
  let i = 0;
  let j = 0;
  let open: LineRange | null = null;
  const flush = () => {
    if (open) out.push(open);
    open = null;
  };
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) {
      flush();
      i++;
      j++;
    } else if (j < m && (i === n || L[i]![j + 1]! >= L[i + 1]![j]!)) {
      // current 에만 있는 줄(끼워 넣기): 기준 판 i 줄 뒤
      open ??= { start: pre + i + 1, end: pre + i };
      j++;
    } else {
      // base 에만 있는 줄(지움·바꿈)
      open ??= { start: pre + i + 1, end: pre + i };
      open.end = pre + i + 1;
      i++;
    }
  }
  flush();
  return out;
}

/** 두 범위가 겹치는가. 끼워 넣기(end = start-1)는 그 자리 앞뒤 줄과 맞닿으면 겹친 것으로 본다(같은 자리 동시 편집) */
export function rangesOverlap(x: LineRange, y: LineRange): boolean {
  const xs = x.start;
  const xe = Math.max(x.end, x.start - 1);
  const ys = y.start;
  const ye = Math.max(y.end, y.start - 1);
  const xIns = x.end < x.start;
  const yIns = y.end < y.start;
  if (xIns && yIns) return xs === ys;
  if (xIns) return xs >= ys && xs <= ye + 1;
  if (yIns) return ys >= xs && ys <= xe + 1;
  return xs <= ye && ys <= xe;
}

/** 수정안 판정: 원문이 그대로면 clean, 바뀌었지만 안 겹치면 stale(다시 맞추면 됨), 겹치면 conflict(겹친 수정안 범위) */
export function checkRevision(base: string | null, current: string | null, changes: LineChange[]):
  | { state: "clean" }
  | { state: "stale"; changed: LineRange[] }
  | { state: "conflict"; ranges: LineRange[]; changed: LineRange[] }
  | { state: "missing" } {
  if (base === null || current === null) return { state: "missing" };
  const changed = changedRanges(base, current);
  if (changed.length === 0) return { state: "clean" };
  const ranges = changes.map((c) => ({ start: c.start, end: c.end })).filter((r) => changed.some((d) => rangesOverlap(r, d)));
  return ranges.length ? { state: "conflict", ranges, changed } : { state: "stale", changed };
}

/** 수정안을 기준 원문에 적용한 결과(미리 보기). 범위가 겹치거나 벗어나면 null */
export function applyChanges(base: string, changes: LineChange[]): string | null {
  const lines = splitLines(base);
  const sorted = [...changes].sort((p, q) => p.start - q.start);
  for (let k = 0; k < sorted.length; k++) {
    const c = sorted[k]!;
    if (c.start < 1 || c.end < c.start - 1 || c.end > lines.length || c.start > lines.length + 1) return null;
    const nx = sorted[k + 1];
    if (nx && nx.start <= Math.max(c.end, c.start - 1)) return null;
  }
  const out: string[] = [];
  let cur = 1;
  for (const c of sorted) {
    while (cur < c.start) out.push(lines[cur++ - 1]!);
    if (c.text !== "") out.push(...splitLines(c.text));
    cur = Math.max(cur, c.end + 1);
  }
  while (cur <= lines.length) out.push(lines[cur++ - 1]!);
  return out.join("\n") + "\n";
}
