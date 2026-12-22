import en from './locales/en'
import tr from './locales/tr'

type Key = keyof typeof en
const catalogs: Record<string, Record<Key, string>> = { en, tr }
let current = 'en'

/** Sets the UI language from the plugin option. Unknown values are ignored. */
export const setLang = (code: unknown): void => {
  const value = typeof code === 'string' ? code.trim().toLowerCase() : ''
  current = value in catalogs ? value : 'en'
}
export const lang = (): string => current

/** Looks up a message in the active language, falling back to English. */
export const t = (key: Key, vars?: Record<string, string | number>): string => {
  const text = catalogs[current]?.[key] ?? en[key]
  return vars === undefined ? text : text.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? ''))
}
