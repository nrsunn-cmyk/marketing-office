import { expect, test } from "@playwright/test";
import { loginWithWorkspace, ownerSupabase, unique } from "./helpers";

/**
 * DEC24-CHANNEL-UI-01 — 실제 Next 앱에서 프로젝트 실행 화면(/projects/<id>/execution)의 외부 채널 연결 1안이 열리는지.
 * Tester QA-DEC24-CHANNEL-UI-01 D1(치명): 서버 컴포넌트의 일반 함수를 클라이언트 부품 prop 으로 넘겨 「화면을 불러오지 못했습니다」.
 * 단위 시험·합성 미리보기는 서버·클라이언트 경계가 없어 못 잡았으므로 실제 앱으로 확인한다(Master msg_c068dc88b339).
 * 자기 전용 시험 스택에서만. 값은 모두 합성(키도 합성 글자, 외부로 보내지 않음 — 외부 실행은 정지 상태).
 */
test.describe.configure({ mode: "serial" });

/** 시험 앱 허용 주소(JSON)에 고객 관리 실행 주소가 정확히 들어 있는지 */
function allowedCrmEndpoint(url: string): boolean {
  try {
    const raw = JSON.parse(process.env.P4_CHANNEL_ALLOWED_ENDPOINTS ?? "{}") as { crm?: { dispatch?: string } };
    return raw.crm?.dispatch === url;
  } catch {
    return false;
  }
}

test("실행 화면이 열리고 채널 카드·정지 안내·설정 칸이 동작한다(서버·클라이언트 경계 오류 없음)", async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });

  await loginWithWorkspace(page);
  const sb = await ownerSupabase();
  const ws = (await sb.from("workspaces").select("id").single()).data!;
  const label = unique("채널1안");
  const client = await sb.from("clients").insert({ workspace_id: ws.id, name: `${label} 합성 고객` }).select("id").single();
  expect(client.error).toBeNull();
  const project = await sb.from("projects").insert({ workspace_id: ws.id, client_id: client.data!.id, kind: "client", title: `${label} 합성 프로젝트` }).select("id").single();
  expect(project.error).toBeNull();

  const res = await page.goto(`/projects/${project.data!.id}/execution`);
  expect(res?.status()).toBe(200);
  const section = page.getByRole("region", { name: "외부 채널 연결 설정" }).or(page.locator('section[aria-labelledby="external-channels-setup"]'));
  await expect(section.first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("main")).not.toContainText("화면을 불러오지 못했습니다");
  await expect(page.getByText("현재 외부 채널 실제 실행이 정지되어 있습니다", { exact: false })).toBeVisible();

  const cards = page.locator("button[data-channel]");
  await expect(cards).toHaveCount(4);
  await expect(page.locator('button[data-channel="crm"]')).toHaveAttribute("aria-pressed", "true");
  await page.locator('button[data-channel="search_ad"]').click();
  await expect(page.locator('button[data-channel="search_ad"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "검색 광고 설정" })).toBeVisible();
  await page.locator('button[data-channel="tistory"]').click();
  await expect(page.getByText("티스토리는 API 연결 없이", { exact: false })).toBeVisible();

  // 고객 관리(무료 채널)를 합성 키로 연결 → 키 등록됨 배지, 허용 범위 폼이 열린다
  // 연결 주소는 앱 설정 P4_CHANNEL_ALLOWED_ENDPOINTS(JSON {"crm":{"dispatch":주소}})와 정확히 같아야 저장된다(의도된 안전 장치). 없으면 저장 단계는 건너뛴다
  const CRM_EP = "https://example.com/synthetic-crm";
  if (!allowedCrmEndpoint(CRM_EP)) {
    expect(errors.filter((e) => /Functions cannot be passed|Server Components render/.test(e))).toEqual([]);
    test.info().annotations.push({ type: "건너뜀", description: "P4_CHANNEL_ALLOWED_ENDPOINTS 에 crm.dispatch 합성 주소가 없어 연결 저장 단계는 돌리지 않음" });
    console.log("[저장 단계 건너뜀] P4_CHANNEL_ALLOWED_ENDPOINTS 에 crm.dispatch 합성 주소 없음");
    return;
  }
  await page.locator('button[data-channel="crm"]').click();
  await page.locator("#dc-crm-alias").fill(`${label} 합성 고객관리`);
  await page.locator("#dc-crm-key").fill(`synthetic-${label}`);
  await page.locator("#dc-crm-ep").fill(CRM_EP);
  await page.getByRole("button", { name: "연결 저장", exact: true }).click();
  await expect(page.locator('button[data-channel="crm"]')).toContainText("키 등록됨", { timeout: 30_000 });
  await expect(page.locator('input[name="accessScope"][value="read_only"]')).toBeChecked({ timeout: 30_000 });
  expect(await page.content()).not.toContain(`synthetic-${label}`); // 저장한 키는 화면에 다시 나오지 않는다
  console.log("[저장 단계 실행] 고객 관리 연결 저장 → 키 등록됨·허용 범위 폼 확인");

  expect(errors.filter((e) => /Functions cannot be passed|Server Components render|화면을 불러오지 못했습니다/.test(e))).toEqual([]);
});
