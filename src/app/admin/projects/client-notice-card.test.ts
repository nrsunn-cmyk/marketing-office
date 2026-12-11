import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const S = vi.hoisted(() => ({ preview: vi.fn() }));
vi.mock("@/features/admin/client-notice", () => ({ previewClientNotice: S.preview }));
vi.mock("./actions", () => ({ sendClientNoticeAction: vi.fn() }));
vi.mock("../admin-parts", () => ({ kstDateTime: (iso: string) => `KST(${iso})` }));

const { ClientNoticeCard } = await import("./client-notice-card");
const draw = async () => renderToStaticMarkup(await ClientNoticeCard({ projectId: "p1" }));
const data = (o = {}) => ({ ok: true, data: { phoneMasked: "010-****-5678", text: "[나다움] 진행 소식\n확인: https://예시", blocked: null, last: null, ...o } });

/** FLOW-C3 고객 문자 알림 카드(AGY 1안) */
describe("FLOW-C3 고객 문자 알림 카드", () => {
  beforeEach(() => S.preview.mockReset());
  it("보낼 수 있으면: 초록 배지, 마스킹 번호, 문자 원문, 기본 미체크 확인과 꺼진 보내기 단추", async () => {
    S.preview.mockResolvedValue(data());
    const h = await draw();
    expect(S.preview).toHaveBeenCalledWith("p1");
    for (const t of ["고객에게 진행 소식 문자 보내기", "v3 진행 알림 동의 확인됨", "수신(마스킹): 010-****-5678", "[전송 전 확인]", 'name="projectId" value="p1"'])
      expect(h).toContain(t);
    expect(h).toContain("[나다움] 진행 소식\n확인:"); // 줄바꿈은 CSS pre-line 으로
    expect(h).not.toContain(" checked");
    expect(h).toMatch(/<button type="submit"[^>]* disabled=""[^>]*>고객에게 진행 문자 보내기 \(수동 1회\)/);
    expect(h).not.toContain("마지막 발송");
  });
  it("막혀 있으면: 빨간 배지와 사유(alert), 체크·단추 없음", async () => {
    S.preview.mockResolvedValue(data({ blocked: "30분 안에 이미 보냈습니다. 잠시 후 다시 보내 주세요." }));
    const h = await draw();
    expect(h).toContain("발송 차단 (조건 미충족)");
    expect(h).toMatch(/role="alert"><strong>발송할 수 없습니다.<\/strong> 30분 안에 이미 보냈습니다/);
    expect(h).not.toContain("<form");
    expect(h).not.toContain("[전송 전 확인]");
  });
  it("마지막 발송 시각과 상태를 한국어로", async () => {
    S.preview.mockResolvedValue(data({ last: { status: "failed", at: "2026-12-12T01:00:00Z" } }));
    expect(await draw()).toContain("마지막 발송: KST(2026-12-12T01:00:00Z) · 실패");
  });
  it("미리보기를 못 읽으면(권한 없음·오류) 카드를 그리지 않는다", async () => {
    S.preview.mockResolvedValue({ ok: false, code: "NOT_FOUND", message: "x" });
    expect(await ClientNoticeCard({ projectId: "p1" })).toBeNull();
  });
});
