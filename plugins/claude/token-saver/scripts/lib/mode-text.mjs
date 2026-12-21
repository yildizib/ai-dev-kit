// Text printed by scripts/mode.js (/token-saver status, /token-saver <feature> open|close).
const en = {
  'feature.delta': 'Read: changed-lines-only re-reads and overlap trimming',
  'feature.dedup': 'Bash: pointer instead of an identical repeated output',
  'feature.format': 'Bash: JSON minify, test-output summaries and log folding',
  'feature.truncate': 'Bash: all output compression incl. head/tail truncation',
  'feature.adaptive': 'Bash: smaller truncation limits as the context window fills',
  'feature.guard': 'Read: block identical unchanged re-reads',
  forced: '  (forced by env)',
  contextLine: 'context  at {threshold}% of the window: {mode}',
  modeCompact: 'auto-compact',
  modeWarn: 'warn only',
  contextUse: 'Use: context 0.70 (30-95%) | compact | warn | on | off',
  unknownFeature: 'Unknown feature "{name}". Features: {list}.',
  useOpenClose: 'Use: {name} open | close',
  envNote: 'Note: {env} is set in the environment and overrides this.',
  stateOpen: 'open',
  stateClosed: 'closed',
  failed: 'token-saver: {message}',
  noLog: 'No log found at {file}',
  logLine: 'Log: {file}  ({count} entries)',
  noUsage: 'No usage data yet: run `node scripts/usage-scan.js` or start a session.',
  estimatesOnly: 'Estimates only. For ground truth, compare real usage with TOKEN_SAVER_DISABLE=1 on the same task.',
};
const tr = {
  'feature.delta': 'Read: yalnızca değişen satırları yeniden okuma ve örtüşme kırpma',
  'feature.dedup': 'Bash: aynı tekrarlanan çıktı yerine işaretçi',
  'feature.format': 'Bash: JSON küçültme, test çıktısı özetleri ve log katlama',
  'feature.truncate': 'Bash: baş/son kısaltma dahil tüm çıktı sıkıştırma',
  'feature.adaptive': 'Bash: bağlam penceresi doldukça daha küçük kısaltma sınırları',
  'feature.guard': 'Read: aynı, değişmemiş tekrar okumaları engelle',
  forced: '  (ortam değişkeniyle zorlandı)',
  contextLine: 'context  pencerenin %{threshold}’inde: {mode}',
  modeCompact: 'otomatik sıkıştırma',
  modeWarn: 'yalnızca uyarı',
  contextUse: 'Kullanım: context 0.70 (%30-95) | compact | warn | on | off',
  unknownFeature: 'Bilinmeyen özellik "{name}". Özellikler: {list}.',
  useOpenClose: 'Kullanım: {name} open | close',
  envNote: 'Not: {env} ortamda tanımlı ve bunu geçersiz kılıyor.',
  stateOpen: 'açık',
  stateClosed: 'kapalı',
  failed: 'token-saver: {message}',
  noLog: 'Kayıt bulunamadı: {file}',
  logLine: 'Kayıt: {file}  ({count} girdi)',
  noUsage: 'Henüz kullanım verisi yok: `node scripts/usage-scan.js` çalıştır ya da bir oturum başlat.',
  estimatesOnly: 'Yalnızca tahmin. Gerçek değer için aynı işte TOKEN_SAVER_DISABLE=1 ile gerçek kullanımı karşılaştır.',
};
export const catalogs = { en, tr };

/** Returns tx(key, vars) for a language code; unknown codes use English. */
export function modeText(lang = 'en') {
  const dict = catalogs[lang] ?? en;
  return (key, vars) => {
    const text = dict[key] ?? en[key] ?? key;
    return vars ? text.replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? '')) : text;
  };
}
