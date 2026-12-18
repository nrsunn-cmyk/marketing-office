import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ALLOWED_TYPES } from "@/domain/assets/file-check";
import { decodeCursor, parsePage } from "@/domain/paging";
import { ASSET_KIND_LABELS, UPLOAD_STATUS_LABELS } from "@/domain/state/labels";
import { purgeAssetAction, renameAssetAction, restoreAssetAction, trashAssetAction } from "@/features/assets/actions";
import { TRASH_KEEP_DAYS } from "@/features/assets/server";
import { listClients } from "@/features/clients/server";
import {
  ASSET_CATEGORIES,
  ASSET_CATEGORY_LABELS,
  ASSET_KINDS,
  LIBRARY_SORTS,
  LIBRARY_SORT_LABELS,
  getLibraryUsage,
  listLibrary,
  type AssetCategory,
  type AssetKind,
  type LibraryItem,
  type LibrarySort,
} from "@/features/library/server";
import { listProjects } from "@/features/projects/server";
import { requireWorkspace } from "@/server/auth/session";
import { ActionForm } from "../_components/action-form";
import { AppNav } from "../_components/app-nav";
import { formatShortDateIn } from "../_components/format-time";
import { Pager } from "../_components/pager";
import styles from "../ui.module.css";
import { AssetThumb } from "./asset-thumb";
import s from "./assets.module.css";
import { LIBRARY_TEXT_COPY, textAssetHref } from "./library-text-copy";
import { QUOTA_HELP, formatBytes, formatTag, libraryHref, thumbMode, TRASH_PENDING_HELP, TRASH_PENDING_LABEL, trashDayLabel, trashDaysLeft, usagePct, type LibraryView } from "./library-model";
import { UploadDialog } from "./upload-dialog";

export const metadata: Metadata = { title: "자료실 · 마케팅 업무실" };

/**
 * 자료실 1안(ASSET-LIB-02-UI-01): 분류 탭 + 검색·정렬 + 카드 그리드 + 우측 상세(인스펙터).
 * 인계서 Design/asset-library-20261209/ASSET-LIB-02-CONCEPT1-HANDOFF.md. 화면 상태(분류·검색·정렬·휴지통·고른 자료)는 모두 주소에 둔다.
 */
