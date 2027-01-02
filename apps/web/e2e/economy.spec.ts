import { test, expect } from "@playwright/test";

for (const [locale, title, choice, warning] of [
  ["zh-CN", "组织效率", "班长集中复核", "负担转嫁"],
  ["zh-TW", "組織效率", "班長集中複核", "負擔轉嫁"],
  ["en-US", "Efficiency", "Monitor rechecks", "Work transferred"],
]) {
  test("kit handover economics " + locale, async ({ page }) => {
    await page.addInitScript(
      (l) => localStorage.setItem("campustalk.language", l),
      locale,
    );
    await page.emulateMedia({
      reducedMotion: "reduce",
      colorScheme: locale === "zh-TW" ? "dark" : "light",
    });
    await page.goto("/#relay");
    const tab = page.getByRole("tab", { name: title, exact: true });
    await tab.focus();
    await page.keyboard.press("Enter");
    await expect(tab).toHaveAttribute("aria-selected", "true");
    const area = page.locator(".ecDemo");
    await expect(area.locator(".ecBalance strong").last()).toHaveText("15");
    await area.getByRole("button", { name: choice }).click();
    await expect(area).toContainText(warning);
    await expect(area).toContainText("10 → 30 (+20)");
    if (process.env.CT_SCREEN_DIR)
      await area.screenshot({
        path: process.env.CT_SCREEN_DIR + "/cost-" + locale + ".png",
      });
    await page.setViewportSize({ width: 320, height: 800 });
    await page.addStyleTag({ content: "html{font-size:200% !important}" });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320);
    await area.locator("select").selectOption("10");
    await expect(area.locator(".ecBalance strong").last()).toHaveText("30");
    await expect(area).not.toContainText(warning);
  });
}
test("failed dashboard can be retried", async ({ page }) => {
  await page.route("**/classes/fixture/economy?*", (route) => route.abort(), {
    times: 1,
  });
  await page.goto("/#relay");
  await page.getByRole("tab", { name: "组织效率" }).click();
  await page.locator(".economy").getByRole("button", { name: "重试" }).click();
  await expect(page.locator(".economy")).toContainText("还没有可核算");
});
