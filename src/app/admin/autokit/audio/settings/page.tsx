import Link from "next/link";
import AudioApiKeySettings from "@/features/autokit/audio/components/settings/ApiKeyModal";

export default function AudioSettingsPage() {
  return (
    <div className="space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">API키등록·플랫폼연동</h2>
        <Link href="/admin/autokit/audio" className="text-sm font-semibold underline">분석 화면으로 돌아가기</Link>
      </div>
      <AudioApiKeySettings />
    </div>
  );
}
