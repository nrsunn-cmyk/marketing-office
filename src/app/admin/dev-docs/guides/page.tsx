import { randomUUID } from "node:crypto";
import Link from "next/link";
import { DOC_LAYER_LABELS, DOC_LAYERS, DOC_SYNC_STATE_LABELS, type DevDoc, type DevOverview } from "@/features/dev-docs/contract";
import { getDevDoc, listDevDocs } from "@/features/dev-docs/server";
import { ActionForm } from "../../../_components/action-form";
import styles from "../../../ui.module.css";
import { adminMetadata, kstDateTime, TableWrap } from "../../admin-parts";
import ad from "../../admin.module.css";
import { createRequestAction } from "../actions";
import dd from "../dev.module.css";
import { DevHeader, DevPage, ListError, RequestTable, requireDev, roleName, str } from "../dev-parts";
import { GuideEditForm } from "../dev-ui-parts";

export const generateMetadata = () => adminMetadata("개발 문서 · 지침 관리");

/**
 * DEV-DOCS-01 지침 관리(직접 주소 /admin/dev-docs/guides): 공통 → 분야 → 프로그램 → 역할 순, 검색, ?path= 원문·변경 이력·수정안.
 * 원문은 저장소(docs/dev-management/ 등 승인된 뿌리)에서 역할 CLI sync 로 올린 것. 화면은 글자 그대로(<pre>)만 보인다.
 */
export default function DevGuidesPage({ searchParams }: PageProps<"/admin/dev-docs/guides">) {
  return (
    <DevPage>
      <Body searchParams={searchParams} />
    </DevPage>
  );
}

