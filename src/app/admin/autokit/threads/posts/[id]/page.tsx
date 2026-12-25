import Link from "next/link";
import { notFound } from "next/navigation";
import { requireProgramAccess } from "@/features/autokit/shared/access";
import { getThreadsAccountForUser } from "@/features/autokit/threads/lib/threads/memberAccount";
import { isPublishStuck } from "@/features/autokit/shared/publishStatus";
import { createClient } from "@/features/autokit/shared/supabase";
import { StatusBadge } from "@/features/autokit/threads/components/posts/StatusBadge";
import { Button } from "@/features/autokit/threads/components/ui/Button";
import { deletePostAction, publishNowAction } from "@/features/autokit/threads/lib/actions/posts";
import { DeleteButton } from "@/features/autokit/threads/components/posts/DeleteButton";

export default async function PostDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireProgramAccess();
  const supabase = await createClient();

  const [{ data: post }, account] = await Promise.all([
    supabase.from("autokit_threads_posts").select("*").eq("id", id).eq("user_id", user.id).maybeSingle(),
    getThreadsAccountForUser(user.id),
  ]);

  if (!post) notFound();

  const needsAccountCheckpoint = /needs to complete a checkpoint/i.test(post.error_message ?? "");

  // 아직 올리는 중일 수 있는 "publishing"을 다시 올리면 중복 게시가 되므로, 오래 멈춘 것만 재시도를 허용한다.
  const publishStuck = isPublishStuck(post.status, post.updated_at);
  const isEditable =
    post.status === "draft" ||
    post.status === "scheduled" ||
    post.status === "failed" ||
    publishStuck;

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-neutral-900">게시글 결과</h1>
        <StatusBadge status={post.status} />
      </div>

      {post.status === "failed" && post.error_message && (
        <div className="mb-6 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-700">
          <p className="font-medium">게시 실패 사유</p>
          {needsAccountCheckpoint ? (
            <p className="mt-1">
              연결한 Threads 계정의 보안 확인이 필요합니다.{" "}
              <a href="https://www.threads.com/" target="_blank" rel="noopener noreferrer" className="underline">
                Threads 열기
              </a>
              {" 버튼을 눌러 게시 계정으로 로그인하고 보안 확인을 완료하세요. 그런 다음 이 글의 「지금 게시하기」를 다시 눌러 주세요."}
            </p>
          ) : (
            <p className="mt-1">{post.error_message}</p>
          )}
        </div>
      )}

      {post.status === "published" && post.threads_permalink && (
        <div className="mb-6 rounded-lg border border-green-300 bg-green-50 p-4 text-sm text-green-800">
          <p className="font-medium">Threads에 게시되었습니다.</p>
          <a
            href={post.threads_permalink}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 block underline"
          >
            {post.threads_permalink}
          </a>
        </div>
      )}

      {post.status === "publishing" && (
        <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          {publishStuck
            ? "게시 결과를 확인하지 못했습니다. Threads에 실제로 올라갔는지 먼저 확인한 뒤 다시 게시해 주세요."
            : "Threads에 게시하는 중입니다. 잠시 후 새로고침해서 확인해 주세요."}
        </div>
      )}

      {post.status === "scheduled" && post.scheduled_at && (
        <div className="mb-6 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800">
          예약 게시 시각: {new Date(post.scheduled_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}
        </div>
      )}

      {/* 완성된 게시글 + 이미지 미리보기 (실제 Threads에 보이는 모습과 유사하게) */}
      <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
        {((post.image_url as string | null) ?? "").split(",").filter(Boolean).map((url, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={url} src={url} alt={`게시글 이미지 ${i + 1}`} className="max-h-[420px] w-full object-cover" />
        ))}
        <div className="p-5">
          <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-neutral-900">
            {post.content}
          </p>
          {post.video_filename && (
            <span className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-neutral-100 px-2.5 py-1 text-xs font-medium text-neutral-700">
              🎬 동영상 첨부: {post.video_filename}
            </span>
          )}
          <p className="mt-3 text-xs text-neutral-400">
            {new Date(post.created_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}
          </p>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-neutral-200 pt-6">
        {isEditable && (
          <Link href={`/admin/autokit/threads/posts/${post.id}/edit`}>
            <Button type="button" variant="secondary">
              수정하기
            </Button>
          </Link>
        )}
        {isEditable && post.status !== "scheduled" && (
          <form action={publishNowAction}>
            <input type="hidden" name="postId" value={post.id} />
            <Button type="submit" disabled={!account}>
              지금 게시하기
            </Button>
          </form>
        )}
        <form action={deletePostAction}>
          <input type="hidden" name="postId" value={post.id} />
          <DeleteButton variant="solid" />
        </form>
      </div>

      {isEditable && post.status !== "scheduled" && !account && (
        <p className="mt-2 text-xs text-red-600">
          Threads 계정이 연결되어 있지 않아 즉시 게시할 수 없습니다. 계정 연결 후 이용해주세요.
        </p>
      )}
    </div>
  );
}
