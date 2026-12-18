import { Suspense } from "react";
import { connection } from "next/server";
import AudioAnalyzerApp from "@/features/autokit/audio/components/studio/AudioAnalyzerApp";
import { createSupabaseServerClient } from "@/server/supabase/server";

export default function AudioPage() {
  return <Suspense fallback={<p role="status">음악 분석을 준비하는 중…</p>}><AudioStudio /></Suspense>;
}

async function AudioStudio() {
  await connection();
  const { data } = await (await createSupabaseServerClient()).auth.getUser();
  return <AudioAnalyzerApp initialUserEmail={data.user?.email ?? null} />;
}
