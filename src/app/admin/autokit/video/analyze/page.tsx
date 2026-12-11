import { Suspense } from "react";
import { AnalyzeStep } from "@/features/autokit/video/components/studio/AnalyzeStep";


export default function AnalyzePage() {
  return (
    <Suspense fallback={null}>
      <AnalyzeStep />
    </Suspense>
  );
}
