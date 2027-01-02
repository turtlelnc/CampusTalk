import { test, expect } from "@playwright/test";
test("mobile drawer hides the background and gives keyboard focus back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto("/");
  const open = page.getByRole("button", { name: "切换导航" });
  await open.click();
  await expect(page.locator("main")).toHaveJSProperty("inert", true);
  await expect(
    page.locator("aside").getByRole("button", { name: "关闭导航" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await open.click();
  await page.getByRole("button", { name: "班务与交棒" }).click();
  await expect(page.locator("main")).toHaveJSProperty("inert", false);
  const tasks = page.getByRole("tab").first();
  await tasks.focus();
  for (const [key, title] of [
    ["End", "班级实验场"],
    ["ArrowRight", "今日班务"],
    ["ArrowLeft", "班级实验场"],
    ["Home", "今日班务"],
  ]) {
    await page.keyboard.press(key);
    const active = page.getByRole("tab", { selected: true });
    await expect(active).toBeFocused();
    await expect(active).toHaveText(title);
    await expect(page.getByRole("tabpanel")).toHaveAccessibleName(title);
  }
  for (const tab of await page.getByRole("tab").all()) {
    await tab.click();
    await expect(
      page.getByRole("tabpanel").getByRole("heading").first(),
    ).toBeVisible();
    expect(
      await page
        .locator("main")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
  }
  await page.getByRole("tab", { name: "班级实验场" }).click();
  await page.getByRole("button", { name: "运行模拟" }).click();
  await expect(page.getByRole("region", { name: "模拟结果" })).toBeFocused();
  await expect(page.getByRole("region", { name: "模拟对照" })).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "125%";
  });
  expect(
    await page
      .locator("main")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
});
test("the simulator's English results reflow with enlarged text on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.addInitScript(() =>
    localStorage.setItem("campustalk.language", "en-US"),
  );
  await page.goto("/#relay");
  await page.getByRole("tab", { name: "Class simulator", exact: true }).click();
  await page
    .getByRole("button", { name: "Run simulation", exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Simulation comparison" }),
  ).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "125%";
  });
  expect(
    await page
      .locator("main")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
});
test("browser history returns to the draft and a failed verification read can be retried", async ({
  page,
}) => {
  let attempts = 0;
  await page.route("**/api/v1/relay/demo", async (route) => {
    attempts++;
    if (attempts === 1)
      return route.fulfill({
        status: 503,
        json: {
          ok: false,
          request_id: "offline",
          error: {
            code: "SERVICE_UNAVAILABLE",
            message: "暂时不可用",
            retryable: true,
          },
        },
      });
    await route.continue();
  });
  await page.goto("/");
  const draft = page.getByLabel("消息", { exact: true });
  await draft.fill("周五准备班会");
  await page.getByRole("button", { name: "班务与交棒" }).click();
  await page.getByRole("tab", { name: "规则与反例" }).click();
  await page.getByRole("alert").getByRole("button", { name: "重试" }).click();
  await expect(page.locator(".relayMetrics")).toBeVisible();
  await page.goBack();
  await expect(draft).toHaveValue("周五准备班会");
  await page.goForward();
  await expect(page.getByRole("tab", { name: "今日班务" })).toBeVisible();
});
test("settings can be dismissed with Escape and focus returns to its button", async ({
  page,
}) => {
  await page.goto("/");
  const settings = page.getByRole("button", { name: "设置", exact: true });
  await settings.click();
  await expect(page.getByRole("dialog")).toHaveAccessibleName("设置");
  await page.keyboard.press("Escape");
  await expect(settings).toBeFocused();
});

test("a failed simulation keeps keyboard focus on the run button", async ({ page }) => {
  await page.goto("/#relay");
  await page.getByRole("tab", { name: "班级实验场" }).click();
  await page.route("**/api/v1/classes/*/twin", (route) =>
    route.fulfill({ status: 503, json: { ok: false, error: { code: "SERVICE_UNAVAILABLE", message: "暂时不可用" } } }),
  );
  const run = page.getByRole("button", { name: "运行模拟" });
  await run.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(run).toBeFocused();
});
