import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Rule } from '../types'
import { setLang, t } from './i18n'

const PANE = 'mask'
const STORE_KEY = 'rules'

// Change the tag when Rule changes: it declines what an earlier version stored.
const rulesAtom = atom({ plugin: 'mask', key: 'rules' } as const, [], { shape: 'rules-1' })
const nonce = atom({ plugin: 'mask', key: 'nonce' } as const, 0)

// "a -> B; c" => term rules (the userConfig field)
export const parseTerms = (raw: unknown): Rule[] =>
  (typeof raw === 'string' ? raw : '')
    .split(/[;\n]/)
    .map(x => x.trim())
    .filter(Boolean)
    .map(x => parseEntry(x))
    .filter((r): r is Rule => typeof r !== 'string')

// "ali veli -> MÜŞTERİ_1", "Proje Atlas", "/ABC-\d+/ -> [PROJE]"
export const parseEntry = (raw: string): Rule | string => {
  const text = raw.trim()
  const i = text.indexOf('->')
  const from = (i < 0 ? text : text.slice(0, i)).trim()
  const to = (i < 0 ? '' : text.slice(i + 2).trim()) || '[MASKED:TERM]'
  if (!from) return t('rule.empty')
  const m = /^\/(.+)\/([a-z]*)$/.exec(from)
  if (m === null) return { kind: 'term', from, to }
  try {
    const re = new RegExp(m[1] ?? '', 'u')
    if (re.test('')) return t('rule.matchesEmpty')
  } catch (err) {
    return t('rule.invalidPattern', { message: (err as Error).message })
  }
  return { kind: 'pattern', from, to }
}

const compile = (r: Rule): RegExp | undefined => {
  try {
    if (r.kind === 'term') return new RegExp(esc(r.from), 'giu')
    const m = /^\/(.+)\/([a-z]*)$/.exec(r.from)
    if (m === null) return undefined
    const flags = new Set(`${m[2] ?? ''}gu`.split(''))
    return new RegExp(m[1] ?? '', [...flags].join(''))
  } catch {
    return undefined
  }
}

const SECRET_FILE =
  /(^|\/)(\.env(\.[\w.-]+)?|id_(rsa|dsa|ed25519|ecdsa)|[^/]*\.(pem|p12|pfx|key|p8|jks|keystore)|credentials(\.json)?|\.npmrc|\.netrc|\.pgpass|\.git-credentials|kubeconfig)$/i
// Best effort: looks at every word of a shell command, so `cat ~/.npmrc` or `cp key.pem x` are caught too.
const touchesSecretFile = (command: string): boolean =>
  command.split(/[\s"'=;|&()<>`$]+/).some(word => word !== '' && SECRET_FILE.test(word))

// For a Grep "glob" filter: the same names as SECRET_FILE, written as patterns (".env*", "*.pem").
const SECRET_GLOB =
  /(\.env|id_(rsa|dsa|ed25519|ecdsa)|\.(pem|p12|pfx|key|p8|jks|keystore)\b|credentials|\.npmrc|\.netrc|\.pgpass|\.git-credentials|kubeconfig)/i

// The real path behind a symlink, or undefined when it cannot be resolved (then only the given name counts).
const resolveLink = async ($: EngineInterface, path: string): Promise<string | undefined> => {
  try {
    const r = await $.process.run(['realpath', path], { timeoutMs: 3000 })
    const out = typeof r.stdout === 'string' ? r.stdout.trim() : ''
    return r.exitCode === 0 && out !== '' ? out : undefined
  } catch {
    return undefined
  }
}

// A symlink with an innocent name can point at a secret file, so the resolved path is checked too.
const guard = async ($: EngineInterface, path: string) => {
  if (SECRET_FILE.test(path)) return { deny: t('deny.secretFile', { path }) }
  const real = await resolveLink($, path)
  return real !== undefined && SECRET_FILE.test(real) ? { deny: t('deny.secretFile', { path }) } : undefined
}

const luhn = (digits: string): boolean => {
  let sum = 0
  let dbl = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48
    if (dbl) { d *= 2; if (d > 9) d -= 9 }
    sum += d
    dbl = !dbl
  }
  return sum % 10 === 0
}

const isTckn = (s: string): boolean => {
  if (!/^[1-9]\d{10}$/.test(s)) return false
  const d = s.split('').map(Number)
  const g = (i: number): number => d[i] ?? 0
  const odd = g(0) + g(2) + g(4) + g(6) + g(8)
  const even = g(1) + g(3) + g(5) + g(7)
  const c10 = (((odd * 7 - even) % 10) + 10) % 10
  const c11 = d.slice(0, 10).reduce((x, y) => x + y, 0) % 10
  return g(9) === c10 && g(10) === c11
}

const esc = (s: string) =>
  s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[iİıI]/g, '[iİıI]')

// Turkish letters may arrive broken from PDFs (İ, ı, Ş ... become "?"), so keyword letters accept "?" too.
const TWMAP: Record<string, string> = {
  i: '[iİıI?]', ı: '[iİıI?]', s: '[sşSŞ?]', ş: '[sşSŞ?]', g: '[gğGĞ?]', ğ: '[gğGĞ?]',
  c: '[cçCÇ?]', ç: '[cçCÇ?]', o: '[oöOÖ?]', ö: '[oöOÖ?]', u: '[uüUÜ?]', ü: '[uüUÜ?]',
}
const tw = (w: string) =>
  w.replace(/[a-zçğıöşü]/gi, c => TWMAP[c.toLowerCase()] ?? c).replace(/ /g, '\\s+')
const alt = (words: string[]) => words.map(tw).join('|')

