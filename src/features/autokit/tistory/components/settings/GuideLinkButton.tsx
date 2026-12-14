"use client";

/** 이 사이트의 연동·사용 매뉴얼(/guide)을 팝업창으로 띄운다 — 설정 화면 옆에 두고 따라 할 수 있다. */
export function GuideLinkButton({ label }: { guideId: string; label: string }) {
  const openGuide = () => {
    window.open("/admin/autokit/tistory/guide", "platform-guide-popup", "width=720,height=860,scrollbars=yes,resizable=yes");
  };

  return (
    <button
      type="button"
      onClick={openGuide}
      className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
    >
      📄 {label}
    </button>
  );
}