export default function LibraryPage({ searchParams }: PageProps<"/assets">) {
  return (
    <>
      <AppNav />
      <main className={`${styles.page} ${styles.wide} ${styles.touchPage}`}>
        <div className={s.head}>
          <h1 className={styles.title}>자료실</h1>
          <span className={styles.badge}>한 파일 최대 50MB</span>
        </div>
        <Suspense
          fallback={
            <p className={styles.muted} role="status">
              자료 목록을 불러오는 중…
            </p>
          }
        >
          <Library searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

const pick = <T extends string>(list: readonly T[], v: unknown): T | null => ((list as readonly unknown[]).includes(v) ? (v as T) : null);

async function Library({ searchParams }: { searchParams: PageProps<"/assets">["searchParams"] }) {
  const params = await searchParams;
  const str = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : "");
  const trash = str("trash") === "1";
  const cat = pick<AssetCategory>(ASSET_CATEGORIES, str("cat"));
  const kind = pick<AssetKind>(ASSET_KINDS, str("kind"));
  const q = str("q");
  const sort = pick<LibrarySort>(LIBRARY_SORTS, str("sort")) ?? "new";
  // 최신순은 (시각, 고유번호) 이어 보기, 다른 정렬은 쪽 번호(Backend 계약)
  const cursor = sort === "new" ? decodeCursor(str("cursor") || null) : null;
  const page = sort === "new" ? (cursor ? parsePage(params.page) : 1) : parsePage(params.page);
  const view: LibraryView = { cat, kind, q, sort, trash };

  let result: Awaited<ReturnType<typeof listLibrary>>;
  let timezone: string;
  try {
    [result, { workspace: { timezone } }] = await Promise.all([listLibrary({ category: cat, kind, q, sort, trash, cursor, page }), requireWorkspace()]);
  } catch (e) {
    unstable_rethrow(e); // 로그인·업무실 확인의 이동(redirect)은 그대로 통과시킨다
    console.error("[assets]", e);
    return (
      <section className={styles.section} aria-label="자료 목록 상태">
        <p className={styles.error} role="alert">
          자료 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.
        </p>
        <p>
          <Link href="/assets" className={`${styles.secondaryButton} ${styles.touchTarget}`}>
            다시 불러오기
          </Link>
        </p>
      </section>
    );
  }
  // 용량·올릴 곳 목록은 실패해도 자료 목록은 보여 준다
  const [usage, clients, projects] = await Promise.all([
    getLibraryUsage().catch((e) => (console.error("[assets.usage]", e), null)),
    listClients().catch((e) => (console.error("[assets.clients]", e), null)),
    listProjects().catch((e) => (console.error("[assets.projects]", e), null)),
  ]);

  const { items, total, nextCursor, nextPage } = result;
  const sel = items.find((a) => a.id === str("sel")) ?? items[0] ?? null;
  const pageExtra = { cursor: str("cursor") || null, page: page > 1 ? String(page) : null };
  const filtered = Boolean(cat || kind || q);

  return (
    <>
      <div className={s.topBar}>
        {usage ? (
          <div className={s.quota}>
            <span>
              업무실 용량 {formatBytes(usage.usedBytes) || "0B"} / {formatBytes(usage.limitBytes)}
            </span>
            <span
              className={s.quotaBar}
              role="progressbar"
              aria-label="업무실 자료 용량"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(usagePct(usage.usedBytes, usage.limitBytes))}
              aria-describedby="library-quota-help"
            >
              <i style={{ width: `${usagePct(usage.usedBytes, usage.limitBytes)}%` }} />
            </span>
            {/* Tester O1: 막대는 저장을 마친 자료만 센다. 올리는 중인 예약량은 서버만 알아 화면은 추정하지 않는다 */}
            <span id="library-quota-help" className={s.quotaHelp}>
              {QUOTA_HELP}
            </span>
          </div>
        ) : (
          <span className={styles.muted}>업무실 용량을 불러오지 못했습니다.</span>
        )}
        {clients && projects && <UploadDialog clients={clients.map((c) => ({ id: c.id, name: c.name }))} projects={projects.map((p) => ({ id: p.id, name: p.client_name ? `${p.title} (${p.client_name})` : p.title }))} />}
      </div>

      <div className={s.catBar}>
        <nav aria-label="자료 분류" className={s.cats}>
          {[null, ...ASSET_CATEGORIES].map((c) => (
            <Link
              key={c ?? "all"}
              href={libraryHref({ ...view, cat: c, trash: false })}
              className={s.cat}
              aria-current={!trash && cat === c ? "page" : undefined}
            >
              {c ? ASSET_CATEGORY_LABELS[c] : "전체"}
            </Link>
          ))}
        </nav>
        <Link href={libraryHref({ ...view, cat: null, trash: !trash })} className={`${s.cat} ${s.trashTab}`} aria-current={trash ? "page" : undefined}>
          {trash ? "← 자료로 돌아가기" : "휴지통"}
        </Link>
      </div>

      <form action="/assets" className={s.toolbar} role="search" aria-label="자료 찾기">
        {trash && <input type="hidden" name="trash" value="1" />}
        {cat && <input type="hidden" name="cat" value={cat} />}
        {kind && <input type="hidden" name="kind" value={kind} />}
        <label htmlFor="library-q" className={styles.srOnly}>
          이름
        </label>
        <input id="library-q" name="q" defaultValue={q} placeholder="파일명 검색" className={s.search} />
        <label htmlFor="library-sort" className={styles.srOnly}>
          정렬
        </label>
        <select id="library-sort" name="sort" defaultValue={sort} className={s.select}>
          {LIBRARY_SORTS.map((x) => (
            <option key={x} value={x}>
              {LIBRARY_SORT_LABELS[x]}
            </option>
          ))}
        </select>
        <button type="submit" className={`${styles.secondaryButton} ${s.touch}`}>
          찾기
        </button>
      </form>

      {trash && (
        <p className={s.trashBanner} role="status">
          <strong>휴지통 ({TRASH_KEEP_DAYS}일 보관)</strong> · {TRASH_KEEP_DAYS}일이 지나면 파일이 자동으로 영구 삭제됩니다. 영구 삭제해도 전략 근거 기록은 「삭제된 자료」로 남습니다.
        </p>
      )}

      <section aria-labelledby="library-list" className={s.section}>
        <h2 id="library-list" className={styles.srOnly}>
          자료 목록
        </h2>
        {items.length === 0 ? (
          <EmptyState trash={trash} filtered={filtered} />
        ) : (
          <div className={s.split}>
            <ul className={s.grid} aria-label="자료실 목록">
              {items.map((a) => {
                const name = a.display_name ?? "";
                const meta = [formatBytes(a.bytes), a.deleted_at ? null : formatShortDateIn(a.created_at, timezone)].filter(Boolean).join(" · ");
                return (
                  <li key={a.id}>
                    <Link href={`${libraryHref({ ...view, sel: a.id }, pageExtra)}#asset-inspector`} className={s.card} aria-current={sel?.id === a.id ? "true" : undefined}>
                      <AssetThumb mode={thumbMode(a)} src={a.thumb_url} tag={formatTag(a)} categoryLabel={ASSET_CATEGORY_LABELS[a.category]} />
                      <strong className={s.name} title={name}>
                        {name}
                      </strong>
                      <span className={s.meta}>
                        <span>{meta}</span>
                        {a.deleted_at && <span className={s.dday}>{trashDayLabel(trashDaysLeft(a.deleted_at, TRASH_KEEP_DAYS))}</span>}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            {sel && <Inspector key={sel.id} item={sel} timezone={timezone} />}
          </div>
        )}
        {total > 0 && <Pager basePath="/assets" params={{ trash: trash ? "1" : null, cat, kind, q: q || null, sort: sort === "new" ? null : sort }} total={total} page={page} shown={items.length} nextCursor={nextCursor} nextPage={nextPage} label="자료실" />}
      </section>
    </>
  );
}

function EmptyState({ trash, filtered }: { trash: boolean; filtered: boolean }) {
  if (filtered)
    return (
      <div className={styles.emptyState}>
        <strong>조건에 맞는 자료가 없습니다.</strong>
        <p className={styles.muted}>분류를 &lsquo;전체&rsquo;로 바꾸거나 다른 이름으로 찾아 보세요.</p>
        <p className={styles.row}>
          <Link href={trash ? "/assets?trash=1" : "/assets"} className={styles.secondaryButton}>
            조건 지우기
          </Link>
        </p>
      </div>
    );
  if (trash)
    return (
      <div className={styles.emptyState}>
        <strong>휴지통이 비어 있습니다.</strong>
        <p className={styles.muted}>휴지통으로 옮긴 자료는 {TRASH_KEEP_DAYS}일 동안 여기에서 되살릴 수 있습니다.</p>
      </div>
    );
  return (
    <div className={styles.emptyState}>
      <strong>아직 등록한 자료가 없습니다.</strong>
      <p className={styles.muted}>「+ 자료 올리기」로 파일을 올리거나, 고객·프로젝트 화면의 자료 칸에서 링크·메모를 추가합니다.</p>
      <p className={styles.row}>
        <Link href="/clients" className={styles.button}>
          고객 화면으로
        </Link>
        <Link href="/projects" className={styles.secondaryButton}>
          프로젝트 화면으로
        </Link>
      </p>
    </div>
  );
}

/** 우측 상세: 미리보기·이름 수정·정보·휴지통/되살리기/2단계 영구 삭제. 이름 수정·영구 삭제 확인은 <details>로 연다(자료를 바꾸면 key 로 닫힌다) */
function Inspector({ item: a, timezone }: { item: LibraryItem; timezone: string }) {
  const name = a.display_name ?? "";
  const mode = thumbMode(a);
  const inTrash = Boolean(a.deleted_at);
  const typeLabel = a.kind === "file" ? (ALLOWED_TYPES[a.mime as keyof typeof ALLOWED_TYPES]?.label ?? a.mime ?? "파일") : ASSET_KIND_LABELS[a.kind];
  const assetId = <input type="hidden" name="assetId" value={a.id} />;
  return (
    <aside id="asset-inspector" className={s.inspector} aria-labelledby="asset-inspector-title">
      <h2 id="asset-inspector-title" className={s.inspTitle}>
        {inTrash ? "휴지통 자료 상세" : "자료 상세"}
      </h2>
      <div className={s.preview}>
        {mode === "video" ? (
          <video src={a.thumb_url!} controls preload="metadata" className={s.media} aria-label={`${name} 영상 미리보기`} />
        ) : (
          <AssetThumb mode={mode} src={a.thumb_url} tag={formatTag(a)} categoryLabel={ASSET_CATEGORY_LABELS[a.category]} />
        )}
        {mode === "audio" && <audio src={a.thumb_url!} controls preload="none" className={s.audio} aria-label={`${name} 미리듣기`} />}
      </div>
      <p className={s.inspName} title={name}>
        {name}
      </p>
      {!inTrash && (
        <details open className={s.disclosure}>
          <summary className={`${styles.secondaryButton} ${s.touch}`}>이름 수정</summary>
          <ActionForm action={renameAssetAction} submitLabel="이름 저장" pendingLabel="저장 중…">
            {assetId}
            <div className={styles.field}>
              <label htmlFor="asset-rename">새 이름</label>
              <input id="asset-rename" name="name" defaultValue={name} maxLength={200} required />
            </div>
          </ActionForm>
        </details>
      )}
      <dl className={s.kv}>
        <div>
          <dt>분류</dt>
          <dd>{ASSET_CATEGORY_LABELS[a.category]}</dd>
        </div>
        <div>
          <dt>형식</dt>
          <dd>{typeLabel}</dd>
        </div>
        {a.bytes != null && (
          <div>
            <dt>용량</dt>
            <dd>{formatBytes(a.bytes)}</dd>
          </div>
        )}
        <div>
          <dt>등록일</dt>
          <dd>{formatShortDateIn(a.created_at, timezone)}</dd>
        </div>
        {a.kind === "file" && (
          <div>
            <dt>상태</dt>
            <dd>{UPLOAD_STATUS_LABELS[a.upload_status] ?? a.upload_status}</dd>
          </div>
        )}
        {a.client_id && (
          <div>
            <dt>고객</dt>
            <dd>
              <Link href={`/clients/${a.client_id}`} className={s.link}>
                {a.client_name}
              </Link>
            </dd>
          </div>
        )}
        {a.project_id && (
          <div>
            <dt>프로젝트</dt>
            <dd>
              <Link href={`/projects/${a.project_id}`} className={s.link}>
                {a.project_title}
              </Link>
            </dd>
          </div>
        )}
        {a.deleted_at && (
          <div>
            <dt>자동 영구 삭제</dt>
            <dd className={s.dday}>
              {trashDaysLeft(a.deleted_at, TRASH_KEEP_DAYS) === 0
                ? `${TRASH_PENDING_LABEL} · ${TRASH_PENDING_HELP}`
                : `${trashDayLabel(trashDaysLeft(a.deleted_at, TRASH_KEEP_DAYS))} (${TRASH_KEEP_DAYS}일 보관)`}
            </dd>
          </div>
        )}
      </dl>

      {!inTrash && (
        <p className={s.actions}>
          {a.kind === "file" && a.upload_status === "stored" && (
            <a href={`/assets/${a.id}/download`} className={`${styles.secondaryButton} ${s.touch}`}>
              내려받기
            </a>
          )}
          {/* AUTOKIT-IMG-IMPL-01: 이미지 파일은 이미지 설명 분석 화면으로(형식·크기 조건 안내는 분석 화면이 한다) */}
          {a.kind === "file" && a.upload_status === "stored" && a.category === "image" && (
            <Link href={`/assets/${a.id}/analysis`} className={`${styles.secondaryButton} ${s.touch}`}>
              이미지 설명 분석
            </Link>
          )}
          {/* AUDIT-05 C2: 메모는 목록에 내용이 없으므로 보기 화면으로 */}
          {a.kind === "text" && (
            <Link href={textAssetHref(a.id)} className={`${styles.secondaryButton} ${s.touch}`}>
              {LIBRARY_TEXT_COPY.viewLink}
            </Link>
          )}
          {a.kind === "url" && a.url && (
            <a href={a.url} target="_blank" rel="noopener noreferrer nofollow" className={`${styles.secondaryButton} ${s.touch}`}>
              열기
            </a>
          )}
        </p>
      )}

      {inTrash ? (
        <>
          <ActionForm action={restoreAssetAction} submitLabel="되살리기" pendingLabel="되살리는 중…" className={s.inlineForm}>
            {assetId}
          </ActionForm>
          <details className={s.disclosure}>
            <summary className={`${styles.secondaryButton} ${s.touch} ${s.dangerSummary}`}>영구 삭제</summary>
            <div className={s.danger} role="group" aria-label="영구 삭제 확인">
              <p>
                <strong>되돌릴 수 없습니다.</strong> 저장소의 파일이 지워지고, 이 자료를 근거로 쓴 전략·기획 기록에는 「삭제된 자료」로 남습니다.
              </p>
              <ActionForm action={purgeAssetAction} submitLabel="영구 삭제 확정" pendingLabel="삭제 중…" className={s.inlineForm}>
                {assetId}
              </ActionForm>
            </div>
          </details>
        </>
      ) : (
        <ActionForm action={trashAssetAction} submitLabel="휴지통으로" pendingLabel="옮기는 중…" variant="secondary" className={s.inlineForm}>
          {assetId}
          <span className={styles.muted}>{TRASH_KEEP_DAYS}일 동안 휴지통에서 되살릴 수 있습니다.</span>
        </ActionForm>
      )}
    </aside>
  );
}
