import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { requireWorkspace } from "@/server/auth/session";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { getTaskDetail } from "@/features/tasks/server";
import { listProjects } from "@/features/projects/server";
import { TASK_STATUS_LABELS } from "@/domain/state/labels";
import { AppNav } from "../../../_components/app-nav";
import { requireAdminOr404 } from "../../admin-parts";
import { ProductionBriefArea } from "../../../tasks/[taskId]/production-brief-section";
import { WebCopyArea } from "../../../tasks/[taskId]/web-copy-section";
import { DesignAssetArea } from "../../../tasks/[taskId]/design-assets-section";
import { VideoPlanArea } from "../../../tasks/[taskId]/video-plan-section";
import { PptDeckArea } from "../../../tasks/[taskId]/ppt-deck-section";
import { QaChecklistArea } from "../../../tasks/[taskId]/qa-checklist-section";
import { DeliveryBundleArea } from "../../../tasks/[taskId]/delivery-bundle-section";
import { StrategySection } from "../../../tasks/[taskId]/strategy-section";
import { FunnelSection } from "../../../tasks/[taskId]/funnel-section";
import ui from "../../../ui.module.css";
import s from "../../studio.module.css";

const modes = {
  ad: ["광고 영상 제작", "프로젝트를 선택해 광고 영상을 제작하세요."],
  home: ["홈페이지 제작", "제작 기준과 페이지 문구를 편집하고 디자인 자료를 연결하세요. 문서를 저장해도 사이트가 게시되지는 않습니다."],
  content: ["콘텐츠 제작", "전략과 제작 자료를 확인하고 승인된 전략에서 채널별 초안을 만드세요."],
  video: ["영상 제작", "영상 구성을 편집하고 작업 파일을 관리하세요."],
  deck: ["PPT 제작", "발표 자료의 구성과 템플릿을 편집하세요."],
  detail: ["상세페이지 제작", "프로젝트 자료와 제작 지시문을 확인하세요."],
  execution: ["게시·성과", "프로젝트별 실행 일정과 결과를 확인하세요."],
};
type Props = { params: Promise<{mode:string}>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export default function Studio(props: Props) {
  return <><AppNav adminConsole /><main className={ui.page}>
    <Suspense fallback={<p role="status">작업 자료를 불러오는 중…</p>}><Workspace {...props} /></Suspense>
  </main></>;
}

async function Workspace({params,searchParams}: Props) {
  await requireAdminOr404();
  const {mode} = await params;
  if (!Object.hasOwn(modes, mode)) notFound();
  const [title, lead] = modes[mode as keyof typeof modes];
  const sp = await searchParams;
  if ((sp.project && !z.uuid().safeParse(sp.project).success) || (sp.task && !z.uuid().safeParse(sp.task).success)) notFound();
  const {workspace} = await requireWorkspace();
  const projects = (await listProjects()).filter(p => p.status !== "archived");
  if (mode === "ad") {
    if (sp.project) {
      const selected = projects.find(project => project.id === sp.project);
      if (!selected) notFound();
      redirect(`/projects/${selected.id}/ad-video`);
    }
    return <div className={s.context}>
      <h1 className={ui.title}>{title}</h1>
      {projects.length ? <form action="/admin/studio/ad" className={ui.row}>
        <label htmlFor="ad-video-project">프로젝트</label>
        <select id="ad-video-project" name="project" required defaultValue="">
          <option value="" disabled>프로젝트 선택</option>
          {projects.map(project => <option key={project.id} value={project.id}>{project.title}</option>)}
        </select>
        <button className={ui.secondaryButton}>열기</button>
      </form> : <p>진행 중인 프로젝트가 없습니다.</p>}
    </div>;
  }
  const db = await createSupabaseServerClient();
  const {data, error} = await db.from("tasks").select("id,project_id,status,created_at")
    .eq("workspace_id", workspace.id).eq("type","strategy").order("created_at", {ascending:false});
  if (error) throw new Error("작업 목록을 불러오지 못했습니다.");
  const tasks = data.filter(t => projects.some(p => p.id === t.project_id));
  const requested = tasks.find(t => t.id === sp.task);
  if (sp.task && !requested) {
    const source = await getTaskDetail(String(sp.task));
    if (!source || (sp.project && source.project.id !== sp.project)) notFound();
    redirect(`/admin/studio/${mode}?project=${source.project.id}`);
  }
  const projectRoute = mode === "detail" ? "detail-page" : mode === "execution" ? "execution" : null;
  const projectOnly = projectRoute !== null;
  const id = sp.project ?? requested?.project_id ?? (!projectOnly && tasks.find(t => t.status !== "cancelled")?.project_id || projects[0]?.id);
  const project = projects.find(p => p.id === id);
  if (sp.project && !project || requested && requested.project_id !== id) notFound();
  if (project && projectRoute) redirect(`/projects/${id}/${projectRoute}`);
  const options = tasks.filter(t => t.project_id === id);
  const task = requested ?? options.find(t => t.status !== "cancelled") ?? options[0];
  if (project && (!sp.project || (task && sp.task !== task.id))) {
    const canonical = new URLSearchParams({project: project.id});
    if (task) canonical.set("task", task.id);
    if (typeof sp.brief === "string" && z.uuid().safeParse(sp.brief).success) canonical.set("brief", sp.brief);
    redirect(`/admin/studio/${mode}?${canonical}`);
  }
  const detail = task ? await getTaskDetail(task.id) : null;
  if (task && (!detail || detail.project.id !== id || detail.task.type !== "strategy")) notFound();
  const current = detail?.versions.find(v => v.id === detail.artifact?.current_draft_version_id) ?? null;
  return <>
    <div className={ui.header} id="task-jump">
      <div><h1 className={ui.title}>{title}</h1><p className={ui.muted}>{lead}</p></div>
      {task && <span className={ui.badge}>{TASK_STATUS_LABELS[task.status] ?? task.status}</span>}
    </div>
    {project ? <div className={s.context}>
      <form action={`/admin/studio/${mode}`} className={ui.row} key={project.id}>
        <label htmlFor="studio-project">현재 프로젝트</label>
        <select id="studio-project" name="project" defaultValue={id}>
          {projects.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
        </select>
        <button className={ui.secondaryButton}>프로젝트 열기</button>
      </form>
      {options.length > 1 && <nav aria-label="전략 작업" className={ui.row}>{options.map((t,i) =>
        <Link key={t.id} href={`?project=${id}&task=${t.id}`} aria-current={t.id === task?.id ? "page" : undefined}>
          전략 {options.length-i} · {t.created_at.slice(0,10)}{t.id === task?.id ? " (현재)" : ""}
        </Link>)}</nav>}
      <Link href={`/projects/${id}`}>프로젝트 정보</Link>
    </div> : <p>진행 중인 프로젝트가 없습니다. <Link href="/projects">프로젝트 등록</Link></p>}
    {project && !detail && <p>이 프로젝트에는 마케팅 전략 작업이 없습니다. <Link href={`/projects/${id}#tasks`}>프로젝트에서 작업 확인</Link></p>}
    {detail && <div key={detail.task.id} className={s.blocks} data-project={detail.project.id} data-task={detail.task.id}>
      {mode === "home" && <nav className={s.jumps} aria-label="홈페이지 작업 위치">
        <a href="#production-brief">기본 정보</a><a href="#web-copy">페이지 구성·문구</a>
        <a href="#design-assets">디자인 자료</a><a href="#qa-checklist">검수</a><a href="#delivery-bundle">결과·전달</a>
      </nav>}
      {mode === "content" && <>
        <StrategySection detail={detail} shown={current} isCurrent={!!current} timeZone={workspace.timezone} />
        <FunnelSection studio detail={detail} briefId={typeof sp.brief === "string" && z.uuid().safeParse(sp.brief).success ? sp.brief : null} />
      </>}
      {detail.client && <section className={s.context}>
        <div><h2 className={ui.subtitle}>고객 정보 · {detail.client.name}</h2>
          {detail.client.description && <p>{detail.client.description}</p>}</div>
        <Link href={`/clients/${detail.client.id}`}>고객 정보 확인</Link>
      </section>}
      <ProductionBriefArea detail={detail} focus={mode === "home" ? "web_copy" : mode === "video" ? "video_plan" : mode === "deck" ? "ppt_deck" : undefined} />
      {mode === "home" && <WebCopyArea detail={detail} />}
      {mode === "video" && <VideoPlanArea detail={detail} />}
      {mode === "deck" && <PptDeckArea detail={detail} />}
      <DesignAssetArea detail={detail} />
      <QaChecklistArea detail={detail} />
      <DeliveryBundleArea detail={detail} />
    </div>}
  </>;
}
