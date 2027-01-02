import { expect, type Page, type Locator } from "@playwright/test";
export const account = (name: string) => name + "_" + process.env.CT_RUN;
export const button = (page: Page | Locator, name: string) =>
  page.getByRole("button", { name, exact: true });
export const field = (page: Page | Locator, name: string) =>
  page.getByLabel(name, { exact: true });
export const tab = (page: Page, name: string) =>
  page.getByRole("tab", { name, exact: true });
export async function login(page: Page, name: string, route = "/#relay") {
  await page.goto(route);
  await page.locator("input[name=username]").fill(account(name));
  await page.locator("input[name=password]").fill(process.env.CT_PASSWORD!);
  await button(page, "登录").click();
  await expect(page.locator("main")).toBeVisible();
  await expect(page.locator(".notice")).toHaveCount(0);
}
export async function createClass(page: Page, name: string) {
  await button(page, "创建班级").click();
  const modal = page.getByRole("dialog");
  await field(modal, "班级名称").fill(name);
  await button(modal, "创建班级").click();
  await expect(modal).toHaveCount(0);
  await expect(page.locator(".relayTop option:checked")).toContainText(name);
  await expect(button(page, "班级成员")).toBeVisible();
}
export async function addMember(
  page: Page,
  name: string,
  label: string,
  role = "MEMBER",
) {
  await button(page, "班级成员").click();
  const modal = page.getByRole("dialog");
  await modal.locator("summary").first().click();
  await field(modal, "校园账号").fill(account(name));
  await modal
    .getByRole("textbox", { name: "成员称呼", exact: true })
    .fill(label);
  await modal
    .getByRole("combobox", { name: "成员角色", exact: true })
    .selectOption(role);
  await button(modal, "添加成员").click();
  await expect(
    modal.locator("summary").filter({ hasText: label }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
}
