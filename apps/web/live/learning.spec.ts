import { test, expect } from "@playwright/test";
import {
  account,
  addMember,
  button,
  createClass,
  field,
  login,
} from "./session";

test("teacher previews one publication, student retries, and linked parent sees scoped evidence", async ({
  browser,
  page,
}, testInfo) => {
  const mobile = {
    locale: "zh-CN",
    viewport: { width: 375, height: 812 },
    colorScheme: "dark",
    reducedMotion: "reduce",
    baseURL: "http://127.0.0.1:5282",
  } as const;
  const student = await browser.newPage(mobile);
  const parent = await browser.newPage(mobile);
  try {
    await login(page, "teacher");
    await createClass(page, "暂无反馈演练班");
    await addMember(page, "student", "小林");
    await createClass(page, "学习反馈演练班");
    await addMember(page, "student", "小林");
    await addMember(page, "peer", "小周");
    await button(page, "学习反馈").click();
    const classSelect = field(page, "选择班级");
    await classSelect.selectOption({ label: "学习反馈演练班" });
    const classId = await classSelect.inputValue();
    await button(page, "家长绑定").click();
    const dialog = page.getByRole("dialog");
    const studentId = await dialog
      .getByRole("combobox", { name: "学生", exact: true })
      .selectOption({ label: "小林" });
    await field(dialog, "家长账号").fill(account("parent"));
    await field(dialog, "我已按学校流程核验监护关系和接收账号").check();
    await button(dialog, "生成一次性邀请码").click();
    const code = dialog.locator("code");
    await expect(code).toHaveText(/^[a-f0-9]{32}$/);
    const invite = await code.innerText();
    await page.keyboard.press("Escape");
    await expect(button(page, "家长绑定")).toBeFocused();

    await login(parent, "parent", "/#learning");
    await field(parent, "教师核验后提供的一次性邀请码").fill(invite);
    await button(parent, "确认绑定").click();
    await expect(field(parent, "切换孩子")).toHaveText(/小林/);
    await expect(
      parent.getByRole("heading", { name: "暂无学习反馈" }),
    ).toBeVisible();

    await button(page, "发布反馈").click();
    for (const [label, value] of [
      ["来源引用", "虚构作业 1 · 第 2 题"],
      ["反馈标题", "方程重做"],
      ["知识点", "一元一次方程"],
      ["原题", "2x + 1 = 7"],
      ["原题参考数值", "3"],
      ["变式练习", "3x + 1 = 13"],
      ["变式参考数值", "4"],
      ["第一级提示", "先移项"],
      ["第二级提示", "两边除以未知数系数"],
      ["教师内部记录", "核对班级讲评计划"],
      ["学生行动建议", "先独立重做，再写出一个检查步骤"],
      ["家庭支持建议", "请孩子解释如何检验答案"],
    ])
      await field(dialog, label).fill(value);
    await field(dialog, "小林").check();
    await button(dialog, "预览三方内容").click();
    await expect(
      dialog.getByRole("region", { name: "预览三方内容" }),
    ).toBeVisible();
    await expect(dialog).toContainText("核对班级讲评计划");
    await expect(
      dialog.getByRole("heading", { name: "方程重做 · v1" }),
    ).toBeFocused();
    await page.screenshot({
      path: testInfo.outputPath("teacher-preview.png"),
      animations: "disabled",
    });
    await button(dialog, "确认发布").click();
    await expect(page.getByText("反馈已发布", { exact: true })).toBeVisible();

    await login(student, "student", "/#learning");
    const studentClass = field(student, "选择班级");
    await expect(studentClass).toHaveValue(classId);
    await expect(studentClass.locator("option:checked")).toContainText(
      "1 条未读",
    );
    const activity = student.locator(".learnRow");
    await expect(activity).toContainText("方程重做");
    await expect(activity).toContainText("2x + 1 = 7");
    await expect(activity).not.toContainText(
      /核对班级讲评计划|请孩子解释|先移项|3x \+/,
    );
    await button(activity, "给我提示").click();
    await expect(activity).toContainText("先移项");
    await expect(studentClass.locator("option:checked")).toHaveText(
      "学习反馈演练班",
    );
    await field(activity, "我的答案").fill("3");
    await button(activity, "提交答案").click();
    await expect(
      activity.getByRole("heading", { name: "解释错因" }),
    ).toBeVisible();
    await field(activity, "上次哪里出错了？这次怎么判断？").fill(
      "上次没有在等号两边做相同的运算。",
    );
    await button(activity, "记录思路").click();
    await expect(activity).toContainText("3x + 1 = 13");
    await field(activity, "我的答案").fill("4");
    await button(activity, "提交答案").click();
    await expect(activity).toContainText("待复习");
    await expect(activity).toContainText("复习时间");
    await student.screenshot({
      path: testInfo.outputPath("student-review.png"),
      animations: "disabled",
    });

    await button(parent, "刷新").click();
    const notice = parent.locator(".learnRow");
    await expect(notice).toContainText("请孩子解释如何检验答案");
    await expect(notice).toContainText("已独立重做");
    await expect(notice).not.toContainText(/核对班级讲评计划|2x \+|先移项/);
    await button(parent, "如何在家帮助复习？").click();
    await expect(parent.locator(".learnReply")).toContainText("方程重做");
    await parent.screenshot({
      path: testInfo.outputPath("parent-dashboard.png"),
      animations: "disabled",
      fullPage: true,
    });

    const feedUrl = "/api/v1/classes/" + classId + "/learning";
    const ownFeed = await parent.request.get(
      feedUrl + "?childId=" + studentId[0],
    );
    expect(ownFeed.status()).toBe(200);
    expect(
      (await parent.request.get(feedUrl + "?childId=other_student")).status(),
    ).toBe(403);
    expect((await parent.request.get("/api/v1/sessions")).status()).toBe(403);
    for (const client of [page, student, parent])
      expect(
        await client
          .locator("main")
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);

    await button(activity, "AI 复习").click();
    await expect(student.locator("textarea")).toHaveValue(/一元一次方程/);
    await expect(student.locator("textarea")).not.toHaveValue(
      /2x|小林|核对班级/,
    );

    await parent.setViewportSize({ width: 320, height: 720 });
    await parent.getByRole("combobox", { name: "语言" }).selectOption("en-US");
    await expect(
      parent.getByRole("heading", { name: "Child's learning" }),
    ).toBeVisible();
    expect(
      await parent
        .locator("main")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    const targets = await parent.locator(".familyBar").evaluate((bar) => {
      const select = bar.querySelector(".language select") as HTMLElement;
      const toggle = bar.querySelector("button") as HTMLElement;
      return { select: select.getBoundingClientRect().height, toggle: toggle.getBoundingClientRect().width };
    });
    expect(targets.select).toBeGreaterThanOrEqual(44);
    expect(targets.toggle).toBeGreaterThanOrEqual(44);
    await parent.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    await expect.poll(() => parent.locator("main").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const bar = await parent.locator(".familyBar").evaluate((node) => {
      const brand = node.querySelector(".brand") as HTMLElement;
      const language = node.querySelector(".language") as HTMLElement;
      const a = brand.getBoundingClientRect(), b = language.getBoundingClientRect();
      return {
        fits: brand.scrollWidth <= brand.clientWidth + 1,
        separate: a.right <= b.left || b.bottom <= a.top || b.right <= a.left || a.bottom <= b.top,
      };
    });
    expect(bar).toEqual({ fits: true, separate: true });
    await parent.evaluate(() => {
      document.documentElement.style.fontSize = "";
    });
    await parent
      .getByRole("combobox", { name: "Language" })
      .selectOption("zh-TW");
    await expect(button(parent, "如何在家幫助複習？")).toBeVisible();
    await parent.getByRole("combobox", { name: "語言" }).selectOption("zh-CN");
    await parent.getByText("管理绑定", { exact: true }).click();
    await button(parent, "解除绑定").click();
    await button(parent.getByRole("dialog"), "确认解除").click();
    await expect(field(parent, "切换孩子")).toHaveCount(0);
    expect(
      (await parent.request.get(feedUrl + "?childId=" + studentId[0])).status(),
    ).toBe(403);
  } finally {
    await student.close();
    await parent.close();
  }
});
