import { beforeEach, describe, expect, it, vi } from "vitest";

const S = vi.hoisted(() => ({ save: vi.fn(), updateTag: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("next/cache", () => ({ updateTag: S.updateTag, revalidatePath: S.revalidatePath }));
vi.mock("@/features/business-info/server", () => ({ BUSINESS_INFO_TAG: "business-info", saveBusinessInfo: S.save }));
const { saveBusinessInfoAction } = await import("./business-info-actions");
const form = (o: Record<string, string> = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ companyName: " 나다움 ", ceoName: "김대표", businessNumber: "1234567890", address: "서울", phone: "", email: "", revision: "3", ...o })) fd.set(k, v);
  return fd;
};

/** BUSINESS-INFO-ADMIN-01 저장 액션 */
describe("사업자 정보 저장 액션", () => {
  beforeEach(() => Object.values(S).forEach((f) => f.mockReset()));
  it("앞뒤 공백을 걷고 공개 체크를 넘기며, 성공하면 공개 캐시(business-info)를 지운다", async () => {
    S.save.mockResolvedValue({ ok: true, data: 4 });
    const r = await saveBusinessInfoAction({}, form({ published: "on" }));
    expect(S.save).toHaveBeenCalledWith({ companyName: "나다움", ceoName: "김대표", businessNumber: "1234567890", address: "서울", phone: "", email: "", published: true, revision: 3 });
    expect(S.updateTag).toHaveBeenCalledWith("business-info");
    expect(S.revalidatePath).toHaveBeenCalledWith("/admin/settings");
    expect(r).toEqual({ ok: true, message: "저장했습니다. 공개 홈·작업물·진행 조회·처리방침 바닥글에 바로 보입니다." });
  });
  it("공개를 끄면 안내가 다르다", async () => {
    S.save.mockResolvedValue({ ok: true, data: 4 });
    expect((await saveBusinessInfoAction({}, form())).message).toContain("공개를 켜기 전까지");
    expect(S.save.mock.calls[0]![0].published).toBe(false);
  });
  it("실패하면 서버 문구를 그대로, 캐시는 지우지 않는다", async () => {
    S.save.mockResolvedValue({ ok: false, code: "VALIDATION", message: "임시 사업자등록번호로는 공개할 수 없습니다." });
    expect(await saveBusinessInfoAction({}, form({ published: "on" }))).toEqual({ message: "임시 사업자등록번호로는 공개할 수 없습니다." });
    expect(S.updateTag).not.toHaveBeenCalled();
  });
});
