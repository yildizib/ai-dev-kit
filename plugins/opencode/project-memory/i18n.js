import { detectLang } from "./devkit-env.js"
import en from "./locales/en.js"
import tr from "./locales/tr.js"

const catalogs = { en, tr }

export const lang = detectLang(Object.keys(catalogs))

/** Looks up a message in the active language, falling back to English, then to the key itself. */
export function t(key, vars) {
  const text = catalogs[lang][key] ?? catalogs.en[key] ?? key
  return vars ? text.replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? "")) : text
}
