import { messages } from "./messages";

export const languages = {
  "zh-CN": "简体中文",
  "zh-TW": "繁體中文",
  "en-US": "English",
};
type Locale = keyof typeof languages;
type Preference = Locale | "auto";
const key = "campustalk.language";
export function browserLocale(tags: readonly string[]): Locale {
  for (const tag of tags) {
    if (/^en(-|$)/i.test(tag)) return "en-US";
    if (/^zh(-|$)/i.test(tag))
      return /^zh-(Hant|TW|HK|MO)(-|$)/i.test(tag) ? "zh-TW" : "zh-CN";
  }
  return "zh-CN";
}
function initial(): Preference {
  try {
    const saved = localStorage.getItem(key);
    if (saved && Object.hasOwn(languages, saved)) return saved as Locale;
  } catch {
    /* Session-only preference in restricted browsers. */
  }
  return "auto";
}
let preference = initial();
export const locale = () =>
  preference === "auto"
    ? browserLocale(globalThis.navigator?.languages ?? [])
    : preference;
export const languageSetting = () => preference;
export const snapshot = () => preference + "/" + locale();
export function subscribe(refresh: () => void) {
  window.addEventListener("languagechange", refresh);
  return () => window.removeEventListener("languagechange", refresh);
}
export function selectLanguage(value: string) {
  preference = Object.hasOwn(languages, value) ? (value as Locale) : "auto";
  try {
    localStorage.setItem(key, preference);
  } catch {
    /* Keep the in-memory selection. */
  }
  window.dispatchEvent(new Event("languagechange"));
}
export function tr(key: keyof typeof messages): string {
  const lang = locale();
  return lang === "zh-CN" ? key : messages[key][lang === "en-US" ? 0 : 1];
}

export function gatewayMessage(message: string) {
  return Object.hasOwn(messages, message)
    ? tr(message as keyof typeof messages)
    : message;
}
