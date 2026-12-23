const DISCARD_URL = "/admin/autokit/audio/api/upload/discard";

/**
 * 올린 음원은 분석 서버가 지우지만, 요청이 닿지 않거나 서버가 도중에 끊기면 남는다.
 * 분석이 성공하기 전에 실패하거나 창을 떠나면 화면이 직접 삭제를 요청한다(이미 지워졌어도 문제없다).
 */
export function guardUploadedAudio(file: { name: string; uri: string }) {
  const release = () => window.removeEventListener("pagehide", discard);
  function discard() {
    release();
    void fetch(DISCARD_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileName: file.name, fileUri: file.uri }),
      keepalive: true, // 창이 닫혀도 요청을 끝까지 보낸다
    }).catch(() => {});
  }
  window.addEventListener("pagehide", discard);
  return { discard, release };
}
