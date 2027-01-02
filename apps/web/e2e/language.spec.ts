import { test, expect } from "@playwright/test";

test.use({ locale: "en-GB" });
test("switching language keeps the draft and survives reload", async ({
  page,
}) => {
  await page.goto("/");
  const draft = "张三 90 分";
  await page.getByLabel("Message", { exact: true }).fill(draft);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("Language", { exact: true }).selectOption("zh-TW");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-TW");
  await page.getByRole("button", { name: "返回應用" }).click();
  await expect(page.getByLabel("訊息", { exact: true })).toHaveValue(draft);
  await expect(page.getByText("新會話", { exact: true }).first()).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-TW");
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await page.getByLabel("語言", { exact: true }).selectOption("auto");
  await expect(page.locator("html")).toHaveAttribute("lang", "en-US");
  await page.getByRole("button", { name: "Back to app" }).click();
  await expect(page.getByRole("button", { name: "New chat" })).toBeVisible();
});
test("mobile sign in keeps typed credentials when changing languages", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/auth/me", (route) =>
    route.fulfill({ status: 401, json: { ok: false } }),
  );
  await page.goto("/");
  await page.getByLabel("School username").fill("teacher");
  await page.getByLabel("Language", { exact: true }).selectOption("zh-CN");
  await expect(page.getByLabel("校园账号")).toHaveValue("teacher");
  await expect(
    page.getByRole("heading", { name: "登录工作空间" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});