const BLOCK_HEAD = new RegExp(
  `^[ \\t]*(?:${alt(['fatura sahibi', 'fatura adresi', 'teslimat adresi', 'alici', 'gonderici', 'musteri bilgileri', 'bill to', 'ship to', 'sold to', 'billing address', 'shipping address', 'customer'])})[ \\t]*:?[ \\t]*$`,
  'iu',
)
const BLOCK_STOP = new RegExp(
  `^\\s*(?:${alt(['vergi', 'tax', 'aciklama', 'description', 'defter', 'toplam', 'tarih', 'fatura no', 'odeme', 'urun', 'miktar', 'total', 'item', 'qty'])})`,
  'iu',
)

// "FATURA SAHİBİ" gibi bir başlıktan sonra gelen ad ve adres satırlarını tek etiketle değiştirir.
const maskBlocks = (text: string): string => {
  const lines = text.split('\n')
  const out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    out.push(lines[i] ?? '')
    if (!BLOCK_HEAD.test(lines[i] ?? '')) continue
    let j = i + 1
    while (j < lines.length && j - i <= 5) {
      const l = (lines[j] ?? '').trim()
      if (l === '' || l.length > 80 || BLOCK_STOP.test(l) || l.includes('[MASKED:')) break
      j++
    }
    if (j > i + 1) {
      out.push('[MASKED:CONTACT]')
      i = j - 1
    }
  }
  return out.join('\n')
}

const NAME_LABEL = new RegExp(
  `((?:^|[\\s,;(|])(?:${alt(['ad soyad', 'adi soyadi', 'musteri', 'musteri adi', 'alici', 'gonderen', 'hesap sahibi', 'kart sahibi', 'fatura sahibi', 'teslim alan', 'customer name', 'customer', 'full name', 'recipient', 'account holder', 'card holder'])})[ \\t]*[:=][ \\t]*)([^\\n]{1,60})`,
  'gimu',
)
const NAME_WORDS = /^[\p{Lu}?][\p{L}'.-]*(?:[ \t]+[\p{Lu}?][\p{L}'.-]*){0,2}/u
const ADDR_LABEL = new RegExp(`((?:^|[\\s,;(|])(?:${alt(['adres', 'address', 'teslimat adresi', 'fatura adresi', 'ev adresi', 'is adresi'])})\\p{L}*[ \\t]*[:=][ \\t]*)([^\\n]{3,140})`, 'gimu')
const STREET = new RegExp(
  `[\\p{Lu}\\d][\\p{L}\\d.'-]*(?:[ \\t]+[\\p{L}\\d.'-]+){0,3}[ \\t]+(?:[Mm]ah(?:alle(?:si)?)?|MAH|[Cc]ad(?:de(?:si)?)?|CAD|[Ss]ok(?:ak|a[gğ][ıi?])?|SOK|SOKAK|[Bb]ulvar[ıi?]|BULVAR|[Bb]lv)\\.?(?![\\p{L}])[^\\n]*`,
  'gu',
)
const ID_LABEL = new RegExp(
  `((?:${alt(['musteri', 'abone', 'hesap', 'sozlesme', 'police', 'sicil', 'sgk', 'ehliyet', 'mersis', 'tesisat', 'hasta', 'protokol'])})[ \\t]*(?:${alt(['no', 'numarasi'])})\\.?[ \\t]*[:=]?[ \\t]*)([A-Z0-9][A-Z0-9-]{4,})`,
  'giu',
)
const USER_LABEL = new RegExp(`((?:${alt(['kullanici adi', 'username', 'user name'])})[ \\t]*[:=][ \\t]*["']?)[^\\s"',;]{2,}`, 'giu')

