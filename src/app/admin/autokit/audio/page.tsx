import AudioAnalyzerApp from "@/features/autokit/audio/components/studio/AudioAnalyzerApp";
import { createSupabaseServerClient } from "@/server/supabase/server";

export default async function AudioPage() {
  const { data } = await (await createSupabaseServerClient()).auth.getUser();
  return <AudioAnalyzerApp initialUserEmail={data.user?.email ?? null} />;
}
