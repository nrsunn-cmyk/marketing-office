import { Suspense } from "react";
import { PromptsStep } from "@/features/autokit/video/components/studio/PromptsStep";


export default function PromptsPage() {
  return (
    <Suspense fallback={null}>
      <PromptsStep />
    </Suspense>
  );
}