// Etiketli ad/adres, hesap numaraları, MAC, cüzdan, koordinat gibi ek veri türleri.
const maskMore = (input: string): string => {
  const tag = (k: string) => `[MASKED:${k}]`
  let t = maskBlocks(input)
  t = t.replace(NAME_LABEL, (all, lead: string, value: string) => {
    const m = NAME_WORDS.exec(value)
    return m === null ? all : `${lead}${tag('PERSON')}${value.slice(m[0].length)}`
  })
  t = t.replace(ADDR_LABEL, (_all, lead: string) => `${lead}${tag('ADDRESS')}`)
  t = t.replace(STREET, tag('ADDRESS'))
  t = t.replace(/((?:posta\s*kodu|zip(?:\s*code)?|postal\s*code)\s*[:=]?\s*)\d{5}(?!\d)/giu, `$1${tag('ADDRESS')}`)
  t = t.replace(ID_LABEL, (all, lead: string, value: string) => (/\d/.test(value) ? `${lead}${tag('ID')}` : all))
  t = t.replace(USER_LABEL, `$1${tag('USER')}`)
  t = t.replace(/\b(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b/g, tag('MAC'))
  t = t.replace(/\b0x[a-fA-F0-9]{40}\b|\bbc1[a-z0-9]{25,60}\b/g, tag('WALLET'))
  t = t.replace(/(?<![\d.])-?\d{1,3}\.\d{4,}\s*,\s*-?\d{1,3}\.\d{4,}(?![\d.])/g, tag('LOCATION'))
  t = t.replace(/\b((?:[Ss]wift|SWIFT|[Bb]ic|BIC)(?:\s*(?:kodu|code))?\s*[:=]?\s*)[A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?\b/g, `$1${tag('BIC')}`)
  t = t.replace(/([?&](?:token|access_token|api_?key|key|sig|signature|secret|password|pwd|auth)=)[^&\s"']{6,}/gi, `$1${tag('SECRET')}`)
  t = t.replace(/((?:son\s*kullanma|skt|expiry|exp\s*date|expires?)\s*(?:tarihi)?\s*[:=]?\s*)(?:0[1-9]|1[0-2])\s*[/-]\s*(?:\d{2}|\d{4})(?!\d)/giu, `$1${tag('EXPIRY')}`)
  return t
}

export const maskText = (input: string, rules: readonly Rule[] = []): string => {
  let t = input
  const tag = (k: string) => `[MASKED:${k}]`

  t = t.replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, tag('PRIVATE_KEY'))
  t = t.replace(/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}\b/g, tag('JWT'))
  t = t.replace(/\b(?:sk-ant-[\w-]{16,}|sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[\w]{30,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|AIza[\w-]{35})\b/g, tag('API_KEY'))
  t = t.replace(/\b(Bearer\s+)[A-Za-z0-9._~+\/-]{16,}=*/gi, `$1${tag('TOKEN')}`)
  t = t.replace(
    /\b((?:[A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|ACCESS_?KEY|PRIVATE_?KEY)[A-Z0-9_]*)\s*[=:]\s*["']?)([^\s"']{6,})/gi,
    `$1${tag('SECRET')}`,
  )
  const KW = '(?:[şŞsS][iİıI]fre\\p{L}*|parola\\p{L}*|pin|password|passwd|pass|pwd|secret|token)'
  t = t.replace(new RegExp(`(?<![\\p{L}\\d_])(${KW}\\s*[:=]\\s*["']?)([^\\s"']{4,})`, 'giu'), `$1${tag('SECRET')}`)
  t = t.replace(new RegExp(`(?<![\\p{L}\\d_])(${KW}[ \\t]+["']?)(?=[^\\s"']*\\d)([^\\s"']{4,})`, 'giu'), `$1${tag('SECRET')}`)
  t = t.replace(/\b([a-z][a-z0-9+.-]*:\/\/[^\s:@\/]+:)[^\s@\/]+@/gi, `$1${tag('PASSWORD')}@`)
  t = t.replace(/\b(?:[sr]k_(?:live|test)_[A-Za-z0-9]{16,}|npm_[A-Za-z0-9]{36}|SG\.[\w-]{16,}\.[\w-]{16,}|glpat-[\w-]{20,}|hf_[A-Za-z0-9]{30,}|ya29\.[\w-]{20,}|SK[0-9a-f]{32})\b/g, tag('API_KEY'))
  t = t.replace(/https:\/\/hooks\.slack\.com\/services\/[\w\/]+/g, tag('WEBHOOK'))
  t = t.replace(/(?<![\d.])(?!127\.0\.0\.1\b|0\.0\.0\.0\b)(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![\d.]*\d)/g, tag('IP'))
  t = t.replace(/(vergi\s*(?:kimlik\s*)?(?:no|numaras[ıi])\s*[:=]?\s*)\d{10}(?!\d)/giu, `$1${tag('VKN')}`)
  t = t.replace(/\b(cvv2?|cvc|güvenlik kodu)(\s*[:=]?\s*)\d{3,4}(?!\d)/giu, `$1$2${tag('CVV')}`)
  t = t.replace(/(pasaport\s*(?:no|numaras[ıi])?\s*[:=]?\s*)[A-Z]\d{7,8}(?!\d)/giu, `$1${tag('PASSPORT')}`)
  t = t.replace(/(plaka\s*[:=]?\s*)\d{2}\s?[A-ZÇĞİÖŞÜ]{1,3}\s?\d{2,4}(?!\d)/giu, `$1${tag('PLATE')}`)
  // Parasal bilgi: anahtar kelime + tutar (birim varsa ya da 4+ hane)
  t = t.replace(
    /((?<![\p{L}\d])(?:maaş\p{L}*|maas\p{L}*|ücret\p{L}*|ucret\p{L}*|gelir\p{L}*|bakiye\p{L}*|ciro\p{L}*|hasılat\p{L}*|kazanç\p{L}*|prim\p{L}*|borç\p{L}*|borc\p{L}*|alacak\p{L}*|alacağ\p{L}*|limit\p{L}*|satış\s+(?:rakam\p{L}*|tutar\p{L}*|hasılat\p{L}*|ciro\p{L}*)|satışlar\p{L}*|salary|balance|revenue|turnover)[^\d\n]{0,14}?)((?:[₺$€]\s?)?\d[\d.,]*(?:\s?(?:milyon|milyar|trilyon|bin|tl|try|usd|eur|k|m|₺|\$|€)(?![\p{L}]))?)/giu,
    (all, lead: string, amount: string) =>
      /[a-zA-Z₺$€]/.test(amount) || (amount.replace(/\D/g, '').length >= 4 && !/^(?:19|20)\d{2}$/.test(amount))
        ? `${lead}${tag('AMOUNT')}`
        : all,
  )
  // Tutar kelimeden önce gelirse: "5 milyon tl borcu var"
  t = t.replace(
    /((?:[₺$€]\s?)?\d[\d.,]*\s?(?:milyon|milyar|trilyon|bin|tl|try|usd|eur|₺|\$|€)(?![\p{L}])(?:\s?(?:tl|try|₺|lira))?)(?=\s+(?:borc|borç|alacak|alacağ|bakiye|maaş|maas|ücret|ucret|ciro|kazanç|gelir)\p{L}*)/giu,
    tag('AMOUNT'),
  )
  // Para birimi yeterli: "2 milyon tl", "500 ₺", "$1.200", "5 bin dolar"
  t = t.replace(
    /(?<![\p{L}\d])(?:[₺$€]\s?\d[\d.,]*(?:\s?(?:milyon|milyar|trilyon|bin))?|\d[\d.,]*\s?(?:(?:milyon|milyar|trilyon|bin)\s?)?(?:tl|try|lira|₺|usd|eur|euro|dolar|dollars?|avro|gbp|sterlin|\$|€))(?![\p{L}\d])/giu,
    tag('AMOUNT'),
  )
  t = t.replace(
    /((?:doğum\s*(?:tarihi|günü)|d\.?\s?tarihi|dob|birth\s*date|date of birth)\s*[:=]?\s*)(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+(?:ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)\s+\d{4})/giu,
    `$1${tag('BIRTHDATE')}`,
  )
  t = t.replace(/((?:t\.?c\.?\s*(?:kimlik\s*)?(?:no|numaras[ıi])?|tckn|kimlik\s*(?:no|numaras[ıi]))\s*[:=]?\s*)\d{11}(?!\d)/giu, `$1${tag('TCKN')}`)
  t = t.replace(/((?:kart\s*(?:no|numaras[ıi])|card\s*(?:no|number))\s*[:=]?\s*)(?:\d[ -]?){12,18}\d(?!\d)/giu, `$1${tag('CARD')}`)
  t = maskMore(t)
  t = t.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, tag('EMAIL'))
  t = t.replace(/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g, m =>
    m.replace(/\s/g, '').length >= 15 ? tag('IBAN') : m,
  )
  t = t.replace(/\b(?:\d[ -]?){12,18}\d\b/g, m => {
    const digits = m.replace(/[^\d]/g, '')
    return digits.length >= 13 && digits.length <= 19 && luhn(digits) ? tag('CARD') : m
  })
  t = t.replace(/(?<!\d)\d{11}(?!\d)/g, m => (isTckn(m) ? tag('TCKN') : m))
  t = t.replace(/(?<![\w])(?:\+90|0090|0)?[ -]?\(?5\d{2}\)?[ -]?\d{3}[ -]?\d{2}[ -]?\d{2}(?!\d)/g, tag('PHONE'))
  t = t.replace(/(?<![\w])\+\d{1,3}[ -]?\(?\d{2,4}\)?(?:[ -]?\d{2,4}){2,4}(?!\d)/g, tag('PHONE'))

  const ordered = [...rules].sort((x, y) => y.from.length - x.from.length)
  for (const rule of ordered) {
    const re = compile(rule)
    if (re !== undefined) t = t.replace(re, () => rule.to)
  }
  return t
}

// Rules live in the cross-session store; the atom only redraws the pane.
export const stored = async ($: EngineInterface): Promise<Rule[]> => {
  const v = await $.store.get(STORE_KEY)
  return Array.isArray(v) ? (v as Rule[]) : []
}
export const all = async ($: EngineInterface, extra: readonly Rule[]) => [...(await stored($)), ...extra]
export const save = async ($: EngineInterface, next: Rule[]) => {
  await $.store.set(STORE_KEY, next)
  await update($, rulesAtom, () => next)
}
export const add = async ($: EngineInterface, entry: string): Promise<string> => {
  const rule = parseEntry(entry)
  if (typeof rule === 'string') return `mask: ${rule}`
  const list = (await stored($)).filter(r => r.from.toLowerCase() !== rule.from.toLowerCase())
  await save($, [...list, rule])
  return t('rule.added', { from: rule.from, to: rule.to })
}
export const remove = async ($: EngineInterface, index: number): Promise<string> => {
  const list = await stored($)
  if (!Number.isInteger(index) || index < 1 || index > list.length) return t('rule.noSuchRule')
  const [gone] = list.splice(index - 1, 1)
  await save($, list)
  return t('rule.removed', { from: gone?.from ?? '' })
}

// --- Dosya taraması (docx / xlsx / pptx / csv / txt): maskelenemez, yalnızca uyarır ---
// Exit codes: 2 file too large, 3 no PDF reader, 4 no OCR (see Lack). Readers: pdftotext or macOS PDFKit (swift) for PDFs;
// tesseract or macOS Vision (swift) for pictures. A reader that is installed but fails counts as missing.
const EXTRACT = String.raw`import sys,io,zipfile,re,base64,os,subprocess,shutil,tempfile
mode=sys.argv[1]
path=os.path.expanduser(sys.argv[2]) if len(sys.argv)>2 and sys.argv[2] else ''
swift=sys.argv[3] if len(sys.argv)>3 else ''
ocrswift=sys.argv[4] if len(sys.argv)>4 else ''
if mode=='b64':
  if os.path.getsize(path)>8000000: sys.exit(2)
  sys.stdout.write(base64.b64encode(open(path,'rb').read()).decode()); sys.exit(0)
if mode=='ocr':
  data=open(path,'rb').read() if path else base64.b64decode(sys.stdin.read())
  tmp=tempfile.NamedTemporaryFile(suffix='.img',delete=False); tmp.write(data); tmp.close()
  try:
    if shutil.which('tesseract'):
      langs=subprocess.run(['tesseract','--list-langs'],capture_output=True,timeout=20).stdout.decode('utf8','ignore').split()
      lang='+'.join(l for l in ('tur','eng') if l in langs) or 'eng'
      r=subprocess.run(['tesseract',tmp.name,'-','-l',lang],capture_output=True,timeout=80)
    elif shutil.which('swift') and ocrswift:
      r=subprocess.run(['swift',ocrswift,tmp.name],capture_output=True,timeout=80)
    else:
      sys.exit(4)
    if r.returncode!=0: sys.exit(4)
    sys.stdout.write(r.stdout.decode('utf8','ignore')[:3000000])
  except subprocess.TimeoutExpired:
    sys.exit(4)
  finally:
    os.unlink(tmp.name)
  sys.exit(0)
raw=base64.b64decode(sys.stdin.read()) if mode=='stdin' else open(path,'rb').read()
out=''
if raw[:2]==b'PK':
  try:
    z=zipfile.ZipFile(io.BytesIO(raw))
    for n in z.namelist():
      if re.match(r'(word/(document|header\d*|footer\d*|comments)|xl/(sharedStrings|worksheets/sheet\d+)|ppt/slides/slide\d+)\.xml$',n):
        x=z.read(n).decode('utf8','ignore')
        x=re.sub(r'</(w:p|row|a:p)>','\n',x)
        out+=re.sub(r'<[^>]+>',' ',x)+'\n'
  except Exception:
    pass
elif raw[:4]==b'%PDF':
  tmp=tempfile.NamedTemporaryFile(suffix='.pdf',delete=False); tmp.write(raw); tmp.close()
  code=0
  try:
    if shutil.which('pdftotext'):
      r=subprocess.run(['pdftotext','-layout',tmp.name,'-'],capture_output=True,timeout=40)
    elif shutil.which('swift') and swift:
      r=subprocess.run(['swift',swift,tmp.name],capture_output=True,timeout=80)
    else:
      r=None
    if r is None or r.returncode!=0: code=3
    else: out=r.stdout.decode('utf8','ignore')
  except Exception:
    code=3
  finally:
    os.unlink(tmp.name)
  if code: sys.exit(code)
else:
  out=raw.decode('utf8','ignore')
sys.stdout.write(out[:3000000])`

const IMAGE = /\.(png|jpe?g|gif|webp|bmp)$/i
const SCANNABLE = /\.(docx|xlsx|xlsm|pptx|csv|txt|pdf|png|jpe?g|gif|webp|bmp)$/i
const PATHS = /(?:^|[\s@"'])((?:~|\.{0,2})\/?[^\s"'<>|@]+\.(?:docx|xlsx|xlsm|pptx|csv|txt|pdf|png|jpe?g|gif|webp|bmp))(?=$|[\s"',.;:)])/gi

const countTags = (masked: string): string => {
  const counts = new Map<string, number>()
  for (const m of masked.matchAll(/\[MASKED:([A-Z_]+)\]/g)) {
    counts.set(m[1] ?? '', (counts.get(m[1] ?? '') ?? 0) + 1)
  }
  return [...counts].map(([k, v]) => `${v} ${k}`).join(', ')
}

// '' = temiz ya da taranamadı; aksi halde kısa özet (değerler asla yazılmaz)
// --- Yerel LLM (isteğe bağlı): Ollama, yalnızca 127.0.0.1 ---
export type Ner = { on: boolean; model: string; system: string }
export type OllamaState = 'ready' | 'down' | 'model-missing' | 'unknown'
// Quick check of the local Ollama server; never blocks masking, which falls back to the rules.
export const ollamaState = async ($: EngineInterface, model: string): Promise<OllamaState> => {
  try {
    const r = await $.process.run(['curl', '-s', '--max-time', '2', 'http://127.0.0.1:11434/api/tags'], { timeoutMs: 4000 })
    if (r.exitCode !== 0) return 'down'
    const names = ((JSON.parse(r.stdout) as { models?: { name?: string }[] }).models ?? []).map(m => m.name ?? '')
    return names.includes(model) || names.includes(model.includes(':') ? model : `${model}:latest`) ? 'ready' : 'model-missing'
  } catch {
    return 'unknown'
  }
}

const LLM_URL = 'http://127.0.0.1:11434/api/chat'
const LLM_CHUNK = 3000
const TYPES = ['PERSON', 'CUSTOMER', 'PROJECT', 'ADDRESS'] as const
type Item = { text: string; type: string }

// Used when llm/skill.md cannot be read; the shipped file is the one to edit.
const defaultSystem = (): string => t('model.system')
const LLM_FORMAT = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: { type: 'object', properties: { text: { type: 'string' }, type: { type: 'string', enum: [...TYPES] } }, required: ['text', 'type'] },
    },
  },
  required: ['items'],
}

