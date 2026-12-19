import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

/** AUDIO-KEY-A11Y-01: 닫기 단추 접근 가능한 이름, 열려 있을 때만 Esc 로 닫기. DOM 도구가 없어 효과를 바로 실행한다 */
const cleanups: (() => void)[] = [];
const pending: (() => void | (() => void))[] = [];
vi.mock("react", async (orig) => {
  const real = await orig<typeof import("react")>();
  return {
    ...real,
    useState: <T,>(init: T) => [init, () => {}],
    useEffect: (fn: () => void | (() => void)) => { pending.push(fn); },
  };
});
const { default: Modal } = await import("./ApiKeyModal");
/** 그린 뒤 효과 실행(React 와 같은 순서) */
const ApiKeyModal = (props: Parameters<typeof Modal>[0]) => {
  const el = Modal(props);
  for (const fn of pending.splice(0)) { const c = fn(); if (c) cleanups.push(c); }
  return el;
};

const listeners = new Map<string, (e: { key: string }) => void>();
vi.stubGlobal("window", {
  addEventListener: (t: string, f: (e: { key: string }) => void) => listeners.set(t, f),
  removeEventListener: (t: string) => listeners.delete(t),
});
vi.stubGlobal("fetch", () => new Promise(() => {})); // 키 조회는 실제로 부르지 않는다

afterEach(() => { cleanups.splice(0).forEach((c) => c()); });

describe("음악 분석 API 키 창 접근성", () => {
  it("닫기 단추는 이름이 「닫기」이고 아이콘은 읽지 않는다", () => {
    const html = renderToString(ApiKeyModal({ isOpen: true, onClose: () => {} })!);
    expect(html).toMatch(/<button[^>]*aria-label="닫기"[^>]*>\s*<svg[^>]*aria-hidden="true"/);
  });
  it("열려 있으면 Esc 로 닫고, 다른 키는 무시한다", () => {
    const onClose = vi.fn();
    ApiKeyModal({ isOpen: true, onClose });
    listeners.get("keydown")!({ key: "Enter" });
    expect(onClose).not.toHaveBeenCalled();
    listeners.get("keydown")!({ key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("닫혀 있으면 Esc 를 듣지 않고, 닫힐 때 듣기를 푼다", () => {
    ApiKeyModal({ isOpen: false, onClose: vi.fn() });
    expect(listeners.has("keydown")).toBe(false);
    ApiKeyModal({ isOpen: true, onClose: vi.fn() });
    cleanups.splice(0).forEach((c) => c());
    expect(listeners.has("keydown")).toBe(false);
  });
});
