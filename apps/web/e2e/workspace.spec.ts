import { test, expect, type Page } from "@playwright/test";
function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}
const success = (data: unknown) => ({
  json: { request_id: "req", ok: true, data },
});
test("space, chart, form, table, revision conflict and fact lifecycle", async ({
  page,
}) => {
  await page.goto("/#spaces");
  await expect(page.locator(".point")).toHaveCount(8);
  await page.locator(".point span").last().focus();
  await expect(page.getByText("92%", { exact: true })).toBeVisible();
  await button(page, "编辑").first().click();
  await page.getByLabel("错题数").fill("7");
  await page
    .getByRole("dialog")
    .getByText("编辑", { exact: true })
    .last()
    .click();
  await expect(
    page.locator("tbody tr").first().locator("td").nth(1),
  ).toHaveText("7");
  await page.getByLabel("复习内容").fill("巩固");
  await page.getByLabel("日期", { exact: false }).last().fill("2027-01-01");
  await button(page, "保存").click();
  await expect(page.getByLabel("复习内容")).toHaveValue("巩固");
  await page.locator(".queue .review").first().click();
  await page.getByText("来源编号与版本", { exact: true }).click();
  await expect(page.getByText(/hw-0/)).toBeVisible();
  let writes = 0;
  await page.route("**/facts/f0/resolve", (route) => {
    writes++;
    return route.fulfill({
      status: 409,
      json: {
        ok: false,
        request_id: "r",
        error: { code: "CONFLICT", message: "stale", retryable: false },
      },
    });
  });
  await button(page, "确认").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "版本冲突",
  );
  expect(writes).toBe(1);
  await page.unroute("**/facts/f0/resolve");
  await button(page, "确认").click();
  await expect(page.locator(".queue .review")).toHaveCount(2);
  await page.locator(".queue .review").first().click();
  await button(page, "更正").click();
  await page.getByLabel("学习记录").fill("调整至周四");
  await page.getByLabel("更正依据").fill("课表变更");
  await button(page, "提交更正").click();
  await expect(page.locator(".queue .review")).toHaveCount(1);
  await page.locator(".queue .review").first().click();
  await button(page, "拒绝").click();
  await expect(page.getByText("没有待确认的信息")).toBeVisible();
  await button(page, "信息与证据").click();
  for (const text of [
    "AI 推断 · 已确认",
    "调整至周四",
    "事实 · 有冲突",
    "计划 · 已取代",
  ])
    await expect(page.getByText(text).first()).toBeVisible();
});
test("sessions, approvals, tools, clarification, cancellation and campus systems", async ({
  page,
}) => {
  await page.goto("/");
  await button(page, "新会话").click();
  const send = async (text: string) => {
    await page.getByLabel("消息", { exact: true }).fill(text);
    await button(page, "发送").click();
  };
  await send("审批");
  await expect(page.getByText(/调用工具 · msh.analytics.query/)).toHaveCount(0);
  await page.getByText("操作详情", { exact: true }).click();
  await expect(page.getByText(/rule_version/)).toBeVisible();
  await button(page, "批准操作").click();
  await expect(page.locator(".assistant")).toHaveCount(1);
  await send("补充");
  await page.getByLabel("需要查询哪个班级？").fill("三班");
  await button(page, "提交补充").click();
  await expect(page.locator(".assistant")).toHaveCount(2);
  await send("补充");
  await button(page, "停止任务").click();
  await expect(page.getByText(/已停止/)).toBeVisible();
  await page.getByText("设置", { exact: true }).click();
  await button(page, "校园集成").click();
  await expect(page.getByText("学校信息")).toBeVisible();
  await button(page, "审批").click();
  await expect(page.locator(".user")).toHaveCount(3);
});
test("mobile navigation, reduced motion, keyboard, network recovery, empty space", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#spaces");
  await expect(page.getByText("知识点复习跟踪")).toBeVisible();
  expect(
    await page
      .locator("main")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBeTruthy();
  await button(page, "切换导航").click();
  await button(page, "创建空间").click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  if (!(await button(page, "创建空间").isVisible()))
    await button(page, "切换导航").click();
  await button(page, "创建空间").click();
  await page.getByLabel("名称").fill("新建跟踪");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "新建跟踪" })).toBeVisible();
  await expect(page.getByText(/还没有视图/)).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText(/网络已断开/)).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText(/网络已断开/)).toHaveCount(0);
  await button(page, "切换导航").click();
  await button(page, "数学复习跟踪").click();
  await expect(page.getByText("作业正确率趋势")).toBeVisible();
});
test("loading, invalid payload retry, safe unknown component", async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    "**/auth/me",
    async (route) => {
      await gate;
      await route.fulfill(success({}));
    },
    { times: 1 },
  );
  await page.route("**/spaces/math/views", async (route) => {
    const body = await (await route.fetch()).json();
    body.data.items[0].type = "constructorX";
    body.data.items[1].title = "<script>alert(1)</script>";
    await route.fulfill({ json: body });
  });
  await page.goto("/#spaces");
  await expect(page.getByText("加载中…")).toBeVisible();
  release();
  await expect(page.getByRole("alert")).toContainText("不符合约定");
  await button(page, "重试").click();
  await expect(page.getByText(/暂不支持/)).toBeVisible();
  await expect(page.locator("article script")).toHaveCount(0);
});
test("expired event history restores snapshot and resumes with cursor", async ({
  page,
}) => {
  const t = { id: "restore", status: "running" };
  await page.route("**/tasks", (route) =>
    route.fulfill(success({ items: [t], next_cursor: null })),
  );
  await page.route("**/tasks/restore", (route) =>
    route.fulfill(success({ ...t, last_seq: 8 })),
  );
  let calls = 0,
    cursor = "";
  await page.route("**/tasks/restore/events", (route) => {
    if (!calls++) return route.fulfill({ status: 410 });
    cursor = route.request().headers()["last-event-id"];
    const frame = (seq: number, event: string) =>
      "id: " +
      seq +
      "\nevent: " +
      event +
      "\ndata: " +
      JSON.stringify({
        task_id: "restore",
        seq,
        timestamp: new Date().toISOString(),
        payload: { tool_id: "test" },
      }) +
      "\n\n";
    return route.fulfill({
      contentType: "text/event-stream",
      body:
        frame(8, "tool.started") +
        frame(9, "tool.started").repeat(2) +
        frame(10, "task.completed"),
    });
  });
  await page.goto("/");
  await page.getByText("任务中心").click();
  await expect(page.getByRole("heading", { name: "已完成" })).toBeVisible();
  expect(cursor).toBe("8");
  await expect(page.getByText(/调用工具/)).toHaveCount(0);
});
test("view action retries keep a stable id only for unchanged arguments", async ({
  page,
}) => {
  const ids: string[] = [];
  await page.route("**/views/entry/actions", (route) => {
    const data = route.request().postDataJSON();
    ids.push(data.client_action_id);
    return route.fulfill({
      status: 503,
      json: {
        request_id: "r",
        ok: false,
        error: { code: "UNAVAILABLE", message: "暂时不可用", retryable: true },
      },
    });
  });
  await page.goto("/#spaces");
  const input = page.getByLabel("复习内容");
  await input.fill("第一次");
  await page.getByLabel("日期").last().fill("2027-01-01");
  for (let i = 0; i < 3; i++) {
    if (i === 2) await input.fill("另一次");
    await button(page, "保存").click();
    await expect(page.getByText("暂时不可用")).toBeVisible();
  }
  expect(ids[0]).toBeTruthy();
  expect(ids[1]).toBe(ids[0]);
  expect(ids[2]).not.toBe(ids[0]);
});
test("live schema, fact and view events refetch the workspace independently", async ({
  page,
}) => {
  let n = 0;
  const t = { id: "changes", status: "running" };
  await page.route("**/tasks", (route) =>
    route.fulfill(success({ items: [t], next_cursor: null })),
  );
  await page.route("**/tasks/changes/events", (route) => {
    const event = [
      "schema.updated",
      "facts.updated",
      "view.updated",
      "task.completed",
    ][n++];
    const payload = {
      space_id: "math",
      schema_id: "study",
      view_id: "work",
      revision: n,
      version: n,
    };
    return route.fulfill({
      contentType: "text/event-stream",
      body:
        "id: " +
        n +
        "\nevent: " +
        event +
        "\ndata: " +
        JSON.stringify({
          task_id: t.id,
          seq: n,
          timestamp: new Date().toISOString(),
          payload,
        }) +
        "\n\n",
    });
  });
  await page.route("**/views/work/data", (route) =>
    route.fulfill(
      success({
        items: [{ id: "r", values: { work0: 100 + n } }],
        next_cursor: null,
      }),
    ),
  );
  await page.goto("/#spaces");
  for (const value of [101, 102, 103])
    await expect(page.locator(".metric strong").first()).toContainText(
      String(value),
    );
});
test("session expiry, sign in, sign out", async ({ page }) => {
  let logged = false;
  await page.route("**/auth/*", (route) => {
    const path = route.request().url().split("/").pop();
    if (path !== "me") logged = path === "login";
    if (!logged && path === "me")
      return route.fulfill({
        status: 401,
        json: {
          ok: false,
          request_id: "req",
          error: {
            code: "UNAUTHENTICATED",
            message: "登录失效",
            retryable: false,
          },
        },
      });
    return route.fulfill(success({ id: "teacher", name: "测试教师" }));
  });
  await page.goto("/");
  await page.getByLabel("校园账号").fill("test");
  await page.getByLabel("密码").fill("test-input");
  await button(page, "登录").click();
  await button(page, "退出登录").click();
  await expect(page.getByLabel("校园账号")).toBeVisible();
});
test("validated chart variants and inert markdown", async ({ page }) => {
  let type = "bar";
  await page.route(/\/views\/trend$/, async (route) => {
    const body = await (await route.fetch()).json();
    body.data.chart_type = type;
    await route.fulfill({ json: body });
  });
  await page.route("**/spaces/math/views", async (route) => {
    const body = await (await route.fetch()).json();
    body.data.items.find((v: { id: string }) => v.id === "entry").type = "text";
    await route.fulfill({ json: body });
  });
  await page.route(/\/views\/entry$/, async (route) => {
    const body = await (await route.fetch()).json();
    body.data.type = "text";
    await route.fulfill({ json: body });
  });
  await page.route("**/views/entry/data", (route) =>
    route.fulfill(
      success({
        items: [
          {
            id: "r",
            values: {
              entry0:
                "**内容** <img src=x onerror=alert(1)> [链接](javascript:alert(1))",
              entry1: "2027-01-02",
            },
          },
        ],
        next_cursor: null,
      }),
    ),
  );
  await page.goto("/#spaces");
  await expect(page.locator(".plot rect")).toHaveCount(8);
  await expect(page.locator(".text strong")).toHaveText("内容");
  await expect(page.locator(".text img,.text a,.text script")).toHaveCount(0);
  type = "pie";
  await button(page, "刷新").click();
  await expect(page.locator(".pie circle")).toHaveCount(8);
});
test("chat uploads an attachment and submits only its server id", async ({
  page,
}) => {
  let attached: string[] = [];
  await page.route("**/api/v1/files", (route) =>
    route.fulfill(success({ id: "uploaded" })),
  );
  await page.route("**/sessions/*/messages", async (route) => {
    if (route.request().method() === "POST")
      attached = route.request().postDataJSON().attachments;
    await route.continue();
  });
  await page.goto("/");
  await page.locator("input[type=file]").setInputFiles({
    name: "homework.png",
    mimeType: "image/png",
    buffer: Buffer.from("fixture"),
  });
  await expect(page.getByText("homework.png")).toBeVisible();
  await page.getByLabel("消息", { exact: true }).fill("批改");
  await button(page, "发送").click();
  await expect.poll(() => attached).toEqual(["uploaded"]);
  await page.getByText("设置", { exact: true }).click();
  await expect(button(page, "MSH 作业")).toHaveCount(1);
  await expect(button(page, "MC 德育")).toHaveCount(1);
});

