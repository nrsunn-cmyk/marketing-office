import { expect, it, vi } from "vitest";
import { deleteManagedThreadsImage } from "./deleteManagedImage";

it("저장소 오류가 나면 재시도하고, 이미 삭제된 파일은 완료 기록만 복구한다", async () => {
  let exists = true;
  const steps = {
    begin: vi.fn().mockResolvedValue("deleting"),
    finish: vi.fn(async () => !exists),
    remove: vi.fn(async () => { exists = false; }),
  };
  steps.remove.mockRejectedValueOnce(new Error("방화벽으로 저장소에 접속하지 못했습니다."));
  expect(await deleteManagedThreadsImage(steps)).toBe("retry");
  expect(await deleteManagedThreadsImage(steps)).toBe("deleted");
  expect(await deleteManagedThreadsImage(steps)).toBe("deleted");
  expect(steps.remove).toHaveBeenCalledTimes(2);
});

it("참조 재확인 실패 때는 저장소를 호출하지 않는다", async () => {
  const steps = {
    begin: vi.fn().mockResolvedValue("blocked"),
    finish: vi.fn(),
    remove: vi.fn(),
  };
  expect(await deleteManagedThreadsImage(steps)).toBe("blocked");
  expect(steps.remove).not.toHaveBeenCalled();
  expect(steps.finish).not.toHaveBeenCalled();
});