// A cloud model would send the text off this machine: refuse those names.
export const isLocalModel = (model: string): boolean => model !== '' && !/(:|-)cloud$/i.test(model)

// The skill (llm/skill.md, editable) plus the person's own extra rules from the plugin option.
export const readSkill = async ($: EngineInterface, guide: string): Promise<string> => {
  let skill = defaultSystem()
  try {
    const text = (await $.fs.read(`${$.plugin.root}/llm/skill.md`)).trim()
    if (text !== '') skill = text
  } catch {
    // keep the built-in text
  }
  return guide === '' ? skill : `${skill}\n\n${t('model.extraRules')}\n${guide}`
}

// undefined: Ollama did not answer (not running, model missing, timeout)
export const llmItems = async ($: EngineInterface, ner: Ner, text: string, seconds: number): Promise<Item[] | undefined> => {
  try {
    const body = JSON.stringify({
      model: ner.model,
      stream: false,
      think: false,
      format: LLM_FORMAT,
      options: { temperature: 0, num_predict: 400 },
      messages: [{ role: 'system', content: ner.system }, { role: 'user', content: text }],
    })
    const r = await $.process.run(
      ['curl', '-s', '--max-time', String(seconds), '-H', 'Content-Type: application/json', '--data-binary', '@-', LLM_URL],
      { stdin: body, timeoutMs: seconds * 1000 + 3000 },
    )
    if (r.exitCode !== 0) return undefined
    const reply = JSON.parse(r.stdout) as { message?: { content?: string } }
    const items = (JSON.parse(reply.message?.content ?? '') as { items?: unknown }).items
    if (!Array.isArray(items)) return undefined
    return items.filter(
      (x): x is Item =>
        typeof x === 'object' && x !== null && typeof (x as Item).text === 'string' && (x as Item).text.trim().length >= 3 &&
        (TYPES as readonly string[]).includes((x as Item).type),
    )
  } catch {
    return undefined
  }
}

