import { expect, test, type Page } from "@playwright/test";
import { adminClient, loginWithWorkspace, ownerSupabase, unique } from "./helpers";

/**
 * TASK-RESULT-SHAPE-FRONT-GUARD-01(Tester QA-TASK-RESULT-SHAPE-01 D-RS1) + task_c7fd2ea68c3d(견적 포함):
 * 결과 내용이 옛 형식이거나 깨져 있어도 작업 상세 전체가 오류 화면이 되지 않고, 결과 영역만 안내로 바뀌며
 * 입력·다시 만들기·저장·승인 흐름은 그대로 쓴다.
 *
 * 고정 데이터: 결과는 정상 경로(RPC·화면 저장)로 1번 버전을 만든 뒤, 로컬 시험 DB 에서만 관리자 키로 옛 형식의 다음 버전을
 * insert 하고 현재 초안으로 가리킨다. artifact_versions 는 reject_mutation 트리거로 update 가 막히고(Backend msg_e86b6c75bdd3),
 * RPC 형식 검사는 본문 안에서만 하므로 관리 연결 insert 는 그대로 된다.
 */
test.describe.configure({ mode: "serial" });

const logo = (page: Page) => page.getByRole("region", { name: "로고 입력" });
const result = (page: Page) => page.getByRole("region", { name: /^결과/ });
const LOGO_UNREADABLE = "이 버전의 결과는 화면에 표시할 수 없는 형식입니다.";
const QUOTE_FORM_UNREADABLE = "저장된 견적 초안이 화면에 표시할 수 없는 형식이라 빈 양식으로 열었습니다.";
const QUOTE_FINAL_UNREADABLE = "저장된 초안을 읽을 수 없어 확정할 수 없습니다.";

/** 로컬 시험 DB 에서만 관리자 키를 쓴다 */
function localAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(url)) throw new Error("로컬 시험 DB 에서만 결과 내용을 덮어쓴다");
  return adminClient();
}

/** 옛 형식 내용을 다음 버전으로 넣고 현재 초안으로 지정한다. 새 버전 번호를 돌려준다 */
async function seedLegacyVersion(artifactId: string, content: unknown) {
  const admin = localAdmin();
  const art = await admin.from("artifacts").select("workspace_id").eq("id", artifactId).single();
  expect(art.error).toBeNull();
  const last = await admin.from("artifact_versions").select("version").eq("artifact_id", artifactId).order("version", { ascending: false }).limit(1).single();
  expect(last.error).toBeNull();
  const version = last.data!.version + 1;
  const ins = await admin
    .from("artifact_versions")
    .insert({ workspace_id: art.data!.workspace_id, artifact_id: artifactId, version, content, generator: "template" })
    .select("id")
    .single();
  expect(ins.error).toBeNull();
  const cur = await admin.from("artifacts").update({ current_draft_version_id: ins.data!.id }).eq("id", artifactId).select("id");
  expect(cur.error).toBeNull();
  expect(cur.data).toHaveLength(1);
  return version;
}

async function newProject(label: string) {
  const sb = await ownerSupabase();
  const ws = (await sb.from("workspaces").select("id").single()).data!;
  const client = await sb.from("clients").insert({ workspace_id: ws.id, name: unique(`가상고객 ${label}`) }).select("id").single();
  expect(client.error).toBeNull();
  const project = await sb
    .from("projects")
    .insert({ workspace_id: ws.id, client_id: client.data!.id, kind: "client", title: unique(`결과 형식 ${label}`) })
    .select("id")
    .single();
  expect(project.error).toBeNull();
  return { sb, workspaceId: ws.id, projectId: project.data!.id };
}

