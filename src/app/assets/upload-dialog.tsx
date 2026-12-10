"use client";

import { useId, useRef, useState } from "react";
import { confirmSourceUploadAction, prepareSourceUploadAction } from "@/features/assets/actions";
import { SourceUploadForm } from "../_components/source-upload-form";
import styles from "../ui.module.css";
import { uploadOwnerOf } from "./library-model";
import s from "./assets.module.css";

type Option = { id: string; name: string };

/**
 * 자료실 「+ 자료 올리기」(Master 결정 msg_f79b3ce827be). 업로드 서버는 고객 또는 프로젝트를 꼭 받으므로
 * 창에서 올릴 곳을 먼저 고르고, 고른 뒤에만 기존 파일 올리기 폼(SourceUploadForm)을 보인다. 서버 계약은 그대로.
 */
export function UploadDialog({ clients, projects }: { clients: Option[]; projects: Option[] }) {
  const ref = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const [target, setTarget] = useState("");
  // 올리는 중이면 올릴 곳을 잠근다(QA O1: 바꾸면 폼이 새로 그려져 진행 표시가 사라지고 저장은 처음 대상에 된다)
  const [busy, setBusy] = useState(false);
  const busyId = useId();
  const titleId = useId();
  const selectId = useId();
  const helpId = useId();
  const owner = uploadOwnerOf(target);
  const none = clients.length === 0 && projects.length === 0;

  const close = () => ref.current?.close();
  // 다시 열면 올릴 곳을 비워 다른 곳에 잘못 올리지 않게 한다(관찰 O-a). 올리는 중이면 그 폼을 지우지 않는다
  const open = () => {
    if (!busy) setTarget("");
    ref.current?.showModal();
  };
  return (
    <>
      <button ref={openerRef} type="button" className={`${styles.button} ${s.cta}`} onClick={open}>
        + 자료 올리기
      </button>
      {/* 닫히면(Esc 포함) 여는 단추로 초점을 돌려준다 */}
      <dialog ref={ref} className={s.dialog} aria-labelledby={titleId} onClose={() => openerRef.current?.focus()}>
        <div className={s.dialogHead}>
          <h2 id={titleId} className={styles.subtitle}>
            자료 올리기
          </h2>
          <button type="button" className={`${styles.secondaryButton} ${s.touch}`} onClick={close}>
            닫기
          </button>
        </div>
        {none ? (
          <p className={styles.muted}>먼저 고객이나 프로젝트를 만들어 주세요. 자료는 고객이나 프로젝트에 묶어 보관합니다.</p>
        ) : (
          <>
            <div className={styles.field}>
              <label htmlFor={selectId}>올릴 곳</label>
              <select
                id={selectId}
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                disabled={busy}
                aria-describedby={busy ? `${helpId} ${busyId}` : helpId}
              >
                <option value="">고객이나 프로젝트를 고르세요</option>
                {clients.length > 0 && (
                  <optgroup label="고객 공통 자료">
                    {clients.map((c) => (
                      <option key={c.id} value={`client:${c.id}`}>
                        {c.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                {projects.length > 0 && (
                  <optgroup label="프로젝트 자료">
                    {projects.map((p) => (
                      <option key={p.id} value={`project:${p.id}`}>
                        {p.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              <span id={helpId} className={styles.muted}>
                한 파일 최대 50MB. 이미지, 음악, 영상, 문서, ZIP을 올릴 수 있습니다(SVG, 실행 파일 제외).
              </span>
              {busy && (
                <span id={busyId} className={styles.muted}>
                  파일을 올리는 동안에는 올릴 곳을 바꿀 수 없습니다. 끝나거나 취소하면 다시 고를 수 있습니다.
                </span>
              )}
            </div>
            {/* 대상을 바꾸면 폼을 새로 그려 이전 파일·단계가 남지 않게 한다 */}
            {owner ? (
              <SourceUploadForm key={target} owner={owner} onBusyChange={setBusy} actions={{ prepare: prepareSourceUploadAction, confirm: confirmSourceUploadAction }} />
            ) : (
              <p className={styles.muted} role="status">
                올릴 곳을 고르면 파일을 선택할 수 있습니다.
              </p>
            )}
          </>
        )}
      </dialog>
    </>
  );
}