// Only what the model returned AND the text really contains is replaced.
export const applyItems = (text: string, items: readonly Item[]): string => {
  let out = text
  const seen = new Set<string>()
  for (const x of [...items].sort((a, b) => b.text.length - a.text.length)) {
    const key = x.text.trim().toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out = out.replace(new RegExp(esc(x.text.trim()), 'giu'), `[MASKED:${x.type}]`)
  }
  return out
}

const chunksOf = (text: string): string[] => {
  const parts: string[] = []
  let pos = 0
  while (pos < text.length) {
    let end = Math.min(text.length, pos + LLM_CHUNK)
    if (end < text.length) {
      const cut = text.lastIndexOf(' ', end)
      if (cut > pos) end = cut
    }
    parts.push(text.slice(pos, end))
    pos = end
  }
  return parts
}

// What the model finds in the first `maxChars` characters of `text`, masked; undefined when it did not answer.
const withModel = async ($: EngineInterface, text: string, ner: Ner, maxChars: number): Promise<string | undefined> => {
  const items: Item[] = []
  for (const part of chunksOf(text.slice(0, maxChars))) {
    const found = await llmItems($, ner, part, 25)
    if (found === undefined) return undefined
    items.push(...found)
  }
  return applyItems(text, items)
}

// Rules first, then (if on) the local model over the first `maxChars` characters.
export const maskAll = async (
  $: EngineInterface,
  input: string,
  rules: readonly Rule[],
  ner: Ner,
  maxChars = 9000,
): Promise<{ text: string; isNerSkipped: boolean }> => {
  const text = maskText(input, rules)
  if (!ner.on || text.trim().length < 4) return { text, isNerSkipped: false }
  const named = await withModel($, text, ner, maxChars)
  return named === undefined ? { text, isNerSkipped: true } : { text: named, isNerSkipped: text.length > maxChars }
}

