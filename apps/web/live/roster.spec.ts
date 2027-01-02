import { test, expect } from "@playwright/test";
import { login, button, field, createClass, addMember } from "./session";
test("teachers can change class settings and revoke membership without carrying drafts across classes", async ({
  page,
  browser,
}) => {
  await login(page, "tutor");
  await createClass(page, "九年级一班");
  await button(page, "班级设置").click();
  const dialog = page.getByRole("dialog");
  await field(dialog, "学校时区").fill("No/SuchCity");
  await expect(button(dialog, "保存")).toBeDisabled();
  await field(dialog, "学校时区").fill("Asia/Tokyo");
  await button(dialog, "保存").click();
  await expect(page.locator(".relayTop")).toContainText("Asia/Tokyo");
  await addMember(page, "monitor", "小青", "MONITOR");
  await field(page, "任务标题").fill("一班草稿");
  await createClass(page, "九年级二班");
  await expect(field(page, "任务标题")).toHaveValue("");
  await page
    .getByRole("combobox", { name: "当前班级" })
    .selectOption({ label: "九年级一班 · 任课教师" });
  await expect(page.locator(".relayTop")).toContainText("Asia/Tokyo");
  const member = await browser.newPage({
    locale: "zh-CN",
    baseURL: "http://127.0.0.1:5282",
  });
  try {
    await login(member, "monitor");
    await expect(member.locator(".relayTop option:checked")).toContainText(
      "值日班长",
    );
    await button(page, "班级成员").click();
    await dialog.locator("summary").filter({ hasText: "小青" }).click();
    await dialog.getByRole("checkbox", { name: "启用成员" }).uncheck();
    await button(dialog, "保存").click();
    await expect(
      dialog.locator("summary").filter({ hasText: "小青" }),
    ).toContainText("已停用");
    await button(member, "刷新").click();
    await expect(
      member.getByRole("heading", { name: "还没有班级" }),
    ).toBeVisible();
    await expect(member.locator(".relayTask")).toHaveCount(0);
  } finally {
    await member.close();
  }
});
