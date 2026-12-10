"use client";

import Image from "next/image";
import { useState } from "react";
import { CASE_CATEGORIES, type CaseCategory } from "@/features/showcase/contract";
import { ActionForm } from "../../_components/action-form";
import { SERVICE_OPTIONS } from "../../_components/nadaum-brand/brand-copy";
import { CATEGORY_CARD } from "../../_components/nadaum-brand/portfolio-data";
import styles from "../../ui.module.css";
import type { FormState } from "../../_components/form-state";
import type { UploadResult } from "./actions";
import w from "./works.module.css";

export type EditorCase = {
  id: string | null;
  revision: number;
  slug: string;
  projectId: string | null;
  category: CaseCategory;
  title: string;
  tagline: string;
  summary: string;
  industry: string | null;
  period: string | null;
  deliverables: string[];
  liveUrl: string | null;
  presetServices: string[];
  presetOther: string | null;
  coverKey: string | null;
  coverAlt: string | null;
  galleryKeys: { key: string; alt: string }[];
  /** 공개 중이면 고칠 수 없다(DB 규칙). 먼저 내리기 */
  locked: boolean;
};

const MAX_SIDE = 2400;

/** 연결할 수 있는 의뢰(관리자 「② 의뢰 진행」 프로젝트). 완료된 의뢰가 앞 */
export type ProjectOption = { id: string; label: string };

/**
 * 사진을 캔버스로 다시 그려 webp 로 저장한다: EXIF(촬영 위치·기기)가 빠지고 너무 큰 사진은 줄인다(Backend 인계: EXIF 제거는 화면 몫).
 * 브라우저가 webp 를 못 만들면 jpeg 로.
 */
async function reencode(file: File): Promise<File> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/webp", 0.86));
  const out = blob && blob.type === "image/webp" ? blob : await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.86));
  if (!out) throw new Error("encode");
  return new File([out], out.type === "image/webp" ? "image.webp" : "image.jpg", { type: out.type });
}

function Uploader({ caseId, upload, label, onDone }: { caseId: string; upload: (id: string, fd: FormData) => Promise<UploadResult>; label: string; onDone: (key: string) => void }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <span className={w.upload}>
      <label className={styles.secondaryButton}>
        {busy ? "올리는 중…" : label}
        <input
          type="file"
          accept="image/webp,image/jpeg,image/png"
          className={styles.srOnly}
          disabled={busy}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            setBusy(true);
            setMsg(null);
            try {
              const fd = new FormData();
              fd.set("file", await reencode(f));
              const r = await upload(caseId, fd);
              if (r.ok) onDone(r.key);
              else setMsg(r.message);
            } catch {
              setMsg("사진을 읽지 못했습니다. 다른 사진으로 시도해 주세요.");
            }
            setBusy(false);
          }}
        />
      </label>
      {msg && (
        <span className={styles.fieldError} role="alert">
          {msg}
        </span>
      )}
    </span>
  );
}