// The file's text with the rules and (if on) the local model applied to its first 30,000 characters.
export const maskFile = async ($: EngineInterface, text: string, rules: readonly Rule[], ner: Ner): Promise<string> => {
  const byRules = maskText(text, rules)
  if (!ner.on) return byRules
  return (await withModel($, byRules, ner, 30000)) ?? byRules
}

// '' = clean or unreadable; else a short summary (types and counts, never values)
export const scanText = async ($: EngineInterface, text: string, rules: readonly Rule[], ner: Ner): Promise<string> => {
  const out = await maskFile($, text, rules, ner)
  return out === text ? '' : countTags(out)
}

// The model reads the text off a picture (vision); '' when it cannot or sees none.
export const ocrImage = async ($: EngineInterface, ner: Ner, b64: string): Promise<string> => {
  if (!ner.on || b64 === '') return ''
  try {
    const body = JSON.stringify({
      model: ner.model,
      stream: false,
      think: false,
      options: { temperature: 0, num_predict: 1500 },
      messages: [{ role: 'user', content: t('model.ocr'), images: [b64] }],
    })
    const r = await $.process.run(
      ['curl', '-s', '--max-time', '90', '-H', 'Content-Type: application/json', '--data-binary', '@-', LLM_URL],
      { stdin: body, timeoutMs: 95000 },
    )
    if (r.exitCode !== 0) return ''
    return ((JSON.parse(r.stdout) as { message?: { content?: string } }).message?.content ?? '').trim()
  } catch {
    return ''
  }
}

// What a file could not be scanned for: python3 (documents, PDFs and pictures all go through it), a PDF reader, an OCR reader.
export type Lack = 'python3' | 'pdf' | 'ocr'
export type Reading = { text: string; lack?: Lack }

// Runs the extractor. A missing python3 (the process cannot start, or the shell says 127) is told apart from a missing reader.
const extract = async ($: EngineInterface, args: string[], stdin?: string, timeoutMs = 100000): Promise<Reading & { ok: boolean }> => {
  const tools = [`${$.plugin.root}/tools/pdftext.swift`, `${$.plugin.root}/tools/ocr.swift`]
  try {
    const r = await $.process.run(['python3', '-c', EXTRACT, ...args, ...tools], stdin === undefined ? { timeoutMs } : { stdin, timeoutMs })
    if (r.exitCode === 0) return { ok: true, text: r.stdout }
    if (r.exitCode === 127) return { ok: false, text: '', lack: 'python3' }
    if (r.exitCode === 3) return { ok: false, text: '', lack: 'pdf' }
    if (r.exitCode === 4) return { ok: false, text: '', lack: 'ocr' }
    return { ok: false, text: '' }
  } catch {
    return { ok: false, text: '', lack: 'python3' }
  }
}

// The text of a file at `path`: documents and PDFs by extraction, pictures by OCR (tesseract, macOS Vision) or else the local model.
export const readPath = async ($: EngineInterface, path: string, ner: Ner): Promise<Reading> => {
  if (!IMAGE.test(path)) {
    const r = await extract($, ['path', path])
    return r.lack === undefined ? { text: r.text } : { text: '', lack: r.lack }
  }
  const ocr = await extract($, ['ocr', path], undefined, 90000)
  if (ocr.ok) return { text: ocr.text }
  if (ocr.lack !== 'ocr' || !ner.on) return { text: '', lack: ocr.lack }
  const b64 = await extract($, ['b64', path], undefined, 20000)
  return b64.ok ? { text: await ocrImage($, ner, b64.text.trim()) } : { text: '', lack: b64.lack }
}

// An attachment's text (document, PDF) or the words in a picture; summarised, never the values.
export const scanAttachment = async (
  $: EngineInterface,
  id: string,
  type: string,
  rules: readonly Rule[],
  ner: Ner,
  onLack: (lack: Lack) => void = () => undefined,
): Promise<string> => {
  try {
    let b64 = ''
    let at: number | undefined
    for (let i = 0; i < 4; i++) {
      const part = await $.prompt.media(at === undefined ? { id } : { id, offset: at })
      if (!('base64' in part)) return ''
      b64 += part.base64
      at = part.next
      if (at === undefined) break
    }
    if (type === 'image') {
      const ocr = await extract($, ['ocr', ''], b64, 90000)
      if (ocr.ok) return await scanText($, ocr.text, rules, ner)
      if (ocr.lack !== 'ocr' || !ner.on) {
        if (ocr.lack !== undefined) onLack(ocr.lack)
        return ''
      }
      return await scanText($, await ocrImage($, ner, b64), rules, ner)
    }
    const r = await extract($, ['stdin', ''], b64)
    if (r.lack !== undefined) onLack(r.lack)
    return r.ok ? await scanText($, r.text, rules, ner) : ''
  } catch {
    return ''
  }
}

