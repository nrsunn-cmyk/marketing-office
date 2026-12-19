export type DeleteImageResult = "deleted" | "blocked" | "retry";

/** DB 잠금은 저장소 호출 전 확정된다. 실패하면 삭제 예정 상태에서 다시 시도한다. */
export async function deleteManagedThreadsImage(steps: {
  begin: () => Promise<string>;
  finish: () => Promise<boolean>;
  remove: () => Promise<void>;
}): Promise<DeleteImageResult> {
  const state = await steps.begin();
  if (state === "deleted") return "deleted";
  if (state !== "deleting") return "blocked";
  // 저장소 삭제는 성공했지만 응답이나 완료 기록을 잃은 경우를 복구한다.
  if (await steps.finish()) return "deleted";
  try {
    await steps.remove();
  } catch {
    return "retry";
  }
  return await steps.finish() ? "deleted" : "retry";
}