/** 「③ 결과물 공개」 오른쪽 편집 칸: 기본 입력 + 대표 사진(대체 글 필수) + 갤러리 최대 8장. 저장하면 판이 올라 예전 동의로는 공개할 수 없다 */
export function CaseEditor({
  value,
  imageBase,
  projects,
  save,
  upload,
}: {
  value: EditorCase;
  imageBase: string;
  projects: readonly ProjectOption[];
  save: (prev: FormState, fd: FormData) => Promise<FormState>;
  upload: (id: string, fd: FormData) => Promise<UploadResult>;
}) {
  const [cover, setCover] = useState<string | null>(value.coverKey);
  const [gallery, setGallery] = useState(value.galleryKeys);
  const url = (key: string) => imageBase + key.split("/").map(encodeURIComponent).join("/");
  const ro = value.locked;

  return (
    <ActionForm action={save} submitLabel={value.id ? "초안 저장" : "초안 만들기"} blocked={ro} blockedReasonId={ro ? "case-locked" : undefined}>
      {ro && (
        <p id="case-locked" className={styles.warnNotice}>
          공개 중인 사례는 고칠 수 없습니다. 먼저 「즉시 내리기」를 한 뒤 고쳐 주세요.
        </p>
      )}
      {value.id && <input type="hidden" name="id" value={value.id} />}
      <input type="hidden" name="revision" value={value.revision} />
      <fieldset className={w.fields} disabled={ro}>
        <label className={styles.field}>
          연결할 의뢰(고객 공개 동의는 이 의뢰의 고객에게 갑니다)
          <select name="project_id" defaultValue={value.projectId ?? ""}>
            <option value="">의뢰 연결 안 함(동의 요청 불가)</option>
            {value.projectId && !projects.some((o) => o.id === value.projectId) && <option value={value.projectId}>지금 연결된 의뢰</option>}
            {projects.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          주소 이름(slug) — /works/<b>…</b>
          <input name="slug" defaultValue={value.slug} required pattern="[a-z0-9][a-z0-9-]{1,58}[a-z0-9]" placeholder="예: acme-homepage" />
        </label>
        <label className={styles.field}>
          분야
          <select name="category" defaultValue={value.category}>
            {CASE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_CARD[c].label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          제목(80자)
          <input name="title" defaultValue={value.title} required maxLength={80} />
        </label>
        <label className={styles.field}>
          한 줄 소개(120자)
          <input name="tagline" defaultValue={value.tagline} required maxLength={120} />
        </label>
        <label className={styles.field}>
          작업 요약·제작 포인트(2000자)
          <textarea name="summary" defaultValue={value.summary} required maxLength={2000} rows={5} />
        </label>
        <label className={styles.field}>
          업종(40자, 동의 범위에 업종이 있을 때만 공개)
          <input name="industry" defaultValue={value.industry ?? ""} maxLength={40} />
        </label>
        <label className={styles.field}>
          제작 기간(40자)
          <input name="period" defaultValue={value.period ?? ""} maxLength={40} placeholder="예: 3주" />
        </label>
        <label className={styles.field}>
          납품 항목(한 줄에 하나, 10개까지)
          <textarea name="deliverables" defaultValue={value.deliverables.join("\n")} rows={3} />
        </label>
        <label className={styles.field}>
          실제 운영 주소(https://, 동의 범위에 주소가 있을 때만 공개)
          <input name="live_url" type="url" defaultValue={value.liveUrl ?? ""} placeholder="https://" />
        </label>
        <fieldset className={w.fields}>
          <legend>&apos;이 작업처럼 의뢰하기&apos;를 누르면 상담 폼에 미리 고를 서비스</legend>
          <div className={w.checks}>
            {SERVICE_OPTIONS.map((o) => (
              <label key={o} className={w.check}>
                <input type="checkbox" name="preset_services" value={o} defaultChecked={value.presetServices.includes(o)} />
                {o}
              </label>
            ))}
          </div>
          <label className={styles.field}>
            &apos;기타&apos; 칸에 미리 적을 글(선택)
            <input name="preset_other" defaultValue={value.presetOther ?? ""} maxLength={60} />
          </label>
        </fieldset>

        <fieldset className={w.fields}>
          <legend>대표 사진(16:9, 필수)과 갤러리(16:10, 8장까지). 공개 버킷이라 민감한 사진은 올리지 마세요</legend>
          {!value.id ? (
            <p className={styles.muted}>사진은 초안을 먼저 만든 뒤 올릴 수 있습니다.</p>
          ) : (
            <>
              {cover && <Image src={url(cover)} alt="" width={720} height={450} unoptimized className={w.thumb} />}
              {cover && <input type="hidden" name="cover_key" value={cover} />}
              <label className={styles.field}>
                대표 사진 대체 글(필수, 200자)
                <input name="cover_alt" defaultValue={value.coverAlt ?? ""} maxLength={200} />
              </label>
              {!ro && <Uploader caseId={value.id} upload={upload} label={cover ? "대표 사진 바꾸기" : "대표 사진 올리기"} onDone={setCover} />}
              <ul className={w.gallery}>
                {gallery.map((g, i) => (
                  <li key={g.key}>
                    <Image src={url(g.key)} alt="" width={720} height={450} unoptimized className={w.thumb} />
                    <input type="hidden" name="gallery_key" value={g.key} />
                    <label className={styles.field}>
                      대체 글(필수)
                      <input name="gallery_alt" defaultValue={g.alt} required maxLength={200} />
                    </label>
                    {!ro && (
                      <button type="button" className={styles.linkButton} onClick={() => setGallery((cur) => cur.filter((_, j) => j !== i))}>
                        빼기
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {!ro && gallery.length < 8 && <Uploader caseId={value.id} upload={upload} label="갤러리 사진 더하기" onDone={(key) => setGallery((cur) => [...cur, { key, alt: "" }])} />}
              <p className={styles.muted}>올린 사진은 「초안 저장」을 눌러야 사례에 붙습니다.</p>
            </>
          )}
        </fieldset>
      </fieldset>
    </ActionForm>
  );
}