// A toast must never break masking: the host may have no toast handler (tests, headless), so failures are swallowed.
const notify = ($: EngineInterface, message: string): void => {
  try {
    void Promise.resolve($.ui.toast(message)).catch(() => undefined)
  } catch {
    // no toast available
  }
}

// A file that could not be scanned passes unchecked; say so once per file (`warned` is the session's list), with the reason.
export const reportUnscanned = ($: EngineInterface, warned: Set<string>, file: string, lack: Lack | undefined): void => {
  if (lack === undefined || warned.has(file)) return
  warned.add(file)
  notify($, t('toast.unscanned', { file, why: t(`lack.${lack}` as const) }))
}

// What the machine can read, from one shell call: tool names that were found on PATH.
export type Tools = { python3: boolean; pdf: boolean; ocr: boolean }
export const detectTools = async ($: EngineInterface): Promise<Tools> => {
  try {
    const r = await $.process.run(['sh', '-c', 'for t in python3 pdftotext tesseract swift; do command -v "$t" >/dev/null 2>&1 && echo "$t"; done; true'], { timeoutMs: 5000 })
    const found = new Set(String(r.stdout ?? '').split('\n').map(x => x.trim()))
    return { python3: found.has('python3'), pdf: found.has('pdftotext') || found.has('swift'), ocr: found.has('tesseract') || found.has('swift') }
  } catch {
    return { python3: false, pdf: false, ocr: false }
  }
}

// The one notice per session: what cannot be scanned here. Empty when all readers are there.
export const limitsOf = (tools: Tools, isModelOn: boolean): string[] => {
  if (!tools.python3) return [t('lack.python3')]
  const list: string[] = []
  if (!tools.pdf) list.push(t('lack.pdf'))
  if (!tools.ocr && !isModelOn) list.push(t('lack.ocr'))
  return list
}

export type FileChoice = 'mask' | 'send' | 'cancel'

// canMask: the text is ours to mask (a path); an attachment's bytes cannot be rewritten.
export const askFile = async ($: EngineInterface, name: string, summary: string, canMask: boolean): Promise<FileChoice> => {
  try {
    const maskAndSend = t('ask.maskAndSend')
    const answer = canMask
      ? await $.ui.ask(t('ask.foundCanMask', { name, summary }), [maskAndSend, t('ask.sendAsIs'), t('ask.cancel')])
      : await $.ui.ask(t('ask.foundNoMask', { name, summary }), [t('ask.send'), t('ask.cancel')])
    if (answer === maskAndSend) return 'mask'
    return answer === t('ask.send') || answer === t('ask.sendAsIs') ? 'send' : 'cancel'
  } catch {
    return 'cancel'
  }
}

export const maskedNotice = (path: string, text: string): string =>
  t('file.maskedNotice', { path, text })

