import { clsx } from "@/features/autokit/threads/lib/clsx";
import { POST_STATUS_LABELS, type PostStatus } from "@/features/autokit/threads/types/post";

const STATUS_CLASSES: Record<PostStatus, string> = {
  draft: "bg-neutral-800 text-neutral-300 border border-neutral-700",
  scheduled: "bg-blue-100 text-blue-900 border border-blue-300",
  publishing: "bg-amber-100 text-amber-900 border border-amber-300",
  published: "bg-emerald-100 text-emerald-900 border border-emerald-300",
  failed: "bg-red-100 text-red-900 border border-red-300",
};

export function StatusBadge({ status }: { status: PostStatus }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium",
        STATUS_CLASSES[status],
      )}
    >
      {POST_STATUS_LABELS[status]}
    </span>
  );
}