test("옛 형식 로고 결과: 결과 영역만 안내, 입력으로 다시 만들어 승인까지", async ({ page }) => {
  test.setTimeout(120_000);
  await loginWithWorkspace(page);
  const { sb, workspaceId, projectId } = await newProject("로고");
  const tpl = await sb.from("templates").select("id").eq("key", "logo-template@1").single();
  const task = await sb
    .from("tasks")
    .insert({ workspace_id: workspaceId, project_id: projectId, type: "logo_brief", template_id: tpl.data!.id, idempotency_key: unique("shape-task") })
    .select("id")
    .single();
  expect(task.error).toBeNull();
  const input = { companyName: "정상 꽃집", industry: null, description: null, mainCustomers: null, strengths: [], preferredStyles: [], colors: [], references: [], forbidden: [], extraNotes: null };
  const gen = await sb
    .rpc("record_generation", {
      p_task_id: task.data!.id,
      p_idempotency_key: unique("shape-gen"),
      p_input_hash: "shape",
      p_profile_snapshot: {},
      p_extra_inputs: {},
      p_source_refs: [],
      p_content: { brief: "정상 브리프", imagePrompt: "정상 프롬프트", constraints: [], missingInformation: [], input, generator: { mode: "template", templateVersion: "logo-template@1" } },
      p_mode: "template",
    })
    .single<{ artifact_id: string; version_id: string }>();
  expect(gen.error).toBeNull();
  // Tester 재현과 같은 두 모양: 결과 필드 빠짐 + 입력이 빈 객체(배열 아님)
  expect(await seedLegacyVersion(gen.data!.artifact_id, { brief: "api", input: {} })).toBe(2);

  await page.goto(`/tasks/${task.data!.id}`);
  await expect(page.getByRole("heading", { name: "결과 2번 버전" })).toBeVisible();
  await expect(page.getByText("화면을 불러오지 못했습니다")).toHaveCount(0);
  await expect(result(page).getByRole("note")).toContainText(LOGO_UNREADABLE);
  // 읽을 수 없는 결과에는 복사·고치기·승인을 보이지 않는다
  await expect(result(page).getByRole("button", { name: "브리프 복사" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "이 버전 승인" })).toHaveCount(0);
  await expect(result(page).getByText("직접 고치기 (새 버전으로 저장)")).toHaveCount(0);

  // 입력 폼은 살아 있고(지난 입력 형식이 달라 고객 기본값), 다시 만들 수 있다
  const company = logo(page).getByLabel("회사명 (필수)");
  await expect(company).toBeVisible();
  await company.fill("형식 복구 꽃집");
  await logo(page).getByRole("button", { name: "브리프 만들기" }).click();
  await expect(page.getByRole("heading", { name: "결과 3번 버전" })).toBeVisible();
  await expect(result(page).getByRole("button", { name: "브리프 복사" })).toBeVisible();
  await expect(page.locator("#result-brief")).toContainText("형식 복구 꽃집");
  await expect(result(page).getByText(LOGO_UNREADABLE)).toHaveCount(0);

  // 정상 결과는 승인까지
  await page.getByRole("button", { name: "이 버전 승인" }).click();
  await expect(page.getByRole("button", { name: "이 버전 승인" })).toHaveCount(0);
  await expect(result(page).getByText("승인본")).toBeVisible();

  // 이전(옛 형식) 버전을 열어도 화면은 살아 있다
  await page.goto(`/tasks/${task.data!.id}?v=2`);
  await expect(page.getByRole("heading", { name: "결과 2번 버전" })).toBeVisible();
  await expect(result(page).getByRole("note")).toContainText(LOGO_UNREADABLE);
  await expect(logo(page).getByRole("button", { name: "브리프 만들기" })).toBeVisible();
});

test("옛 형식 견적 초안: 빈 양식과 안내, 확정은 막고 다시 저장하면 정상", async ({ page }) => {
  test.setTimeout(120_000);
  await loginWithWorkspace(page);
  const { sb, projectId } = await newProject("견적");
  await page.goto(`/projects/${projectId}`);
  await page.getByLabel("새 작업").selectOption("quote");
  await page.getByRole("button", { name: "작업 시작" }).click();
  const editor = page.getByRole("form", { name: "견적 작성" });
  await editor.getByLabel("1번째 줄 항목명", { exact: true }).fill("정상 항목");
  await editor.getByLabel("1번째 줄 수량", { exact: true }).fill("1");
  await editor.getByLabel("1번째 줄 단가", { exact: true }).fill("10,000");
  await editor.getByRole("button", { name: "초안 저장" }).click();
  await expect(page.getByRole("status").filter({ hasText: "견적 초안 1번 버전을 저장했습니다" })).toBeVisible();
  const taskId = new URL(page.url()).pathname.split("/").pop()!;

  const art = await sb.from("artifacts").select("id").eq("task_id", taskId).single();
  expect(art.error).toBeNull();
  // 옛 형식: 초안 필드가 빠지고 합계가 글자
  expect(await seedLegacyVersion(art.data!.id, { form: { items: "없음" }, totals: { totalWon: "만원" } })).toBe(2);

  await page.goto(`/tasks/${taskId}`);
  await expect(page.getByText("화면을 불러오지 못했습니다")).toHaveCount(0);
  await expect(page.getByRole("note").filter({ hasText: QUOTE_FORM_UNREADABLE })).toBeVisible();
  await expect(page.getByRole("note").filter({ hasText: QUOTE_FINAL_UNREADABLE })).toBeVisible();
  await expect(page.getByRole("button", { name: "확정하고 견적 번호 받기" })).toHaveCount(0);
  await expect(editor.getByLabel("1번째 줄 항목명", { exact: true })).toHaveValue("");

  // 다시 작성해 저장하면 새 버전은 정상으로 읽힌다
  await editor.getByLabel("1번째 줄 항목명", { exact: true }).fill("다시 쓴 항목");
  await editor.getByLabel("1번째 줄 수량", { exact: true }).fill("2");
  await editor.getByLabel("1번째 줄 단가", { exact: true }).fill("5,000");
  await editor.getByRole("button", { name: "초안 저장" }).click();
  await expect(page.getByRole("status").filter({ hasText: "견적 초안 3번 버전을 저장했습니다" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("note").filter({ hasText: QUOTE_FORM_UNREADABLE })).toHaveCount(0);
  await expect(editor.getByLabel("1번째 줄 항목명", { exact: true })).toHaveValue("다시 쓴 항목");
  await expect(page.getByRole("button", { name: "확정하고 견적 번호 받기" })).toBeVisible();
});
