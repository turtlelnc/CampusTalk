import { test, expect } from "@playwright/test";

test("the Relay demonstration uses the rule engine for both scenario sets", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 1050 });
  await page.goto("/#relay");
  await page.getByRole("tab", { name: "规则与反例" }).click();
  const verification = page.locator(".relayMetrics").first();
  await expect(verification.locator("dd").first()).toHaveText("12");
  if (process.env.CT_SCREEN_DIR)
    await page.screenshot({ path: process.env.CT_SCREEN_DIR + "/relay.png" });
  await page.getByRole("button", { name: "169 例" }).click();
  await expect(verification.locator("dd").first()).toHaveText("0");
  await page.getByRole("button", { name: "181 例" }).click();
  await expect(verification.locator("dd").first()).toHaveText("12");
  await page.getByRole("tab", { name: "班级积分" }).click();
  await expect(page.getByRole("tabpanel")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});
