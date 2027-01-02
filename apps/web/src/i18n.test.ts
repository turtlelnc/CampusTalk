import { expect, test } from "vitest";
import { browserLocale, gatewayMessage } from "./i18n";
import { messages } from "./messages";
import { templates } from "../../api/src/relay/templates";

test("resolves script, region and browser preference order", () => {
  expect(browserLocale(["fr-FR", "en-GB", "zh-TW"])).toBe("en-US");
  expect(browserLocale(["zh-Hant-HK"])).toBe("zh-TW");
  expect(browserLocale(["zh-HK"])).toBe("zh-TW");
  expect(browserLocale(["zh-Hans-TW"])).toBe("zh-CN");
  expect(browserLocale([])).toBe("zh-CN");
});
test("unknown gateway messages are preserved verbatim", () => {
  expect(gatewayMessage("张三 90 分")).toBe("张三 90 分");
});
test("every template title, role and step label shown in Twin has translations", () => {
  const required = new Set<string>();
  for (const template of templates) {
    required.add(template.title);
    required.add(template.defaultRule.title);
    for (const role of template.roles) required.add(role);
    for (const step of template.defaultRule.steps) required.add(step.label);
  }
  for (const key of required) {
    const translated = (messages as Record<string, readonly [string, string]>)[key];
    expect(translated, key).toBeDefined();
    expect(translated[0].trim()).not.toBe("");
    expect(translated[1].trim()).not.toBe("");
  }
});
