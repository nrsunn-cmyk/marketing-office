import { expect, test, type Page } from "@playwright/test";
import { loginWithWorkspace, ownerSupabase, unique } from "./helpers";

/**
 * TASK-RESULT-SHAPE-FRONT-GUARD-01(Tester QA-TASK-RESULT-SHAPE-01 D-RS1):
 * 로고 결과 내용이 다른 형식이어도(RPC record_generation 은 형식을 검사하지 않음) 작업 상세 전체가 오류 화면이 되지 않고,
 * 결과 영역만 안내로 바뀌며 입력·다시 만들기·승인 흐름은 그대로 쓴다.
 */
test.describe.configure({ mode: "serial" });

const logo = (page: Page) => page.getByRole("region", { name: "로고 입력" });
const result = (page: Page) => page.getByRole("region", { name: /^결과/ });
const UNREADABLE = "이 버전의 결과는 화면에 표시할 수 없는 형식입니다.";

test("형식이 다른 로고 결과: 결과 영역만 안내, 입력으로 다시 만들어 승인까지", async ({ page }) => {
  test.setTimeout(120_000);
  await loginWithWorkspace(page);
  const sb = await ownerSupabase();
  const ws = (await sb.from("workspaces").select("id").single()).data!;
  const client = await sb.from("clients").insert({ workspace_id: ws.id, name: unique("가상고객 형식") }).select("id").single();
  expect(client.error).toBeNull();
  const project = await sb
    .from("projects")
    .insert({ workspace_id: ws.id, client_id: client.data!.id, kind: "client", title: unique("결과 형식 확인") })
    .select("id")
    .single();
  expect(project.error).toBeNull();
  const tpl = await sb.from("templates").select("id").eq("key", "logo-template@1").single();
  const task = await sb
    .from("tasks")
    .insert({ workspace_id: ws.id, project_id: project.data!.id, type: "logo_brief", template_id: tpl.data!.id, idempotency_key: unique("shape-task") })
    .select("id")
    .single();
  expect(task.error).toBeNull();
  // Tester 재현과 같은 두 모양: 결과 필드 빠짐 + 입력이 빈 객체(배열 아님)
  const gen = await sb.rpc("record_generation", {
    p_task_id: task.data!.id,
    p_idempotency_key: unique("shape-gen"),
    p_input_hash: "shape",
    p_profile_snapshot: {},
    p_extra_inputs: {},
    p_source_refs: [],
    p_content: { brief: "api", input: {} },
    p_mode: "template",
  });
  expect(gen.error).toBeNull();

  await page.goto(`/tasks/${task.data!.id}`);
  await expect(page.getByRole("heading", { name: "결과 1번 버전" })).toBeVisible();
  await expect(page.getByText("화면을 불러오지 못했습니다")).toHaveCount(0);
  await expect(result(page).getByRole("note")).toContainText(UNREADABLE);
  // 읽을 수 없는 결과에는 복사·고치기·승인을 보이지 않는다
  await expect(result(page).getByRole("button", { name: "브리프 복사" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "이 버전 승인" })).toHaveCount(0);
  await expect(result(page).getByText("직접 고치기 (새 버전으로 저장)")).toHaveCount(0);

  // 입력 폼은 살아 있고(지난 입력 형식이 달라 프로필·고객 기본값), 다시 만들 수 있다
  const company = logo(page).getByLabel("회사명 (필수)");
  await expect(company).toBeVisible();
  await company.fill("형식 복구 꽃집");
  await logo(page).getByRole("button", { name: "브리프 만들기" }).click();
  await expect(page.getByRole("heading", { name: "결과 2번 버전" })).toBeVisible();
  await expect(result(page).getByRole("button", { name: "브리프 복사" })).toBeVisible();
  await expect(page.locator("#result-brief")).toContainText("형식 복구 꽃집");
  await expect(result(page).getByText(UNREADABLE)).toHaveCount(0);

  // 정상 결과는 승인까지
  await page.getByRole("button", { name: "이 버전 승인" }).click();
  await expect(page.getByRole("button", { name: "이 버전 승인" })).toHaveCount(0);
  await expect(result(page).getByText("승인본")).toBeVisible();

  // 이전(형식 다른) 버전을 열어도 화면은 살아 있다
  await page.goto(`/tasks/${task.data!.id}?v=1`);
  await expect(page.getByRole("heading", { name: "결과 1번 버전" })).toBeVisible();
  await expect(result(page).getByRole("note")).toContainText(UNREADABLE);
  await expect(logo(page).getByRole("button", { name: "브리프 만들기" })).toBeVisible();
});
