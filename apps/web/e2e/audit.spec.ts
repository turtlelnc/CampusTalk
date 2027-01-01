import { test, expect } from "@playwright/test";
const reply = (data: unknown) => ({
  json: { ok: true, request_id: "test", data },
});
const pageOf = (items: unknown[]) => reply({ items, next_cursor: null });
test("configure a model in place with an unsent homework draft", async ({
  page,
}) => {
  let saved = false;
  await page.route("**/api/v1/models", (r) => {
    if (r.request().method() === "POST") {
      saved = true;
      return r.fulfill(reply({ id: "fixture" }));
    }
    return r.fulfill(
      pageOf(saved ? [{ id: "fixture", name: "Test model" }] : []),
    );
  });
  await page.route("**/model-providers", (r) =>
    r.fulfill(
      reply({
        items: [
          {
            provider: "compatible",
            toolCalling: false,
            baseURL: "https://example.invalid",
          },
        ],
      }),
    ),
  );
  await page.route("**/files", (r) => r.fulfill(reply({ id: "attachment" })));
  await page.goto("/");
  const message = page.getByLabel("消息", { exact: true });
  await message.fill("测试草稿");
  await page.locator("input[type=file]").setInputFiles({
    name: "test.png",
    mimeType: "image/png",
    buffer: Buffer.from("test"),
  });
  await expect(page.locator(".fileChip")).toBeVisible();
  await page.getByText("连接 AI 助手", { exact: true }).click();
  await page.getByLabel("模型 ID").fill("test");
  await page.getByLabel("API Key").fill("fixture-only");
  await page.getByText("保存模型").click();
  await expect(page.getByLabel("发送")).toBeEnabled();
  await expect(message).toHaveValue("测试草稿");
  await expect(page.locator(".fileChip")).toContainText("test.png");
});
test("existing duplicate names, task reload, empty evidence and returning to a draft", async ({
  page,
}) => {
  await page.route("**/api/v1/spaces", (r) =>
    r.fulfill(
      pageOf([
        { id: "a", name: "复习" },
        { id: "b", name: "复习" },
      ]),
    ),
  );
  for (const path of [
    "tasks",
    "spaces/*/views",
    "spaces/*/records",
    "spaces/*/pending",
    "spaces/*/schemas",
  ])
    await page.route("**/api/v1/" + path, (r) => r.fulfill(pageOf([])));
  await page.goto("/");
  await page.getByText("任务中心").click();
  await page.reload();
  await page.getByText("前往 AI 会话").click();
  await page.getByLabel("创建空间").click();
  await page.getByLabel("名称").fill(" 复习 ");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("已有同名空间");
  await page.keyboard.press("Escape");
  await expect(page.getByText(/已有同名空间/)).toHaveCount(0);
  await page.getByText("复习 · 2", { exact: true }).click();
  await page.getByText("信息与证据").click();
  await page.getByText("向 AI 描述学习情况").click();
  const message = page.getByLabel("消息", { exact: true });
  await expect(message).toHaveValue(/复习 · 2/);
  await message.fill("草稿 B");
  await page.getByText("设置", { exact: true }).click();
  await page.getByText("模型提供商", { exact: true }).first().click();
  await page.locator("nav").getByText("AI 会话").click();
  await expect(message).toHaveValue("草稿 B");
  await page.getByText("返回空间 · 复习 · 2").click();
  await expect(page.locator("h1")).toHaveText("复习 · 2");
});
test("don't copy a consumed invitation even before polling", async ({
  page,
}) => {
  const expiresAt = new Date(Date.now() + 3600000).toISOString();
  let active = true;
  await page.route("**/api/v1/school", (r) =>
    r.fulfill({
      ...reply({ name: "学校", admin: true, canBind: false }),
      headers: { "X-Invite-Expires": active ? expiresAt : "inactive" },
    }),
  );
  await page.route("**/school/invite", (r) =>
    r.fulfill(reply({ code: "ABCDEF0123456789", expiresAt })),
  );
  await page.goto("/");
  await page.getByText("设置", { exact: true }).click();
  await page.getByText("校园集成").click();
  await page.getByText("生成邀请码", { exact: true }).click();
  await expect(page.locator(".invite")).toBeVisible();
  active = false;
  await page.getByLabel("复制邀请码").click();
  await expect(page.getByText("邀请码已使用")).toBeVisible();
  await expect(page.locator(".invite")).toHaveCount(0);
});
test("generated required values remain reviewable while unconfirmed", async ({
  page,
}) => {
  await page.route("**/views/table/data", (r) =>
    r.fulfill(
      pageOf([
        {
          id: "row1",
          values: { table0: "练习", table2: 80, table3: "2027-01-02" },
          facts: [
            {
              id: "pending1",
              subject_id: "row1",
              field_id: "table1",
              value: 5,
              kind: "fact",
              status: "pending",
              schema_version: 1,
              revision: 1,
              dependencies: [],
              evidence: [{ source_type: "user_message", source_id: "m1" }],
            },
          ],
        },
      ]),
    ),
  );
  await page.goto("/#spaces");
  const cell = page.locator("tbody tr").first().locator("td").nth(1);
  await expect(cell).toContainText("5");
  await expect(cell).toContainText("事实 · 待确认");
});
test("chat reload keeps the session and renders only inert markdown", async ({
  page,
}) => {
  await page.route("**/sessions", (r) =>
    r.fulfill(pageOf([{ id: "qa", title: "记录核对" }])),
  );
  await page.route("**/sessions/qa/messages", (r) =>
    r.fulfill(
      pageOf([
        {
          id: "a",
          role: "assistant",
          content: `|内容|
|---|
|**张同学**|

<img src=x onerror=alert(1)>`,
        },
        { id: "b", role: "assistant", content: "<｜｜DSML｜｜ calls>" },
      ]),
    ),
  );
  await page.goto("/");
  await page.getByText("记录核对", { exact: true }).click();
  await page.reload();
  await expect(page.locator(".assistant tbody strong")).toHaveText("张同学");
  await expect(page.locator(".assistant img")).toHaveCount(0);
  await expect(page.locator(".assistant").last()).toContainText(
    "工具指令未执行",
  );
});
