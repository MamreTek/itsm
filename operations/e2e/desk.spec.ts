import { test, expect } from "@playwright/test";
test("on-call queue and disk check through acceptance", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.getByText("订单库磁盘健康预警")).toBeVisible();
  await page.screenshot({ path: info.outputPath("queue.png") });
  await page.getByPlaceholder("编号、标题、配置项、申请人").fill("无匹配项");
  await expect(page.locator(".ant-empty")).toBeVisible();
  await page.getByRole("button", { name: "重置", exact: true }).click();
  await page.getByText("订单库磁盘健康预警").click();
  const note = page.getByPlaceholder(/办理说明/);
  await note.fill("新硬盘就绪");
  await page.getByRole("button", { name: "完成处理" }).click();
  await page.getByText("切换到周宁视角").click();
  await note.fill("发现需要再次核实的指标");
  await page.getByText("检查需关注", { exact: true }).click();
  await expect(page.getByText("重新复检")).toBeVisible();
  await expect(page.getByText("验收通过")).toHaveCount(0);
  await note.fill("人工确认后重跑");
  await page.getByText("重新复检").click();
  await expect(page.getByText(/模拟复检 #2/)).toBeVisible();
  await note.fill("读取原盘位成功");
  await page.getByText("复检合格", { exact: true }).click();
  await page.getByText("流程进度").click();
  await expect(page.locator(".path .current")).toHaveCount(1);
  await expect(page.locator(".ant-message-notice")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("ticket.png") });
  await note.fill("业务可用");
  await page.getByText("切换到陈澈视角").click();
  await page.getByText("验收通过").click();
  await expect(
    page
      .locator(".ant-drawer")
      .getByText(/已交付/)
      .first(),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
test("edit, export, reimport and publish a BPMN revision", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/#studio/release");
  const node = page.locator('.djs-element[data-element-id="ops"]');
  await node.click();
  await expect(page.getByLabel("节点名称")).toHaveValue("回退方案核对");
  await page.getByLabel("节点名称").fill("回退清单核对");
  await page.screenshot({ path: info.outputPath("studio.png") });
  await page.getByText("校验", { exact: true }).click();
  await expect(page.getByText(/校验通过/)).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByText("导出 XML").click();
  const path = await (await download).path();
  await page.reload();
  await expect(node).toBeVisible();
  await page.locator("input[type=file]").setInputFiles(path);
  await expect(page.getByText("回退清单核对")).toBeVisible();
  await page.getByText("发布流程").click();
  await expect(page.getByText(/已部署到 Activiti/)).toBeVisible();
  await page.getByRole("tab", { name: /受理版本/ }).click();
  await page.getByText("使用此版本").click();
  await expect(
    page.getByRole("row").filter({ hasText: "v2" }).getByText("停用当前版本"),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
test("mobile alert intake and task", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#alerts");
  await page.getByRole("button", { name: "转故障单" }).first().click();
  await page.getByLabel("影响范围").fill("交易响应变慢");
  await page.getByText("提交工单").click();
  await page.getByText("切换到苏敏视角").click();
  await page.getByPlaceholder(/办理说明/).fill("启动应急响应");
  await page.getByRole("button", { name: "完成处理" }).click();
  await expect(page.getByText("恢复服务", { exact: true })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.screenshot({ path: info.outputPath("mobile.png") });
});
