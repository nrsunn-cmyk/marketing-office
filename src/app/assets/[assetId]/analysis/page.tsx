import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { listBriefCopyChoices } from "@/features/brief/ai-copy";
import { analyzeImageAction } from "@/features/image-analysis/actions";
import { IMAGE_ANALYSIS_DISABLED_MESSAGE, getImageAnalysisPage, type ImageAnalysisRunView } from "@/features/image-analysis/server";
import { requireWorkspace } from "@/server/auth/session";
import { ActionForm } from "../../../_components/action-form";
import { AppNav } from "../../../_components/app-nav";
import { CopyButton } from "../../../_components/copy-button";
import { formatDateTimeIn } from "../../../_components/format-time";
import styles from "../../../ui.module.css";

export const metadata: Metadata = { title: "AI 이미지 분석" };

const STATUS_LABELS: Record<string, string> = {
  reserved: "분석 중",
  succeeded: "완료",
  rejected: "형식 검사 탈락",
  refused: "AI 거절",
  failed: "실패",
};

/**
 * 자료실 이미지 AI 분석(AUTOKIT-IMG-IMPL-01). 결과는 초안이며 1단계는 보기·복사까지만 한다(채택은 2단계).
 * 본인 업무실 파일 자료만, 없거나 남의 것이면 404.
 */
export default function ImageAnalysisPage({ params }: PageProps<"/assets/[assetId]/analysis">) {
  return (
    <>
      <AppNav />
      <main className={`${styles.page} ${styles.touchPage}`}>
        <p>
          <Link href="/assets" className={styles.touchLink}>
            ← 자료실로
          </Link>
        </p>
        <Suspense
          fallback={
            <p className={styles.muted} role="status">
              불러오는 중…
            </p>
          }
        >
          <Body params={params} />
        </Suspense>
      </main>
    </>
  );
}

async function Body({ params }: { params: PageProps<"/assets/[assetId]/analysis">["params"] }) {
  const { assetId } = await params;
  const [res, { workspace }] = await Promise.all([getImageAnalysisPage(assetId), requireWorkspace()]);
  if (!res.ok) {
    if (res.code === "NOT_FOUND") notFound();
    return (
      <p className={styles.error} role="alert">
        {res.message}
      </p>
    );
  }
  const { asset, blockReason, runs } = res.data;
  const choices = listBriefCopyChoices();
  const latest = runs.find((r) => r.result);
  return (
    <>
      <section className={styles.section} aria-labelledby="img-analysis-title">
        <h1 id="img-analysis-title" className={`${styles.title} ${styles.titleWrap}`}>
          AI 이미지 분석
        </h1>
        <p className={styles.muted}>{asset.name}</p>
        {blockReason ? (
          <p className={styles.warnNotice} role="status">
            {blockReason}
          </p>
        ) : choices.length === 0 ? (
          <p className={styles.muted} role="status">
            {IMAGE_ANALYSIS_DISABLED_MESSAGE}
          </p>
        ) : (
          <ActionForm action={analyzeImageAction} submitLabel="분석하기" pendingLabel="분석 중…">
            <input type="hidden" name="assetId" value={asset.id} />
            <label className={styles.field}>
              AI 모델
              <select name="choice" defaultValue={defaultChoice(choices)}>
                {choices.map((c) => (
                  <optgroup key={c.provider} label={c.label}>
                    {c.models.map((m) => (
                      <option key={m.id} value={`${c.provider}:${m.id}`}>
                        {m.label} · {m.note}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <p className={styles.muted}>이미지가 고른 AI 업체로 전송됩니다. 파일 이름·고객 이름은 보내지 않습니다. 하루 20번, 이번 달 AI 비용 상한 안에서 쓸 수 있습니다.</p>
          </ActionForm>
        )}
      </section>

      {latest?.result && <ResultView run={latest} timezone={workspace.timezone} />}

      {runs.length > 0 && (
        <section className={styles.section} aria-labelledby="img-analysis-history">
          <h2 id="img-analysis-history">최근 분석</h2>
          <ul className={styles.list}>
            {runs.map((r) => (
              <li key={r.id} className={styles.listItem}>
                {formatDateTimeIn(r.createdAt, workspace.timezone)} · {r.model} · {STATUS_LABELS[r.status] ?? r.status}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function defaultChoice(choices: ReturnType<typeof listBriefCopyChoices>): string {
  const c = choices[0];
  const m = c.models.find((x) => x.isDefault) ?? c.models[0];
  return `${c.provider}:${m.id}`;
}

function ResultView({ run, timezone }: { run: ImageAnalysisRunView; timezone: string }) {
  const r = run.result!;
  return (
    <section className={styles.section} aria-labelledby="img-analysis-result" data-image-analysis-result="">
      <h2 id="img-analysis-result">분석 결과</h2>
      <p className={styles.muted}>
        {formatDateTimeIn(run.createdAt, timezone)} · {run.model} · AI 초안이니 확인한 뒤 쓰세요.
      </p>
      <dl className={styles.facts}>
        <div>
          <dt>설명</dt>
          <dd>{r.summary}</dd>
        </div>
        <div>
          <dt>대체 텍스트</dt>
          <dd>
            <span id="img-alt-text">{r.altText}</span> <CopyButton targetId="img-alt-text" label="대체 텍스트 복사" />
          </dd>
        </div>
        <div>
          <dt>태그</dt>
          <dd>{r.tags.length ? r.tags.join(", ") : "없음"}</dd>
        </div>
        <div>
          <dt>주요 색</dt>
          <dd>{r.colors.length ? r.colors.join(", ") : "없음"}</dd>
        </div>
        <div>
          <dt>분위기</dt>
          <dd>{r.mood}</dd>
        </div>
        <div>
          <dt>브랜드 규칙</dt>
          <dd>
            {r.brandCheck.length === 0 ? (
              "확인할 브랜드 규칙이 없습니다."
            ) : (
              <ul>
                {r.brandCheck.map((b, i) => (
                  <li key={i}>
                    {b.ok ? "맞음" : "확인 필요"} · {b.rule}
                    {b.note ? ` — ${b.note}` : ""}
                  </li>
                ))}
              </ul>
            )}
          </dd>
        </div>
        <div>
          <dt>채널별 쓰임</dt>
          <dd>
            <ul>
              <li>블로그 · {r.channelFit.blog}</li>
              <li>인스타그램 · {r.channelFit.instagram}</li>
              <li>스레드 · {r.channelFit.threads}</li>
            </ul>
          </dd>
        </div>
      </dl>
    </section>
  );
}