async function Body({ searchParams }: { searchParams: PageProps<"/admin/dev-docs/guides">["searchParams"] }) {
  const sp = await searchParams;
  const o = await requireDev();
  const list = await listDevDocs({ q: str(sp.q), layer: str(sp.layer) });
  const path = str(sp.path);
  const doc = path ? await getDevDoc(path) : null;
  return (
    <>
      <DevHeader current="/admin/dev-docs/guides" title="지침 관리" lead="공통 → 분야 → 프로그램 → 역할 순으로 지침을 찾고, 원문·변경 이력·수정안을 봅니다. 담당 역할이나 적용 범위가 빈 문서는 「보강 필요」로 표시합니다." />

      {doc && (doc.ok ? <DocDetail d={doc.data} o={o} /> : <ListError message={doc.message} />)}

      <section className={styles.section} aria-labelledby="g-list">
        <h2 id="g-list" className={styles.subtitle}>
          지침 목록 {list.ok ? <span className={styles.muted}>({list.data.length}개)</span> : null}
        </h2>
        <form className={ad.filters} aria-label="지침 찾기" action="/admin/dev-docs/guides">
          <div className={styles.field}>
            <label htmlFor="g-layer">층</label>
            <select id="g-layer" name="layer" defaultValue={str(sp.layer)}>
              <option value="">전체</option>
              {DOC_LAYERS.map((l) => (
                <option key={l} value={l}>
                  {DOC_LAYER_LABELS[l]}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.field}>
            <label htmlFor="g-q">검색(경로·제목·본문)</label>
            <input id="g-q" name="q" defaultValue={str(sp.q)} maxLength={100} />
          </div>
          <button type="submit" className={styles.secondaryButton}>
            찾기
          </button>
        </form>
        {!list.ok ? (
          <ListError message={list.message} />
        ) : list.data.length === 0 ? (
          <div className={styles.emptyState}>
            <strong>{str(sp.q) || str(sp.layer) ? "조건에 맞는 지침이 없습니다." : "아직 올린 지침이 없습니다."}</strong>
            <p className={styles.muted}>
              저장소의 <code>docs/dev-management/index.json</code> 색인을 고친 뒤 <code>node scripts/dev-docs-cli.mjs sync</code>로 올리면 재배포 없이 여기에 보입니다.
            </p>
          </div>
        ) : (
          <TableWrap label="지침 목록">
            <table className={styles.table}>
              <caption className={styles.srOnly}>지침 {list.data.length}개</caption>
              <thead>
                <tr>
                  <th scope="col">층</th>
                  <th scope="col">문서</th>
                  <th scope="col">담당 역할 · 적용 범위</th>
                  <th scope="col">원문 판</th>
                  <th scope="col">마지막 동기화</th>
                  <th scope="col">수정안</th>
                </tr>
              </thead>
              <tbody>
                {list.data.map((d) => (
                  <tr key={d.path}>
                    <td data-label="층">{DOC_LAYER_LABELS[d.layer]}</td>
                    <td data-label="문서" className={ad.wrapCell}>
                      <Link href={`/admin/dev-docs/guides?path=${encodeURIComponent(d.path)}`}>
                        <strong>{d.title}</strong>
                      </Link>
                      <br />
                      <code>{d.path}</code>
                    </td>
                    <td data-label="담당 역할 · 적용 범위" className={ad.wrapCell}>
                      {roleName(o, d.ownerRole)} · {d.appliesTo ?? "—"}
                      {d.needsFill && <span className={dd.needsFill}> · 보강 필요</span>}
                    </td>
                    <td data-label="원문 판">
                      {d.sha256 ? d.sha256.slice(0, 12) : "—"}
                      {d.sourceVersion ? ` · ${d.sourceVersion}` : ""}
                      {d.syncState !== "in_sync" && <span className={d.syncState === "conflict" ? dd.fetchError : dd.waiting}> · {DOC_SYNC_STATE_LABELS[d.syncState] ?? d.syncState}</span>}
                    </td>
                    <td data-label="마지막 동기화">
                      {kstDateTime(d.syncedAt)}
                      {d.fetchError && <span className={dd.fetchError}> · 조회 오류 {kstDateTime(d.fetchErrorAt)}</span>}
                    </td>
                    <td data-label="수정안">{d.openRevisions}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </section>
    </>
  );
}

function DocDetail({ d, o }: { d: DevDoc; o: DevOverview }) {
  const lines = (d.content ?? "").replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
  const width = String(lines.length).length;
  return (
    <section className={styles.section} aria-labelledby="g-doc">
      <h2 id="g-doc" className={styles.subtitle}>
        {d.title} <span className={styles.muted}>({DOC_LAYER_LABELS[d.layer]})</span>
      </h2>
      <dl className={ad.detailList}>
        <dt>파일 경로</dt>
        <dd>
          <code>{d.path}</code>
        </dd>
        <dt>원문 판</dt>
        <dd>
          sha256 {d.sha256 ?? "—"}
          {d.sourceVersion ? ` · 저장소 ${d.sourceVersion}` : ""}
        </dd>
        <dt>마지막 동기화</dt>
        <dd>{kstDateTime(d.syncedAt)}</dd>
        <dt>파일 동기화</dt>
        <dd className={d.syncState === "conflict" ? dd.fetchError : d.syncState === "web_ahead" ? dd.waiting : undefined} data-sync-state={d.syncState}>
          {DOC_SYNC_STATE_LABELS[d.syncState] ?? d.syncState}
          {d.webEditedAt ? ` · 웹 수정 ${d.webEditedBy ?? "—"} ${kstDateTime(d.webEditedAt)}` : ""}
          {d.fileSyncedAt ? ` · 파일 맞춤 ${kstDateTime(d.fileSyncedAt)}` : ""}
          {d.syncState === "conflict" && d.fileConflictSha ? ` · 반영 못 한 파일 판 ${d.fileConflictSha.slice(0, 12)}(${kstDateTime(d.fileConflictAt)})` : ""}
        </dd>
        <dt>조회 오류</dt>
        <dd className={d.fetchError ? dd.fetchError : undefined}>{d.fetchError ? `${d.fetchError} (${kstDateTime(d.fetchErrorAt)}) — 아래 원문은 마지막으로 성공한 판입니다` : "없음"}</dd>
        <dt>담당 역할 · 적용 범위</dt>
        <dd>
          {roleName(o, d.ownerRole)} · {d.appliesTo ?? "—"}
        </dd>
      </dl>
      {d.content === null ? (
        <p className={styles.muted}>아직 원문을 읽지 못했습니다.</p>
      ) : (
        <pre className={dd.rawDoc} aria-label={`${d.path} 원문(줄 번호 포함)`} tabIndex={0}>
          {lines.map((l, i) => `${String(i + 1).padStart(width, " ")} │ ${l}`).join("\n")}
        </pre>
      )}

      <h3 className={styles.subtitle}>본문 직접 수정</h3>
      <GuideEditForm path={d.path} baseSha={d.sha256} content={d.content} syncState={d.syncState} />

      <h3 className={styles.subtitle}>변경 이력(파일·웹 수정 판)</h3>
      <ul className={ad.pending}>
        {d.versions.map((v) => (
          <li key={v.sha256}>
            {v.sha256.slice(0, 12)} · {kstDateTime(v.syncedAt)}
            {v.sourceVersion ? ` · 저장소 ${v.sourceVersion}` : ""}
            {v.source === "web" ? " · 웹 수정" : " · 파일"}
            {v.sha256 === d.sha256 ? " · 지금 판" : ""}
          </li>
        ))}
      </ul>

      <h3 className={styles.subtitle}>수정안</h3>
      <RequestTable rows={d.revisions} label="수정안" empty="이 문서의 수정안이 없습니다." />

      {d.sha256 && (
        <>
          <h3 className={styles.subtitle}>수정안 만들기</h3>
          <p className={styles.muted}>지금 판({d.sha256.slice(0, 12)})을 기준으로 저장합니다. 담당 세션이 반영하기 전에 원문이 바뀌면 충돌 여부를 줄 단위로 비교합니다. 끼워 넣기는 「끝 줄」을 「시작 줄 - 1」로 적습니다.</p>
          <ActionForm action={createRequestAction} submitLabel="수정안 저장" pendingLabel="저장 중…">
            <input type="hidden" name="idem" value={randomUUID()} />
            <input type="hidden" name="kind" value="doc_revision" />
            <input type="hidden" name="docPath" value={d.path} />
            <input type="hidden" name="baseSha" value={d.sha256} />
            <div className={styles.field}>
              <label htmlFor="rv-title">제목·메모</label>
              <input id="rv-title" name="title" required maxLength={200} />
            </div>
            <div className={dd.grid2}>
              <div className={styles.field}>
                <label htmlFor="rv-start">시작 줄</label>
                <input id="rv-start" name="lineStart" type="number" min={1} max={lines.length + 1} required />
              </div>
              <div className={styles.field}>
                <label htmlFor="rv-end">끝 줄(비우면 시작 줄과 같음)</label>
                <input id="rv-end" name="lineEnd" type="number" min={0} max={lines.length} />
              </div>
              <div className={styles.field}>
                <label htmlFor="rv-target">반영할 역할</label>
                <select id="rv-target" name="targetRole" defaultValue={d.ownerRole ?? ""}>
                  <option value="">없음</option>
                  {o.roleList.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className={styles.field}>
              <label htmlFor="rv-text">바꿀 글(비우면 그 줄을 지움)</label>
              <textarea id="rv-text" name="lineText" maxLength={20000} />
            </div>
            <div className={styles.field}>
              <label htmlFor="rv-body">변경 이유(선택)</label>
              <textarea id="rv-body" name="body" maxLength={4000} />
            </div>
          </ActionForm>
        </>
      )}
    </section>
  );
}