export const register: Register = (on, options) => {
  setLang(options.lang)
  const fromConfig = parseTerms(options.terms)
  const approved = new Set<string>() // approved in this session
  const maskedFiles = new Map<string, string>() // files the user chose to send masked
  const model = typeof options.llmModel === 'string' ? options.llmModel.trim() : ''
  // a ":cloud" model would leave this machine: it is never used
  const isLlmOn = isLocalModel(model)
  const guide = typeof options.llmGuide === 'string' ? options.llmGuide.trim() : ''
  const ner: Ner = { on: isLlmOn, model, system: defaultSystem() }
  let isNerWarned = false
  const lackWarned = new Set<string>() // files already reported as not scanned, in this session

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'mask',
      description: t('cmd.description'),
    })
    await update($, rulesAtom, () => [])
    await save($, await stored($))
    if (isLlmOn) ner.system = await readSkill($, guide)
    const limits = limitsOf(await detectTools($), isLlmOn)
    if (limits.length > 0) notify($, t('toast.limited', { missing: limits.join('; ') }))
    if (model !== '' && !isLlmOn) $.ui.toast(t('toast.cloudModel'))
    if (isLlmOn) {
      const state = await ollamaState($, model)
      if (state === 'down') $.ui.toast(t('toast.ollamaDown'))
      if (state === 'model-missing') $.ui.toast(t('toast.modelMissing', { model }))
    }
    return next(e)
  })

  on('command.run', { command: 'mask' }, async ($, e) => {
    const args = e.args.trim()
    if (args === '') {
      await $.ui.open({ id: PANE, title: 'Mask', focus: true })
      return { text: t('cmd.paneOpened') }
    }
    if (args.startsWith('add ')) return { text: await add($, args.slice(4)) }
    if (args.startsWith('rm ')) return { text: await remove($, Number(args.slice(3))) }
    if (args === 'list') {
      const list = await all($, fromConfig)
      return { text: list.length === 0 ? t('rule.none') : list.map((r, i) => `${i + 1}. ${r.from} → ${r.to}`).join('\n') }
    }
    return { text: t('cmd.usage') }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const list = await read($, rulesAtom)
    const n = await read($, nonce)

    return (
      <Box flexDirection="column" gap={1}>
        <Text dimColor>{t('pane.hint')}</Text>
        <Input
          key={`add-${n}`}
          label={t('pane.newRule')}
          placeholder={t('pane.placeholder')}
          submitLabel="ekle"
          autoFocus
          onSubmit={async value => {
            const msg = await add($, value)
            await update($, nonce, x => x + 1)
            $.ui.toast(msg)
          }}
        />
        <Box flexDirection="column">
          {list.length === 0 && <Text dimColor>{t('pane.empty')}</Text>}
          {list.map((r, i) => (
            <Box key={`row-${i}-${r.from}`} gap={1}>
              <Text>{r.kind === 'pattern' ? 'desen' : 'kelime'}</Text>
              <Text>{r.from} → {r.to}</Text>
              <Button key={`rm-${i}-${r.from}`} onPress={async () => {
                $.ui.toast(await remove($, i + 1))
              }}>sil</Button>
            </Box>
          ))}
        </Box>
      </Box>
    )
  })

  // 1) Modele giden prompt
  on('prompt.submit', async ($, e, next) => {
    if (e.command) return next(e)
    const rules = await all($, fromConfig)

    for (const a of e.attachments ?? []) {
      const isPicture = a.type === 'image'
      const isFile = a.type === 'document' && SCANNABLE.test(a.filename ?? '')
      if (a.id === undefined || !(isPicture || isFile)) continue
      const label = a.filename ?? (isPicture ? t('file.picture') : t('file.attachment'))
      const key = `att:${label}`
      if (approved.has(key)) continue
      const found = await scanAttachment($, a.id, a.type, rules, ner, lack => reportUnscanned($, lackWarned, label, lack))
      if (found === '') continue
      if ((await askFile($, label, found, false)) !== 'send') return { drop: t('drop.sensitive') }
      approved.add(key)
    }
    const blocks: string[] = []
    for (const m of [...e.text.matchAll(PATHS)].slice(0, 5)) {
      const path = m[1] ?? ''
      if (approved.has(path) || maskedFiles.has(path)) continue
      const { text: raw, lack } = await readPath($, path, ner)
      reportUnscanned($, lackWarned, path, lack)
      if (raw === '') continue
      const clean = await maskFile($, raw, rules, ner)
      if (clean === raw) continue
      const choice = await askFile($, path, countTags(clean), !IMAGE.test(path))
      if (choice === 'cancel') return { drop: t('drop.sensitive') }
      if (choice === 'send') {
        approved.add(path)
        continue
      }
      maskedFiles.set(path, clean.slice(0, 60000))
      blocks.push(t('file.maskedBlock', { path, text: maskedFiles.get(path) ?? '' }))
    }

    const masked = await maskAll($, e.text, rules, ner)
    const text = masked.text
    if (masked.isNerSkipped && !isNerWarned) {
      isNerWarned = true
      $.ui.toast(t('toast.nerSkipped'))
    }
    if (text !== e.text) $.ui.toast(t('toast.masked'))
    return next(blocks.length === 0 ? { ...e, text } : { ...e, text, context: [...(e.context ?? []), ...blocks] })
  })

  // 2) Gizli dosyaları okuma/yazma ve Bash ile erişimi engelle

  on('tool.call', { tool: 'Read' }, async ($, e, next) => {
    const blocked = await guard($, e.file_path)
    if (blocked !== undefined) return blocked
    const known = maskedFiles.get(e.file_path)
    if (known !== undefined) return { deny: maskedNotice(e.file_path, known) }
    if (SCANNABLE.test(e.file_path) && !approved.has(e.file_path)) {
      const { text: raw, lack } = await readPath($, e.file_path, ner)
      reportUnscanned($, lackWarned, e.file_path, lack)
      if (raw !== '') {
        const clean = await maskFile($, raw, await all($, fromConfig), ner)
        if (clean !== raw) {
          const choice = await askFile($, e.file_path, countTags(clean), !IMAGE.test(e.file_path))
          if (choice === 'cancel') return { deny: t('deny.sensitiveRead') }
          if (choice === 'mask') {
            const text = clean.slice(0, 60000)
            maskedFiles.set(e.file_path, text)
            return { deny: maskedNotice(e.file_path, text) }
          }
          approved.add(e.file_path)
        }
      }
    }
    return next(e)
  })
  on('tool.call', { tool: 'Edit' }, async ($, e, next) => (await guard($, e.file_path)) ?? next(e))
  on('tool.call', { tool: 'Write' }, async ($, e, next) => (await guard($, e.file_path)) ?? next(e))
  // Grep aimed at a secret file, by path or by a glob such as ".env*", would print its lines. Glob only lists names.
  on('tool.call', { tool: 'Grep' }, async ($, e, next) => {
    const args = e as { path?: unknown; glob?: unknown }
    if (typeof args.path === 'string') {
      const blocked = await guard($, args.path)
      if (blocked !== undefined) return blocked
    }
    if (typeof args.glob === 'string' && SECRET_GLOB.test(args.glob)) {
      return { deny: t('deny.secretFile', { path: args.glob }) }
    }
    return next(e)
  })

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    if (touchesSecretFile(e.command)) {
      return { deny: t('deny.secretCommand') }
    }
    const rules = await all($, fromConfig)
    const ran = await next(e)
    if (ran.deny !== undefined || ran.isError === true) return ran
    const r = ran.result as { stdout?: string; stderr?: string }
    const [out, err] = await Promise.all([
      typeof r.stdout === 'string' ? maskAll($, r.stdout, rules, ner) : undefined,
      typeof r.stderr === 'string' ? maskAll($, r.stderr, rules, ner) : undefined,
    ])
    if ((out?.isNerSkipped || err?.isNerSkipped) && !isNerWarned) {
      isNerWarned = true
      $.ui.toast(t('toast.nerSkipped'))
    }
    return {
      ...ran,
      result: {
        ...r,
        stdout: out?.text ?? r.stdout,
        stderr: err?.text ?? r.stderr,
      },
    } as typeof ran
  })
}
