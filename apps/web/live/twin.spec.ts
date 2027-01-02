import { test, expect } from "@playwright/test";
import { button, createClass, field, login, tab } from "./session";

test("a teacher validates a candidate rule and creates a versioned proposal", async ({
  page,
}, testInfo) => {
  await login(page, "teacher");
  await createClass(page, "规则模拟演练班");
  await tab(page, "班级实验场").click();
  await field(page, "候选规则名称").fill("入柜前逐件核验");
  await page
    .getByRole("combobox", { name: "核验方式", exact: true })
    .selectOption("scans+physical");
  await button(page, "运行模拟").click();
  const result = page.getByRole("region", { name: "模拟对照" });
  await expect(result).toContainText("用例集 181");
  await expect(result).toContainText("案例核验通过");
  await expect(button(page, "转为改进提案")).toBeEnabled();
  await page.screenshot({
    path: testInfo.outputPath("class-simulator.png"),
    animations: "disabled",
  });
  await button(page, "转为改进提案").click();
  await expect(tab(page, "改进与交接")).toBeFocused();
  await expect(page.getByText("入柜前逐件核验", { exact: true })).toBeVisible();
});
