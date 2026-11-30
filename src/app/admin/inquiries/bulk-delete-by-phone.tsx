"use client";

import Link from "next/link";
import { useId, useRef, useState, useTransition, type FormEvent } from "react";
import { isPublicInquiryStatus, PUBLIC_INQUIRY_STATUS_LABELS } from "@/features/public-inquiries/contract";
import { useHydrated } from "../../_components/use-hydrated";
import styles from "../../ui.module.css";
import ad from "../admin.module.css";
import type { DeleteByPhoneResult, FindByPhoneResult } from "../batch1-actions";
import { INQ_DELETE_REASON_MAX } from "./inquiry-copy";

type Client = { id: string; name: string };
type Found = { phone: string; rows: Array<{ id: string; refCode: string; createdAt: string; status: string; companyName: string; convertedClient?: Client | null }> };
const convertedOf = (f: Found) => f.rows.flatMap((x) => (x.convertedClient ? [x.convertedClient] : []));

/** ADM-A2 업무실로 옮긴 고객 안내(QA-ADM-B3A2-01 O1, 주인님 결정: 자동 삭제하지 않고 알려 준다) */
export function ConvertedNote({ clients, after }: { clients: Client[]; after: boolean }) {
  if (clients.length === 0) return null;
  return (
    <div className={styles.warnNotice} role="note">
      <p>
        {after ? "지운 상담 가운데 " : "이 가운데 "}
        {clients.length}건은 업무실 고객으로 옮긴 상담입니다. 상담을 지워도 고객 설명에 복사된 담당자·연락처·요청 내용은 지워지지 않습니다. 삭제 요청이면 고객 화면에서 따로 지워 주세요.
      </p>
      <ul>
        {clients.map((c) => (
          <li key={c.id}>
            <Link href={`/clients/${c.id}`}>{c.name || "(이름 없음)"} 고객 보기</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

const KST = 9 * 60 * 60 * 1000;
const kst = (iso: string) => new Date(new Date(iso).getTime() + KST).toISOString().slice(0, 16).replace("T", " ");

/**
 * ADMIN-BATCH1-UI-01 삭제 요청 처리(ADM-F1): 전화번호로 그 사람의 공개 상담을 모두 찾고 → 목록·개수를 확인한 뒤 → 한 번에 영구 삭제.
 * - 서버는 화면이 본 id 목록과 지금 목록이 정확히 같을 때만 지운다. 다르면 아무것도 지우지 않고 「다시 찾기」를 안내한다.
 * - 전화번호는 주소창·서버 기록에 남기지 않는다(서버 동작에 직접 넘긴다).
 */
export function BulkDeleteByPhone({
  find,
  remove,
}: {
  find: (phone: string) => Promise<FindByPhoneResult>;
  remove: (input: { phone: string; ids: string[]; reason: string }) => Promise<DeleteByPhoneResult>;
}) {
  const hydrated = useHydrated();
  const [pending, start] = useTransition();
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [done, setDone] = useState<string[] | null>(null);
  const [doneClients, setDoneClients] = useState<Client[]>([]);
  const phoneRef = useRef<HTMLInputElement>(null);
  const uid = useId();

  function onFind(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const phone = String(new FormData(event.currentTarget).get("phone") ?? "");
    setError(null);
    setConflict(false);
    setDone(null);
    setDoneClients([]);
    start(async () => {
      const r = await find(phone);
      if (!r.ok) {
        setFound(null);
        setError(r.message);
      } else setFound({ phone, rows: r.rows });
    });
  }

  function onDelete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!found) return;
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "");
    setError(null);
    start(async () => {
      const r = await remove({ phone: found.phone, ids: found.rows.map((x) => x.id), reason });
      if (!r.ok) {
        setError(r.message);
        setConflict(r.conflict);
        return;
      }
      setDoneClients(convertedOf(found));
      setFound(null);
      setDone(r.refCodes);
      if (phoneRef.current) phoneRef.current.value = "";
    });
  }

  function cancel() {
    setFound(null);
    setError(null);
    setConflict(false);
    phoneRef.current?.focus();
  }

  return (
    <section className={styles.section} aria-labelledby={`${uid}-title`}>
      <h2 id={`${uid}-title`} className={styles.subtitle}>
        전화번호로 모두 삭제(삭제 요청 처리)
      </h2>
      <p className={styles.muted}>고객이 자기 상담 기록을 지워 달라고 하면, 전화번호로 그 사람의 상담을 모두 찾아 한 번에 지웁니다. 지운 상담은 되돌릴 수 없습니다.</p>
      <form onSubmit={onFind} className={ad.bulkFind} noValidate>
        <div className={styles.field}>
          <label htmlFor={`${uid}-phone`}>전화번호</label>
          <input ref={phoneRef} id={`${uid}-phone`} name="phone" type="tel" inputMode="tel" autoComplete="off" maxLength={40} placeholder="010-1234-5678" disabled={pending} />
        </div>
        <button type="submit" className={styles.secondaryButton} disabled={pending || !hydrated}>
          {pending && !found ? "찾는 중…" : "찾기"}
        </button>
      </form>

      {done && (
        <p className={styles.notice} role="status">
          상담 {done.length}건을 영구 삭제했습니다{done.length ? `(${done.join(", ")})` : ""}.
        </p>
      )}
      {done && <ConvertedNote clients={doneClients} after />}
      {error && (
        <p className={styles.error} role="alert">
          {error}
          {conflict && " 아래 「다시 찾기」를 눌러 주세요."}
        </p>
      )}

      {found &&
        (found.rows.length === 0 ? (
          <p className={styles.muted} role="status">
            이 전화번호로 접수된 상담이 없습니다.
          </p>
        ) : (
          <div className={ad.deleteConfirm} role="group" aria-labelledby={`${uid}-warn`}>
            <p id={`${uid}-warn`} className={ad.deleteWarn}>
              이 전화번호의 상담 {found.rows.length}건을 모두 영구 삭제합니다. 되돌릴 수 없습니다.
            </p>
            <ul className={ad.bulkList} aria-label="삭제할 상담">
              {found.rows.map((x) => (
                <li key={x.id}>
                  <strong>{x.refCode}</strong> · {x.companyName || "(회사명 없음)"} · {kst(x.createdAt)} · {isPublicInquiryStatus(x.status) ? PUBLIC_INQUIRY_STATUS_LABELS[x.status] : x.status}
                  {x.convertedClient ? " · 업무실 고객으로 옮김" : ""}
                </li>
              ))}
            </ul>
            <ConvertedNote clients={convertedOf(found)} after={false} />
            <form onSubmit={onDelete} className={ad.deleteForm} noValidate>
              <input type="text" name="reason" maxLength={INQ_DELETE_REASON_MAX} placeholder="삭제 사유(선택, 예: 본인 삭제 요청)" aria-label="삭제 사유" autoComplete="off" className={ad.deleteReason} disabled={pending} />
              <div className={ad.deleteActions}>
                {conflict ? (
                  <button
                    type="button"
                    className={ad.neutralButton}
                    disabled={pending}
                    onClick={() => {
                      setConflict(false);
                      setError(null);
                      start(async () => {
                        const r = await find(found.phone);
                        if (!r.ok) setError(r.message);
                        else setFound({ phone: found.phone, rows: r.rows });
                      });
                    }}
                  >
                    다시 찾기
                  </button>
                ) : (
                  <button type="submit" className={ad.dangerSolid} disabled={pending || !hydrated} aria-describedby={`${uid}-warn`}>
                    {pending ? "삭제 중…" : `${found.rows.length}건 영구 삭제`}
                  </button>
                )}
                <button type="button" className={ad.neutralButton} onClick={cancel} disabled={pending}>
                  취소
                </button>
              </div>
            </form>
          </div>
        ))}
    </section>
  );
}
