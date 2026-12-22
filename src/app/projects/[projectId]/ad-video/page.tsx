import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { listAssets } from "@/features/assets/server";
import { getProject } from "@/features/projects/server";
import { AppNav } from "../../../_components/app-nav";
import { AssetsPanel } from "../../../_components/assets-panel";
import ui from "../../../ui.module.css";
import { adVideoDatabase } from "./database";
import { CreateForm, StageForm } from "./stage-form";
import { PptxForm } from "./pptx-form";
import { isComplete, stages, stateNames } from "./model";
import styles from "./video.module.css";

export const metadata = { title: "광고 영상 제작 · 마케팅 업무실" };
type Props = {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ video?: string; stage?: string; version?: string }>;
};

export default function AdVideoPage(props: Props) {
  return <>
    <AppNav />
    <main className={`${ui.page} ${styles.page}`}>
      <Suspense fallback={<p role="status">광고 영상 정보를 불러오는 중…</p>}>
        <VideoWorkspace {...props} />
      </Suspense>
    </main>
  </>;
}

async function VideoWorkspace({ params, searchParams }: Props) {
  const [{ projectId }, query] = await Promise.all([params, searchParams]);
  if (!z.uuid().safeParse(projectId).success) notFound();
  const project = await getProject(projectId);
  if (!project) notFound();
  const db = await adVideoDatabase();
  const videos = await db.from("ad_video_projects").select("id,title")
    .eq("project_id", project.id).eq("status", "active").order("title");
  const path = `/projects/${projectId}/ad-video`;
  if (videos.error) return <p role="alert">광고 영상 저장소를 열 수 없습니다. <Link href={`/projects/${projectId}`}>프로젝트로 돌아가기</Link></p>;
  const video = query.video ? videos.data.find(item => item.id === query.video) : videos.data[0];
  if (query.video && !video) notFound();
  return <>
    <Link href={`/projects/${projectId}`}>← {project.title}</Link>
    <h1 className={ui.title}>광고 영상 제작</h1>
    <div className={styles.projectList}>
      {videos.data.map(item => <Link key={item.id} href={`${path}?video=${item.id}`} aria-current={item.id === video?.id ? "page" : undefined}>{item.title}</Link>)}
    </div>
    <details open={!video}><summary>새 광고 영상</summary><CreateForm projectId={projectId} /></details>
    {video && <VideoStages projectId={projectId} path={path} videoId={video.id} query={query} />}
  </>;
}

async function VideoStages({ projectId, path, videoId, query }: {
  projectId: string; path: string; videoId: string; query: Awaited<Props["searchParams"]>;
}) {
  const db = await adVideoDatabase();
  const progress = await db.from("ad_video_progress").select("stage,state,latest_version_no,reviewed_at")
    .eq("ad_video_id", videoId).order("stage");
  if (progress.error) return <p role="alert">진행 상태를 불러오지 못했습니다.</p>;
  const requested = Number(query.stage);
  const stage = Number.isInteger(requested) && stages[requested] ? requested : (progress.data.find(item => !isComplete(item.state))?.stage ?? 5);
  const current = progress.data.find(item => item.stage === stage);
  const [versions, plan, assets] = await Promise.all([
    db.from("ad_video_stage_versions").select("id,ad_video_id,stage,version_no,kind,payload")
      .eq("ad_video_id", videoId).eq("stage", stage).order("version_no", { ascending: false }),
    db.from("ad_video_stage_versions").select("payload").eq("ad_video_id", videoId)
      .eq("stage", 1).order("version_no", { ascending: false }).limit(1).maybeSingle(),
    listAssets({ projectId }),
  ]);
  if (versions.error || plan.error) return <p role="alert">저장판을 불러오지 못했습니다.</p>;
  const latest = versions.data[0];
  const selected = versions.data.find(v => v.version_no === Number(query.version)) ?? latest;
  const stageLink = (index: number) => `${path}?video=${videoId}&stage=${index}`;
  const locked = progress.data.some(item => item.stage < stage && !isComplete(item.state));
  const pptxId = latest?.payload && typeof latest.payload === "object" && !Array.isArray(latest.payload)
    ? latest.payload.pptx_asset_id : null;
  const canDownload = stage === 5 && progress.data.length === stages.length && progress.data.every(item => isComplete(item.state))
    && current?.state === "approved" && typeof pptxId === "string" && z.uuid().safeParse(pptxId).success;
  return <>
    <nav aria-label="광고 영상 제작 단계" className={styles.steps}>
      {stages.map((step, index) => <Link key={step.title} href={stageLink(index)} aria-current={index === stage ? "step" : undefined}>
        <span>{index}. {step.title}</span>
        <small>{stateNames[progress.data.find(item => item.stage === index)?.state ?? "empty"]}</small>
      </Link>)}
    </nav>
    <section className={styles.panel}>
      <h2>{stages[stage].title}</h2>
      {current?.reviewed_at && <p>최근 검토 <time dateTime={current.reviewed_at}>{new Intl.DateTimeFormat("ko-KR", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Seoul" }).format(new Date(current.reviewed_at))}</time></p>}
      {versions.data.length > 0 && <details><summary>저장판 기록</summary><ul>
        {versions.data.map(v => <li key={v.id}><Link href={`${stageLink(stage)}&version=${v.version_no}`}>{v.version_no}판{v.id === latest.id ? " · 최신" : ""}</Link></li>)}
      </ul></details>}
      {stage === 5 && !locked && <PptxForm projectId={projectId} videoId={videoId}
        images={assets.filter(asset => asset.upload_status === "stored" && asset.mime?.startsWith("image/"))
          .map(asset => ({ id: asset.id, name: asset.file_name ?? "이미지" }))} />}
      <StageForm key={`${videoId}-${stage}-${selected?.id}-${current?.state}`} projectId={projectId} videoId={videoId}
        stage={stage} latest={latest} selected={selected} plan={plan.data?.payload} locked={locked} assets={assets}
        reviewed={isComplete(current?.state) || current?.state === "stale" || current?.state === "needs_attention"} />
    </section>
    <AssetsPanel owner={{ projectId }} heading="광고 영상에 연결할 자료" />
    {canDownload && <Link href={`/assets/${pptxId}/download`} prefetch={false}>승인된 PPTX 내려받기</Link>}
    {stage < 5 && isComplete(current?.state) && <Link href={stageLink(stage + 1)}>다음 단계 →</Link>}
  </>;
}
