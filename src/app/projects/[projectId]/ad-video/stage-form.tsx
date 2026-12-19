"use client";

import { useActionState, useState } from "react";
import type { AssetSummary } from "@/features/assets/server";
import type { Json } from "@/server/supabase/database.types";
import type { Version } from "./database";
import { createVideo, updateStage } from "./actions";
import { stages } from "./model";
import styles from "./video.module.css";

export function CreateForm({ projectId }: { projectId: string }) {
  const [message, action, pending] = useActionState(createVideo.bind(null, projectId), "");
  return <form action={action} className={styles.form}>
    <label>광고 영상 제목 <input name="title" required maxLength={200} /></label>
    <button disabled={pending}>만들기</button>
    {message && <p role="status">{message}</p>}
  </form>;
}

function object(value: Json | undefined) {
  return value != null && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function scenes(value: Json | undefined) {
  const list = object(value).scenes;
  return Array.isArray(list) ? list.map(object).filter(scene => typeof scene.scene_no === "number") : [];
}

export function StageForm({ projectId, videoId, stage, latest, selected, plan, locked, assets, reviewed }: {
  projectId: string; videoId: string; stage: number; latest?: Version; selected?: Version;
  plan?: Json; locked: boolean; assets: AssetSummary[]; reviewed: boolean;
}) {
  const [message, action, pending] = useActionState(
    updateStage.bind(null, projectId, videoId, stage, latest?.version_no ?? 0, latest?.id ?? null), "",
  );
  const payload = object(selected?.payload);
  const existingScenes = scenes(selected?.payload);
  const planScenes = scenes(plan);
  const showSceneInput = stage === 1 || ((stage === 3 || stage === 4) && planScenes.length === 0);
  const [numbers, setNumbers] = useState((existingScenes.length ? existingScenes.map(s => s.scene_no) : [1]).join(", "));
  const available = assets.filter(asset => asset.kind === "file" && asset.upload_status === "stored");
  const references = Array.isArray(payload.references) ? payload.references.map(object).map(ref => String(ref.asset_id ?? "")) : [];
  const sceneNumbers = showSceneInput ? numbers.split(",").map(s => s.trim()).filter(Boolean)
    : [...new Set([...planScenes, ...existingScenes].map(s => String(s.scene_no)))];
  const isLatest = !selected || selected.id === latest?.id;
  const canReview = isLatest && latest != null && !reviewed && latest.kind !== "skip" && !locked;
  const [checked, setChecked] = useState<string[]>([]);
  return <>
    {locked && <p>앞 단계를 승인하거나 생략하면 이 단계를 진행할 수 있습니다. 준비한 작업은 가져온 판으로 저장할 수 있습니다.</p>}
    {!isLatest && <p role="status">이전 {selected?.version_no}판을 보고 있습니다. 저장하면 새 작업판이 만들어집니다.</p>}
    <form action={action} className={styles.form}>
      <label>작업 내용 <textarea name="notes" maxLength={8000} rows={5} defaultValue={String(payload.notes ?? payload.reason ?? "")} /></label>
      {(stage === 0 || stage === 2) && available.length > 0 && <fieldset>
        <legend>참고 자료</legend>
        {available.map(asset => <label key={asset.id} className={styles.check}>
          <input name="reference" type="checkbox" value={asset.id} defaultChecked={references.includes(asset.id)} /> {asset.file_name}
        </label>)}
      </fieldset>}
      {showSceneInput && <label>씬 번호 <input value={numbers} onChange={event => setNumbers(event.target.value)} placeholder="1, 2, 3" /></label>}
      {stage >= 1 && stage <= 4 && stage !== 2 && sceneNumbers.map((number, index) => {
        const saved = existingScenes.find(scene => String(scene.scene_no) === number);
        const items = Array.isArray(saved?.items) ? saved.items.map(object) : [];
        return <div key={`${number}-${index}`}>
          <input type="hidden" name="scene" value={number} />
          {stage !== 1 && <fieldset><legend>씬 {number}</legend>
            <label>프롬프트 <textarea name={`prompt-${number}`} rows={2} defaultValue={String(items.find(item => item.type === "prompt")?.prompt ?? "")} /></label>
            <label>자료 파일 <select name={`asset-${number}`} defaultValue={String(items.find(item => item.type === "uploaded")?.asset_id ?? "")}>
              <option value="">파일 선택</option>
              {available.filter(a => a.mime?.startsWith(stage === 3 ? "image/" : "video/")).map(a => <option key={a.id} value={a.id}>{a.file_name}</option>)}
            </select></label>
          </fieldset>}
        </div>;
      })}
      {stage === 5 && <>
        <label>프로젝트 자료에 올린 제안서 <select name="pptx" defaultValue={String(payload.pptx_asset_id ?? "")}>
          <option value="">PPTX 파일 선택</option>
          {available.filter(a => a.file_name?.toLowerCase().endsWith(".pptx") && a.mime === "application/vnd.openxmlformats-officedocument.presentationml.presentation")
            .map(a => <option key={a.id} value={a.id}>{a.file_name}</option>)}
        </select></label>
        <p>사진을 칸에 꽉 채우면 가장자리가 잘릴 수 있습니다. 긴 글은 줄이거나 장을 나누고 최종 파일을 확인해 주세요.</p>
      </>}
      <div className={styles.buttons}>
        <button name="operation" value="draft" disabled={pending || locked}>임시 저장</button>
        <button name="operation" value="proposal" disabled={pending || locked}>승인할 판 저장</button>
        <button name="operation" value="imported" disabled={pending}>가져온 판으로 저장</button>
      </div>
    </form>
    {canReview && <form action={action} className={styles.form}>
      <fieldset><legend>{latest.version_no}판 승인 조건</legend>
        {Object.entries(stages[stage].checks).map(([key, label]) => <label key={key} className={styles.check}>
          <input name={key} type="checkbox" checked={checked.includes(key)}
            onChange={event => setChecked(event.target.checked ? [...checked, key] : checked.filter(item => item !== key))} /> {label}
        </label>)}
      </fieldset>
      <div className={styles.buttons}>
        <button name="operation" value="approve" disabled={pending || checked.length !== Object.keys(stages[stage].checks).length}>직접 승인</button>
        <button name="operation" value="changes" disabled={pending}>수정 요청</button>
      </div>
    </form>}
    {(stage === 0 || stage === 2) && !locked && <details><summary>이 단계 생략</summary>
      <form action={action} className={styles.form}>
        <label>생략 이유 <input name="reason" required maxLength={300} /></label>
        <button name="operation" value="skip" disabled={pending}>생략 기록</button>
      </form>
    </details>}
    {message && <p role="status">{message}</p>}
  </>;
}
