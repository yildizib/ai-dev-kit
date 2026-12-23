import type { Status } from './task-core/types.ts'

/** Soft pill fills with dark ink, so they read on a light and a dark theme. */
export const STAGE: Record<Status, { fill: string; ink: string; dot: string }> = {
  created: { fill: '#e9e9ec', ink: '#3f3f46', dot: '#9ca3af' },
  in_progress: { fill: '#f7e06b', ink: '#3d3200', dot: '#e0b400' },
  blocked: { fill: '#f6bdb6', ink: '#651a12', dot: '#e5534b' },
  completed: { fill: '#bfe5cc', ink: '#12432a', dot: '#3fa66b' },
  cancelled: { fill: '#d9d9dd', ink: '#71717a', dot: '#a1a1aa' },
}

const FONT = '-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif'

const escapeXml = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const channels = (hex: string): number[] =>
  [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) || 0)

/** Mixes a #rrggbb color towards another; `part` is how much of `to` is in it. */
export function mix(from: string, to: string, part: number): string {
  const b = channels(to)
  return `#${channels(from)
    .map((v, i) => Math.round(v + ((b[i] ?? 0) - v) * part))
    .map(v => v.toString(16).padStart(2, '0'))
    .join('')}`
}

export type Drawing = { source: string; width: number; height: number }

const PILL_HEIGHT = 22

/** A rounded pill sized to its words; `ring` marks one that is switched on. */
export function pill(
  label: string,
  fill: string,
  ink: string,
  options: { ring?: boolean; minWidth?: number } = {},
): Drawing {
  let text = 0
  for (const c of label) {
    if (c > '\u2e80') text += 12
    else if (/[MWmw@%]/.test(c)) text += 9.5
    else if (/[A-Z0-9]/.test(c)) text += 7.6
    else if (/[ijlt.,'|fr :;]/.test(c)) text += 4
    else text += 6.6
  }
  const width = Math.max(options.minWidth ?? 0, Math.ceil(text + 20))
  const ring = options.ring ? ` stroke="${ink}" stroke-width="1.5"` : ''
  return {
    width,
    height: PILL_HEIGHT,
    source: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${PILL_HEIGHT}" viewBox="0 0 ${width} ${PILL_HEIGHT}"><rect x="1" y="1" width="${width - 2}" height="${PILL_HEIGHT - 2}" rx="10" fill="${fill}"${ring}/><text x="${width / 2}" y="15.2" text-anchor="middle" font-family="${FONT}" font-size="12" font-weight="500" fill="${ink}">${escapeXml(label)}</text></svg>`,
  }
}

/** The round mark at the head of a row: empty, half, barred, ticked or crossed. */
export function mark(status: Status): Drawing {
  const { dot } = STAGE[status]
  const ring = (fill: string) =>
    `<circle cx="9" cy="9" r="7.5" fill="${fill}" stroke="${dot}" stroke-width="1.5"/>`
  const stroke = 'fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"'
  const body: Record<Status, string> = {
    created: ring('none'),
    in_progress: `${ring('none')}<path d="M9 4.5a4.5 4.5 0 0 1 0 9z" fill="${dot}"/>`,
    blocked: `${ring(dot)}<path d="M5.8 9h6.4" stroke="#ffffff" ${stroke}/>`,
    completed: `${ring(dot)}<path d="M5.6 9.3l2.3 2.3 4.5-4.9" stroke="#ffffff" ${stroke}/>`,
    cancelled: `${ring('none')}<path d="M6.3 6.3l5.4 5.4M11.7 6.3l-5.4 5.4" stroke="${dot}" ${stroke}/>`,
  }
  return {
    width: 18,
    height: 18,
    source: `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18">${body[status]}</svg>`,
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** For a column: the time for today, the day for anything older. */
export function short(iso: string | undefined, now: number): string {
  const d = new Date(iso ?? NaN)
  if (Number.isNaN(d.getTime())) return '—'
  const today = new Date(now)
  if (d.toDateString() === today.toDateString()) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  }
  const year = d.getFullYear() === today.getFullYear() ? '' : ` ${d.getFullYear()}`
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year}`
}

/** For the details: the full local time, `19 Dec 2026, 02:59`. */
export function stamp(iso: string | undefined): string {
  const d = new Date(iso ?? NaN)
  if (Number.isNaN(d.getTime())) return '—'
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`
}

/** How long between two times: `45s`, `12m`, `3h 5m`, `2d 4h`. */
export function took(from: string | undefined, to: string | undefined): string | undefined {
  const ms = Date.parse(to ?? '') - Date.parse(from ?? '')
  if (Number.isNaN(ms) || ms < 0) return undefined
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m`
  const hours = Math.floor(m / 60)
  if (hours < 24) return `${hours}h ${m % 60}m`
  return `${Math.floor(hours / 24)}d ${hours % 24}h`
}

/** The arrow at the end of a row that opens a page of its own. */
export const chevron: Drawing = {
  width: 12,
  height: 12,
  source:
    '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 12 12"><path d="M4.5 2.5L8 6l-3.5 3.5" fill="none" stroke="#9ca3af" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
}
