import { test, expect, type Page } from "@playwright/test";

async function choose(page: Page, label: string) {
  await page
    .locator(".ant-select-item-option-content:visible")
    .filter({ hasText: label })
    .click();
}

test("publish a script from a draft and round-trip a pinned BPMN reference", async ({
  page,
}, info) => {
  await page.goto("/#scripts");
  await page.getByText("新建脚本", { exact: true }).click();
  await page.getByLabel("脚本名称").fill("服务巡检报告");
  await page
    .locator(".ant-drawer")
    .getByText("Python 3", { exact: true })
    .click();
  await page.getByLabel("脚本内容").fill("print('report')\n");
  await page.getByLabel("模拟成功输出").fill("{{TARGET}} ok");
  await page.screenshot({ path: info.outputPath("editor.png") });
  await page.getByText("保存草稿").click();
  const card = page.locator(".ant-card").filter({ hasText: "服务巡检报告" });
  await expect(card.getByText("待发布")).toBeVisible();
  await card.getByText("编辑与版本").click();
  await expect(page.getByLabel("脚本内容")).toHaveValue("print('report')\n");
  await page.getByText("发布 v1", { exact: true }).click();
  await expect(card.getByText("已发布 v1")).toBeVisible();
  await page.screenshot({ path: info.outputPath("scripts.png") });
  await page.goto("/#studio");
  await page.getByText("新建服务", { exact: true }).click();
  await page.getByRole("tab", { name: "服务与表单" }).click();
  await page.getByLabel("服务名称").fill("巡检报告演练");
  await page.getByLabel("服务说明").fill("调用报告脚本");
  await page.getByRole("tab", { name: /BPMN/ }).click();
  const node = page.locator('.djs-element[data-element-id="work"]');
  await node.click();
  await page.locator(".props .ant-select").first().click();
  await choose(page, "脚本执行");
  await page.locator(".props .ant-select").nth(2).click();
  await choose(page, "服务巡检报告");
  await expect(page.locator(".props")).toContainText("v1");
  await expect(node).toContainText("服务巡检报告");
  await expect(node).toHaveClass(/script-step/);
  await expect(
    page.locator(".ant-select-item-option-content:visible"),
  ).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("pin.png") });
  const downloading = page.waitForEvent("download");
  await page.getByText("导出 XML").click();
  const path = await (await downloading).path();
  await page.locator("input[type=file]").setInputFiles(path);
  await expect(page.locator(".diagram")).toBeVisible();
  await page.getByText("发布流程").click();
  await expect(page.getByText(/已部署到 Activiti/)).toBeVisible();
  const state = await (await page.request.get("/api/v1/state")).json();
  const xml = state.data.services.find(
    (s: { draft: { name: string } }) => s.draft.name === "巡检报告演练",
  ).draft.xml;
  expect(xml).toContain('ops:scriptVersion="1"');
  expect(xml).toContain('ops:scriptId="script_');
  expect(xml).not.toContain("print(");
});

test("inspect a host with Shell and Python 3, reconcile and retry", async ({
  page,
}, info) => {
  await page.goto("/#catalog");
  await page
    .locator(".ant-card")
    .filter({ hasText: "主机容量巡检" })
    .getByText("发起申请")
    .click();
  await page.getByLabel("工单标题").fill("演练主机巡检");
  await page.locator(".ant-drawer .ant-select").first().click();
  await choose(page, "api-gw-02");
  await page.getByLabel("挂载路径").fill("/data");
  await page.getByText("提交工单").click();
  const drawer = page.locator(".ant-drawer");
  const note = page.getByPlaceholder(/办理说明/);
  await expect(drawer.getByText(/挂载点容量检查 · Shell/)).toBeVisible();
  await page.locator(".task .ant-select").first().click();
  await choose(page, "结果未知");
  await note.fill("等待回传");
  await page.getByRole("button", { name: "模拟执行" }).click();
  await expect(page.getByRole("button", { name: "核对失败" })).toBeVisible();
  await expect(page.getByRole("button", { name: "重试脚本" })).toHaveCount(0);
  await note.fill("确认失败");
  await page.getByRole("button", { name: "核对失败" }).click();
  await expect(drawer.getByText(/exit 1/)).toBeVisible();
  await note.fill("恢复后重试");
  await page.getByRole("button", { name: "重试脚本" }).click();
  await expect(drawer.getByText(/容量巡检摘要 · Python 3/)).toBeVisible();
  await expect(drawer.getByText(/使用率 62%/)).toBeVisible();
  await expect(page.locator(".ant-message-notice")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("run.png") });
  await note.fill("生成报告");
  await page.getByRole("button", { name: "模拟执行" }).click();
  await expect(drawer.getByText(/挂载点 \/data · 容量巡检完成/)).toBeVisible();
  await note.fill("接受巡检报告");
  await page.getByRole("button", { name: "验收通过" }).click();
  await expect(drawer.getByText(/已交付/).first()).toBeVisible();
});

test("inspect references, archive and restore a version on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#scripts");
  await page.getByPlaceholder("搜索脚本名称或说明").fill("挂载点容量检查");
  const card = page.locator(".ant-card").filter({ hasText: "挂载点容量检查" });
  await card.getByText("查看受理中的引用").click();
  await expect(card.getByText("主机容量巡检 · 脚本 v1")).toBeVisible();
  await card.getByText("归档", { exact: true }).click();
  await page.locator(".ant-popconfirm .ant-btn-primary").click();
  await expect(card).toHaveCount(0);
  await page.getByText("已归档", { exact: true }).click();
  await card.getByText("查看版本").click();
  await expect(page.getByLabel("脚本内容")).toHaveAttribute("readonly", "");
  await expect(page.getByLabel("脚本内容")).toHaveValue(/df -Pk/);
  await page.keyboard.press("Escape");
  await card.getByText("恢复", { exact: true }).click();
  await page.locator(".ant-popconfirm .ant-btn-primary").click();
  await expect(card).toHaveCount(0);
  await page.getByText("使用中", { exact: true }).click();
  await expect(card.getByText("已发布 v1")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});
