import { expect, test } from "@playwright/test";
test("install a prompt plugin, insert without sending, then disable", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "插件", exact: true }).click();
  await page.getByRole("button", { name: "添加插件" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("名称").fill("每周复习");
  await dialog.locator("textarea").fill("请帮助整理本周复习计划");
  await dialog.getByText("保存").click();
  await expect(page.getByRole("switch", { name: "每周复习" })).toBeChecked();
  await page.getByRole("button", { name: "新会话" }).click();
  await page.getByRole("button", { name: "每周复习" }).click();
  await expect(page.getByLabel("消息", { exact: true })).toHaveValue(
    "请帮助整理本周复习计划",
  );
  await page.getByRole("button", { name: "插件", exact: true }).click();
  await page.getByRole("switch", { name: "每周复习" }).click();
  await expect(
    page.getByRole("switch", { name: "每周复习" }),
  ).not.toBeChecked();
});

test("importing a manifest cannot overwrite an installed plugin", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "插件", exact: true }).click();
  const add = page.getByRole("button", { name: "添加插件" });
  const file = {
    name: "plugin.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({ name: "quiz", prompt: "Draft a quiz" }),
    ),
  };
  const input = page.getByLabel("导入 plugin.json");
  await add.click();
  await input.setInputFiles(file);
  await expect(page.getByRole("dialog").locator("textarea")).toHaveValue(
    "Draft a quiz",
  );
  await page.getByRole("dialog").getByText("保存").click();
  await expect(page.getByRole("switch", { name: "quiz" })).toBeChecked();
  await add.click();
  const warning = page.waitForEvent("dialog");
  page.once("dialog", (d) => d.accept());
  await input.setInputFiles(file);
  expect((await warning).message()).toBe("名称已存在");
  await expect(page.getByRole("dialog").locator("textarea")).toHaveValue("");
});
