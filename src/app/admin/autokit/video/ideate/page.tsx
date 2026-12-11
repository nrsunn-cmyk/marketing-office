import { Suspense } from "react";
import { IdeateStep } from "@/features/autokit/video/components/studio/IdeaSteps";


export default function IdeatePage() {
  return (
    <Suspense fallback={null}>
      <IdeateStep />
    </Suspense>
  );
}
