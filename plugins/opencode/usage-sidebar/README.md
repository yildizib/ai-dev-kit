# ChatGPT / Codex ve Claude kullanım paneli

OpenCode 2.5.1 için yerel sunucu ve terminal eklentisi. `opencode.json`
içindeki `plugins` listesine dizinin `file:///.../opencode-usage-sidebar`
adresini bir kez ekleyin. `./tui` otomatik yüklenir.

Başlığa tıklamak paneli açar veya kapatır. Açıkken her dakika güncellenir;
`↻ Yenile` ile hemen sorgulanabilir.

- `chatgpt-token-sharing` bağlantısında normal OpenAI yanıtlarındaki
  `x-codex-*` kota başlıklarını kullanır. Başlıklar yoksa yüzde göstermez.
  Yenileme yeni bir model isteği göndermez.
- Diğer OpenAI OAuth bağlantılarında ChatGPT'nin `wham/usage` servisini
  mevcut bağlantıyla sorgular. Eklenti ayrı oturum açmaz veya token saklamaz.
- Giriş, çıkış ve önbellek okuma sayıları OpenCode'un bu oturum için
  yüklediği OpenAI mesajlarından hesaplanır. Abonelik kotası değildir.
- Claude kotası her yenilemede kısa süreli bir `claude` sürecinden `get_usage`
  isteğiyle canlı alınır. Prompt gönderilmez, model çağrılmaz. `claude`,
  OpenCode sunucusunun PATH'inde ve oturumu açık olmalıdır. Bu istek Claude
  Code'da deneyseldir; başarısız olursa son kayıt uyarıyla gösterilir.
- İsteğe bağlı yedek: Claude Code'un `statusLine` komutu olarak Node 24+ ile
  `node /tam/yol/opencode-usage-sidebar/claude-statusline.ts` çalıştırılır.
  Mevcut bir durum satırı varsa aynı JSON girdisini bu komuta da iletin.
  Komut yalnızca `rate_limits` içindeki 5 saatlik ve haftalık kota değerlerini,
  sıfırlama zamanlarını ve bildirim zamanını `~/.cache/opencode-usage-sidebar/claude.json`
  dosyasına yazar. Başarılı canlı sorgular da bu dosyayı günceller;
  süresi dolan kotalar gizlenir. Hesap değiştirirken
  önceki bildirimi temizlemek için bu dosyayı silin.
- Başlangıçta ChatGPT / Codex ve Claude açıktır. Beş başlık bağımsız açılır.
  Haftalık çubuk kalan kotayı gösterir:
  %0–25 kırmızı, %26–50 turuncu, %51–75 sarı, %76–100 yeşil.
  Cache Hit, oturumda önbellekten okunan girdinin toplam girdiye oranıdır.
  Compaction özetleme sayısıdır. Context Analizi oturumdaki tahmini token
  dağılımını büyükten küçüğe sıralar.
  Proje tasarrufları `rtk gain --project --format json` (token) ve Context
  Mode'un salt okunur `context.db` veritabanından (bayt) gelir. Oranlar
  toplanmaz. Tahmini Tasarruf ve Kazanılan Token, iki aracın proje genelindeki
  toplam girdi ve çıktı farkından hesaplanır (4 bayt ≈ 1 token). Yüzdenin
  paydası toplam girdidir. Araçların ölçümleri çakışabilir. Cache Hit ve
  Compaction hesaba katılmaz. Eksik veride `—` görünür. `git`, `rtk` ve `sqlite3`
  OpenCode sunucusunun PATH'inde olmalıdır.

Geliştirme: Node 24+ ile `npm ci`, `npm run check`, `npm test`.