test("voice transcription leaves an editable unsent draft", async ({
  page,
}) => {
  await page.addInitScript(() => {
    class Dictation {
      onresult = (event: unknown) => {
        void event;
      };
      onend = () => {};
      start() {
        this.onresult({ results: [[{ transcript: "分析作业" }]] });
        this.onend();
      }
    }
    Object.defineProperty(window, "SpeechRecognition", { value: Dictation });
  });
  await page.goto("/");
  await button(page, "语音输入").click();
  await expect(page.getByLabel("消息", { exact: true })).toHaveValue(
    "分析作业",
  );
});

test("embedded MSH and MC workbenches remain reachable from the sidebar", async ({
  page,
}) => {
  await page.route("**/api/v1/workbenches/MSH", (route) =>
    route.fulfill(success({ url: "http://127.0.0.1:5999" })),
  );
  await page.route("**/api/v1/workbenches/MC", (route) =>
    route.fulfill(success({ url: "http://127.0.0.1:5999" })),
  );
  await page.route("http://127.0.0.1:5999/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><main>embedded workbench</main>",
    }),
  );
  await page.goto("/");
  await page.getByText("设置", { exact: true }).click();
  await button(page, "MSH 作业").click();
  await expect(page).toHaveURL(/#msh$/);
  await expect(page.getByTitle("MES-Homework")).toBeVisible();
  await expect(
    page
      .frameLocator('iframe[title="MES-Homework"]')
      .getByText("embedded workbench"),
  ).toBeVisible();
  await button(page, "MC 德育").click();
  await expect(page).toHaveURL(/#mc$/);
  await expect(page.getByTitle("MES-MoralScore")).toBeVisible();
  await expect(
    page
      .frameLocator('iframe[title="MES-MoralScore"]')
      .getByText("embedded workbench"),
  ).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/#mc$/);
  await expect(page.getByTitle("MES-MoralScore")).toBeVisible();
});
