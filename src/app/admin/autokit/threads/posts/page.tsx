import Link from "next/link";
import { requireProgramAccess } from "@/features/autokit/shared/access";
import { createClient } from "@/features/autokit/shared/supabase";
import { Button } from "@/features/autokit/threads/components/ui/Button";
import { StatusBadge } from "@/features/autokit/threads/components/posts/StatusBadge";
import { DeleteButton } from "@/features/autokit/threads/components/posts/DeleteButton";
import { POST_STATUS_LABELS, type PostStatus } from "@/features/autokit/threads/types/post";
import { deletePostAction } from "@/features/autokit/threads/lib/actions/posts";
import { schedulerState as getSchedulerState } from "@/features/autokit/shared/scheduler";
import { SchedulePublishingControl } from "@/features/autokit/threads/components/posts/SchedulePublishingControl";
import { ManagedImageDeleteForm } from "@/features/autokit/threads/components/posts/ManagedImageDeleteForm";
import { THREADS_IMAGE_BUCKET } from "@/features/autokit/threads/lib/managedImages";

const FILTERS: Array<{ value: PostStatus | "all"; label: string }> = [
  { value: "all", label: "전체" },
  { value: "draft", label: POST_STATUS_LABELS.draft },
  { value: "scheduled", label: POST_STATUS_LABELS.scheduled },
  { value: "published", label: POST_STATUS_LABELS.published },
  { value: "failed", label: POST_STATUS_LABELS.failed },
];

const VALID_STATUSES: readonly PostStatus[] = ["draft", "scheduled", "publishing", "published", "failed"];

function isPostStatus(value: string): value is PostStatus {
  return (VALID_STATUSES as readonly string[]).includes(value);
}

export default async function PostsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; imagePage?: string }>;
}) {
  const user = await requireProgramAccess();
  const supabase = await createClient();
  const { status, imagePage } = await searchParams;
  const requestedPage = Number(imagePage);
  const pageSize = 25;
  const canUsePage = Number.isInteger(requestedPage) && requestedPage >= 1 && (requestedPage - 1) * pageSize <= 2_147_483_647;
  const page = canUsePage ? requestedPage : 1;
  const imagePageHref = (nextPage: number) => {
    const params = new URLSearchParams({ imagePage: String(nextPage) });
    if (status) params.set("status", status);
    return "/admin/autokit/threads/posts?" + params.toString() + "#unused-images";
  };

  let query = supabase
    .from("autokit_threads_posts")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (status && status !== "all" && isPostStatus(status)) {
    query = query.eq("status", status);
  }

  const [{ data: posts }, schedulerState, images] = await Promise.all([
    query,
    getSchedulerState("threads", user.id),
    supabase.rpc("autokit_threads_images_for_cleanup", { p_offset: (page - 1) * pageSize }),
  ]);
  const cleanupImages = Array.isArray(images.data) ? images.data as Array<{ path: string; retry: boolean }> : [];

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-neutral-900">게시글 관리</h1>
        <Link href="/admin/autokit/threads/posts/new">
          <Button>새 게시글 작성</Button>
        </Link>
      </div>

      {/* 예약 발행 상태·전체 일시정지/재개(v1.19) — 지침 docs/SCHEDULER_POLICY.md */}
      <SchedulePublishingControl initial={schedulerState} />

      <details id="unused-images" open={imagePage !== undefined || undefined} className="my-4 rounded border border-neutral-200 p-3">
        <summary className="cursor-pointer font-medium">사용하지 않는 이미지 정리</summary>
        <p className="my-2 text-sm">이전 파일과 게시에 사용한 파일은 보존합니다. 새로 올린 파일은 업로드 가능 시간이 지난 뒤 확인할 수 있으며 삭제하면 되돌릴 수 없습니다.</p>
        {images.error && <p role="alert" className="text-sm">이미지 목록을 확인하지 못했습니다.</p>}
        {!images.error && cleanupImages.length === 0 && <p className="text-sm">정리할 수 있는 이미지가 없습니다.</p>}
        {cleanupImages.slice(0, pageSize).map((image) => (
          <ManagedImageDeleteForm key={image.path} path={image.path}
            label={image.path.split("/").at(-1)!}
            url={supabase.storage.from(THREADS_IMAGE_BUCKET).getPublicUrl(image.path).data.publicUrl}
            retry={image.retry} />
        ))}
        <div className="flex gap-3 text-sm">
          {page > 1 && <Link href={imagePageHref(page - 1)} className="underline">이전 이미지</Link>}
          {cleanupImages.length > pageSize && <Link href={imagePageHref(page + 1)} className="underline">다음 이미지</Link>}
        </div>
      </details>

      <div className="mb-4 flex flex-wrap gap-2">
        {FILTERS.map((filter) => (
          <Link
            key={filter.value}
            href={filter.value === "all" ? "/admin/autokit/threads/posts" : `/admin/autokit/threads/posts?status=${filter.value}`}
            className={`rounded-full px-3 py-1.5 text-xs font-medium ${
              (status ?? "all") === filter.value
                ? "bg-neutral-900 text-white"
                : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
            }`}
          >
            {filter.label}
          </Link>
        ))}
      </div>

      <div className="rounded-lg border border-neutral-200 bg-white">
        {!posts || posts.length === 0 ? (
          <p className="p-6 text-sm text-neutral-500">게시글이 없습니다.</p>
        ) : (
          <ul className="divide-y divide-neutral-100">
            {posts.map((post) => (
              <li key={post.id} className="flex items-center gap-2 p-4 hover:bg-neutral-50">
                <Link href={`/admin/autokit/threads/posts/${post.id}`} className="flex min-w-0 flex-1 items-center gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-neutral-900">{post.content}</p>
                    <p className="mt-1 flex items-center gap-2 text-xs text-neutral-500">
                      <span>
                        {post.status === "scheduled" && post.scheduled_at
                          ? `예약: ${new Date(post.scheduled_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}`
                          : new Date(post.created_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}
                      </span>
                      {post.video_filename && (
                        <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-neutral-600">
                          🎬 {post.video_filename}
                        </span>
                      )}
                    </p>
                  </div>
                  <StatusBadge status={post.status} />
                </Link>
                <form action={deletePostAction}>
                  <input type="hidden" name="postId" value={post.id} />
                  <DeleteButton className="flex-shrink-0" />
                </form>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
