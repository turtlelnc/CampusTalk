import { test, expect } from "@playwright/test";
import { login, button, field, tab, createClass, addMember } from "./session";
test("a real teacher and student return evidence, settle points, appeal and reverse", async ({
  browser,
  page,
}) => {
  const pupil = await browser.newPage({
    locale: "zh-CN",
    baseURL: "http://127.0.0.1:5282",
    viewport: { width: 375, height: 812 },
    colorScheme: "dark",
    reducedMotion: "reduce",
  });
  try {
    await login(page, "teacher");
    await createClass(page, "八年级二班");
    await addMember(page, "student", "小林");
    await field(page, "任务标题").fill("整理教具");
    await page
      .getByRole("combobox", { name: "负责人", exact: true })
      .selectOption({ label: "小林 · 学生" });
    await field(page, "截止时间（本地）").fill("2027-01-05T15:30");
    await button(page, "新建班务").click();
    const card = page.locator(".relayTask");
    await expect(card).toContainText("已分派");
    await expect(card).toContainText("15:30");
    await login(pupil, "student");
    await expect(button(pupil, "班级成员")).toHaveCount(0);
    await expect(button(pupil, "新建班务")).toHaveCount(0);
    await button(pupil, "接班").click();
    await expect(button(pupil, "提交佐证")).toBeDisabled();
    await field(pupil, "佐证或问题说明").fill("已交回第一箱");
    await button(pupil, "提交佐证").click();
    await expect(pupil.locator(".relayTask")).toContainText("待核验");
    await button(page, "刷新").click();
    await expect(card).toContainText("已交回第一箱");
    await field(page, "核验意见").fill("请补充第二箱数量");
    await button(page, "需补证").click();
    await expect(card.locator(".relayStatus")).toContainText("需补证");
    await button(pupil, "刷新").click();
    await expect(pupil.locator(".relayTask")).toContainText("请补充第二箱数量");
    await field(pupil, "佐证或问题说明").fill("第二箱 6 件，已清点");
    await button(pupil, "补充佐证并重新提交").click();
    await expect(pupil.locator(".relayTask")).toContainText("待核验");
    await button(page, "刷新").click();
    await expect(card).toContainText("第二箱 6 件，已清点");
    await button(page, "核验通过").click();
    await expect(card).toContainText("已完成");
    await button(page, "查看记录").click();
    await expect(card.locator(".relayEvents")).toContainText(
      "请补充第二箱数量",
    );
    await expect(card.locator(".relayEvents li")).toHaveCount(7);
    await tab(page, "班级积分").click();
    await field(page, "对象标识").selectOption({ label: "小林 · 学生" });
    await field(page, "关联班务").selectOption({ label: "整理教具" });
    await field(page, "入账原因").fill("核验两箱归还记录");
    await button(page, "登记待审积分").click();
    await button(page, "审核通过").click();
    await expect(page.locator(".relayEntry")).toContainText("已入账");
    await tab(pupil, "班级积分").click();
    await expect(button(pupil, "审核通过")).toHaveCount(0);
    await expect(button(pupil, "申诉")).toBeDisabled();
    await field(pupil, "申诉理由").fill("本次是小组合作，请更正个人记录");
    await button(pupil, "申诉").click();
    await expect(pupil.getByText(/小组合作/)).toBeVisible();
    await button(page, "刷新").click();
    await field(page, "处理理由").fill("核对交接表后确认由小组完成");
    await button(page, "申诉成立").click();
    await expect(page.locator(".relayEntry .st-reversed")).toHaveCount(1);
    await button(pupil, "刷新").click();
    await expect(pupil.locator(".relayEntry .st-reversed")).toHaveCount(1);
    await expect(pupil.locator(".relayEntry .relayStatus")).toHaveCount(2);
    for (const current of [page, pupil]) {
      await expect(current.getByRole("alert")).toHaveCount(0);
      expect(
        await current
          .locator("main")
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
    }
  } finally {
    await pupil.close();
  }
});
