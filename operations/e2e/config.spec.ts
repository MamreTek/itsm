import { test, expect } from "@playwright/test";

test("design a service, require a custom field, publish and execute from the catalog", async ({
  page,
}) => {
  await page.goto("/#studio");
  await page.getByRole("button", { name: "新建服务" }).click();
  await page.getByRole("tab", { name: "服务与表单" }).click();
  await page.getByLabel("服务名称").fill("内网解析申请");
  await page.getByLabel("服务说明").fill("登记内部域名变更");
  await page.getByText("增加字段").click();
  await page.getByPlaceholder("字段名称").fill("解析记录");
  await page.getByPlaceholder("英文标识").fill("record");
  await page.getByText("发布流程").click();
  await expect(page.getByText(/已部署到 Activiti/)).toBeVisible();
  await page.getByRole("menuitem", { name: /服务目录/ }).click();
  await page
    .locator(".ant-card")
    .filter({ hasText: "内网解析申请" })
    .getByText("发起申请")
    .click();
  await page.getByLabel("工单标题").fill("内部演练 <b>DNS</b>");
  await page.locator(".ant-drawer .ant-select").first().click();
  await page
    .locator(".ant-select-item-option-content")
    .filter({ hasText: "api-gw-02" })
    .click();
  await page.getByText("提交工单").click();
  await expect(
    page.locator(".ant-form-item-explain-error").first(),
  ).toBeVisible();
  await page.getByLabel("解析记录").fill("intranet.example.test");
  await page.getByText("提交工单").click();
  await expect(
    page.getByText("内部演练 <b>DNS</b>", { exact: true }).last(),
  ).toBeVisible();
  await expect(page.locator(".ant-drawer h2 b")).toHaveCount(0);
  await page.getByPlaceholder(/办理说明/).fill("登记完成");
  await page.getByRole("button", { name: "完成处理" }).click();
  await expect(
    page
      .locator(".ant-drawer")
      .getByText(/已交付/)
      .first(),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByText("内网解析申请")).toBeVisible();
});

test("recover from failed reads and reject invalid requests", async ({
  page,
  request,
}) => {
  await page.route("**/api/v1/state", (route) => route.abort(), { times: 1 });
  await page.goto("/");
  await expect(page.getByText(/数据读取失败/)).toBeVisible();
  await page.locator("main").getByRole("button", { name: "刷新" }).click();
  await expect(page.getByText("工单队列")).toBeVisible();
  const response = await request.post("/api/v1/validate", {
    data: { draft: {} },
  });
  expect(response.status()).toBe(422);
  expect((await response.json()).requestId).toBeTruthy();
  const badOrigin = await request.post("/api/v1/create", {
    headers: { Origin: "https://example.test" },
    data: {},
  });
  expect(badOrigin.status()).toBe(403);
});

test("exclusive gateway survives editor round trip", async ({ page }) => {
  await page.goto("/#studio/incident");
  await page.getByText("校验", { exact: true }).click();
  await expect(page.getByText(/校验通过/)).toBeVisible();
});
