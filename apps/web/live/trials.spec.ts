import { test, expect } from "@playwright/test";
import { login, button, field, tab, createClass, addMember } from "./session";
test("review a proposal, inspect handover, record two independent trial groups and adopt", async ({
  page,
}) => {
  await login(page, "reviewer");
  await createClass(page, "实验三班");
  await addMember(page, "student", "小宁");
  await addMember(page, "peer", "小云");
  await tab(page, "改进与交接").click();
  await field(page, "提案标题").fill("入柜逐一核对，取消抄写");
  await field(page, "要删除的步骤").selectOption("copy");
  await page.getByRole("checkbox", { name: "增加逐件核验" }).check();
  await button(page, "提出改进").click();
  await button(page, "查看接班卡").click();
  await expect(page.locator(".relayCard")).toContainText("接收人逐件核验编号");
  await expect(page.locator(".relayCard")).not.toContainText(
    "班长再抄一遍清单",
  );
  await button(page, "提交审批").click();
  await button(page, "批准试行").click();
  await button(page, "试行与验收").click();
  const proposal = page.locator(".relayProposal");
  for (const [name, member] of [
    ["蓝组", "小宁"],
    ["绿组", "小云"],
  ]) {
    await field(page, "小组名称").fill(name);
    await page.getByRole("checkbox", { name: member }).check();
    await button(page, "新建试行").click();
    await expect(proposal.locator(".relayCandidates")).toContainText(name);
    await expect(button(page, "完成一轮试行")).toBeDisabled();
    await field(page, "试行小组").selectOption({ label: name });
    await field(page, "试行依据").fill(name + "核对登记和实物，共 12 件");
    await field(page, "试行结论").selectOption("independent");
    await field(page, "本轮新流程人分钟").fill("10");
    await field(page, "原流程人分钟").fill("14");
    await button(page, "完成一轮试行").click();
    await expect(
      proposal.locator(".relayCandidates li").filter({ hasText: name }),
    ).toContainText("已完成");
  }
  await button(page, "核算净收益").click();
  await expect(proposal).toContainText("8 人分钟");
  await button(page, "核验组织成本").click();
  await expect(tab(page, "组织效率")).toBeFocused();
  await expect(page.locator(".ecPlan")).toContainText("181");
  for (const [name, value] of [
    ["验收标准", "12/12"],
    ["观测来源", "虚构交接单"],
    ["可比条件", "同班同套教具"],
    ["观察周数", "1"],
    ["原流程质量 (0–100)", "100"],
    ["新流程质量 (0–100)", "100"],
    ["原流程风险 (0–100)", "1"],
    ["新流程风险 (0–100)", "1"],
    ["登记或更正理由", "首次登记"],
  ])
    await field(page.locator(".ecPlan"), name).fill(value);
  await button(page, "登记并核算").click();
  await expect(page.locator(".ecReport .ecBalance strong").last()).toHaveText(
    "8",
  );
  await button(page, "确认本版证据").click();
  await expect(page.locator(".ecPlan")).toContainText("已签认");
  await button(page, "证据与历史").click();
  await expect(page.locator(".ecPlan")).toContainText("历史记录");
  await tab(page, "改进与交接").click();
  await button(page, "提交结算").click();
  await button(page, "采纳").click();
  await expect(proposal.locator(".relayStatus")).toContainText("已采纳");
  await page.reload();
  await tab(page, "改进与交接").click();
  await expect(proposal.locator(".relayStatus")).toContainText("已采纳");
  await tab(page, "组织效率").click();
  await expect(page.locator(".ecBalance strong").first()).toHaveText("8");
  await button(page, "更正工时").click();
  await page.getByLabel("结束秒数").last().fill("1200");
  await field(page, "登记或更正理由").fill("遗漏复核时间");
  await button(page, "仅比较，不更正").click();
  await expect(page.locator(".ecPlan form")).toContainText("备选方案");
  await expect(page.locator(".ecBalance strong").first()).toHaveText("8");
  await button(page, "提交更正").click();
  await expect(page.locator(".ecPlan form")).toHaveCount(0);
  await expect(page.locator(".ecReport")).toContainText("负担转嫁");
  await expect(page.locator(".ecBalance strong").first()).toHaveText("—");
  await expect(button(page, "确认本版证据")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});
