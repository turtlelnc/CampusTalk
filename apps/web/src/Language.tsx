import { Languages } from "lucide-react";
import { languageSetting, languages, selectLanguage, tr } from "./i18n";

export function Language() {
  return (
    <label className="language">
      <Languages aria-hidden="true" />
      <select
        aria-label={tr("语言")}
        value={languageSetting()}
        onChange={(event) => selectLanguage(event.target.value)}
      >
        <option value="auto">{tr("跟随系统")}</option>
        {Object.entries(languages).map(([code, name]) => (
          <option key={code} value={code} lang={code}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
