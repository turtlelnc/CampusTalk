import { expect, test } from "vitest";
import { browserLocale, gatewayMessage } from "./i18n";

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
