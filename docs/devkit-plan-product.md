# ai-dev-kit: Plan

Durum: taslak. Henüz hiçbir şey uygulanmadı.

İki bağımsız iş kolu var: **A) eklentileri kopyalama**, **B) devkit**. İkisi birbirini beklemez.

## 0. Genel yapı

```
ai-dev-kit/
  docs/
    devkit-plan-product.md
  plugins/
    opencode/
      ssh-manager/  ssh-sidebar/  usage-sidebar/
      agents-sidebar/  worktree-sidebar/  beads-sidebar/  project-memory/
    claude/
      mask/  task-tracker/  token-saver/
    codex/                         (şimdilik boş)
  devkit/
    devkit                         (giriş noktası, bash)
    lib/        common.sh  config.sh  agents.sh  gitignore.sh
    packs/      basic-memory.sh  serena.sh  ctx.sh  rtk.sh  beads.sh
    templates/  <pack>/<ajan>.tmpl
    test/
    README.md
```

---

## A) Eklentileri kopyalama

**Kararlar:** kopyalanır (taşınmaz), git geçmişi taşınmaz, eski klasörlere dokunulmaz.

| Kaynak (`/Users/yildizib/Projects/Personal/general/`) | Hedef (`ai-dev-kit/plugins/`) |
|---|---|
| opencode-ssh-manager | opencode/ssh-manager |
| opencode-ssh-sidebar | opencode/ssh-sidebar |
| opencode-usage-sidebar | opencode/usage-sidebar |
| agents-sidebar | opencode/agents-sidebar |
| worktree-sidebar | opencode/worktree-sidebar |
| beads-sidebar | opencode/beads-sidebar |
| project-memory | opencode/project-memory |
| claude-code-mask-plugin | claude/mask |
| claude-code-task-plugin | claude/task-tracker |
| claude-code-token-saver-plugin | claude/token-saver |

### Adımlar

1. `rsync -a --exclude .git --exclude node_modules --exclude coverage` ile kopyala.
2. `ssh-manager`, `ssh-sidebar`, `usage-sidebar` içinde `npm ci --ignore-scripts` çalıştır.
3. Testleri çalıştır (ssh-manager, worktree-sidebar `git-diff.test.js`, mask `test/`, token-saver `test/`).
4. `~/.config/opencode/opencode.json` ve `cli.json` yedeğini al, yedi `file://` yolunu yeni konuma çevir.
   - `opencode.json`: ssh-manager, usage-sidebar
   - `cli.json`: agents-sidebar, worktree-sidebar, beads-sidebar, project-memory, ssh-sidebar
5. README ve kodda eski yola bakan referansları tara. `--marketplace yildizib/claude-code-mask-plugin` gibi GitHub referanslarına dokunma.
6. OpenCode'u yeniden başlat, eklentilerin yüklendiğini doğrula.
7. Eski klasörleri silme. Her şey çalışınca karar sana ait.

**Varsayımlar:** Claude eklentileri de kopyalanır. Klasör adları kısalır, `package.json` adları aynı kalır.

---

## B) devkit

### B1. Komutlar

```
devkit install   <pack>... | all   [bayraklar]
devkit uninstall <pack>... | all   [bayraklar]
devkit doctor    [<pack>...]       [bayraklar]
devkit list
devkit help | --version
```

`unistall` yazım hatası, komut `uninstall`. İstenirse `remove` takma adı eklenir.

**Ortak bayraklar**

| Bayrak | Anlamı |
|---|---|
| `--opencode` `--claude` `--codex` | Hangi ajan ortamına yazılacağı. Birden fazla verilebilir. |
| `--global` | Kullanıcı geneline yaz. |
| `--project <yol>` | O projeye yaz (`.` geçerli). |
| `--dry-run` | Hiçbir şey yazmadan ne yapılacağını `[plan]` olarak basar. |
| `--yes` | Onay sormadan ilerle. |
| `--deep` | `doctor` için çalışma sağlığı denemeleri. |
| `--json` | `doctor` ve `list` için makine okunur çıktı. |

**Kurallar**

- Ajan bayrağı yoksa sadece araç katmanı kurulur, hiçbir ajan yapılandırması yazılmaz.
- `--project` verilince pack adı zorunludur, yanlışlıkla `all` yazılmaz. Pack adı yoksa hata verilir.
- `--global` ve `--project` birlikte verilirse ikisine de uygulanır. Hiçbiri verilmezse pack'in varsayılan kapsamı geçerli olur.

Örnekler:

```
devkit install all --opencode --claude --codex
devkit install ctx rtk --claude
devkit install serena                              # sadece araç
devkit install beads serena --project . --opencode
devkit uninstall beads --project . --opencode
devkit doctor --project . --opencode --deep
```

### B2. Kurulum katmanları

1. **Araç katmanı:** ortamdan bağımsız. Her pack mevcut kurulum yöntemini korur.
2. **Ortam katmanı:** ajan başına. MCP kaydı, hook, skill, talimat bloğu.

### B3. Pack'ler ve kapsam varsayılanları

| Pack | Araç | Kurulum yöntemi (mevcut) | Varsayılan kapsam | Ajan yapılandırması |
|---|---|---|---|---|
| ctx | context-mode | npm global | global | MCP, skill (`ctx-doctor`, `ctx-stats`, `ctx-upgrade`) |
| rtk | rtk | Homebrew | global | talimat bloğu (`rtk` öneki), hook |
| basic-memory | basic-memory | uv tool | global | MCP |
| beads | bd | Homebrew | proje | MCP (`launch-mcp` sarmalayıcısı), `bd init` |
| serena | serena | uv tool | proje | MCP, `.serena/project.yml` |

### B4. Pack arayüzü

Her `packs/<ad>.sh` şu fonksiyonları tanımlar:

| Fonksiyon | Görev |
|---|---|
| `pack_describe` | Bir satırlık açıklama. |
| `pack_default_scope` | `global` veya `project`. |
| `pack_install_tool` | Aracı kurar, zaten kuruluysa atlar. |
| `pack_configure <ajan> <kapsam>` | O ajana yapılandırmayı yazar. |
| `pack_unconfigure <ajan> <kapsam>` | Yalnızca devkit'in yönettiği kayıtları siler. |
| `pack_uninstall_tool` | Aracı kaldırır. |
| `pack_project_paths` | Proje içinde oluşan yollar, ignore önerisiyle. |
| `pack_doctor <ajan> <kapsam>` | Kontrolleri çalıştırır, OK/WARN/FAIL döndürür. |

Ajanın pack için anlamı yoksa (ör. sadece Claude'da olan bir hook) sessizce atlanmaz, uyarı verilir, hata verilmez.

### B5. `install` akışı

1. Bayrakları ve pack listesini çöz. Bilinmeyen pack ise hata ver.
2. `--project` verilmişse dizin var mı kontrol et.
3. Her pack için sırayla:
   - `pack_install_tool`
   - Ajan bayrağı varsa her ajan için `pack_configure`
   - Proje kapsamıysa `.gitignore` işlemi (B7)
4. Her yazmadan önce hedef dosyanın zaman damgalı yedeği alınır.
5. Özet: ne kurulduğu, ne yazıldığı, ne atlandığı.

Her adım idempotent: ikinci çalıştırma hiçbir şeyi bozmaz, değişiklik yoksa "zaten güncel" der.

### B6. `uninstall` akışı

- Yalnızca devkit'in yönettiği anahtarlar ve blok silinir. Elle eklenmiş MCP kayıtlarına dokunulmaz.
- Yönetilen anahtarlar `devkit-` önekli bir işaretle tanınır.
- `.gitignore` içindeki `devkit (managed)` bloğu geri alınır.
- Araç kaldırmak varsayılan olarak sorar (`--yes` ile geçilir), çünkü araç başka yerlerden de kullanılıyor olabilir.
- `--keep-tool` ile sadece yapılandırma silinir.

### B7. Proje ve `.gitignore`

Her pack `pack_project_paths` ile proje yan ürünlerini bildirir, "ignore et / etme" varsayılanıyla birlikte.

1. Proje bir git deposu mu? Değilse bu adım atlanır, bilgi verilir.
2. Her yol için `git check-ignore -q <yol>` ile gerçek git kararına bakılır (global ignore ve `info/exclude` dahil).
3. Zaten ignore ediliyorsa dokunulmaz.
4. Yol git'te izleniyorsa (tracked) dokunulmaz, uyarı verilir.
5. Aksi halde `.gitignore` sonuna yönetilen blok eklenir:

```
# >>> devkit (managed) >>>
.serena/cache/
# <<< devkit (managed) <<<
```

- Dizinin tamamı değil, gereken alt yol ignore edilir. Bazı dizinler bilerek commit edilir (`.beads/`, `.serena/project.yml`).
- Proje bazlı ajan yapılandırma dosyalarına (`opencode.json`, `.mcp.json`, `.claude/settings.json`) dokunulmaz, sadece özet olarak listelenir.

### B8. `doctor`

Salt okunur, `--fix` yok. Çıktı her sorunu düzelten `devkit` komutuyla birlikte verir.

**Katmanlar**

1. **Araç:** PATH'te mi, sürüm okunuyor mu, kurulum yöntemi tutarlı mı.
2. **Ajan yapılandırması:** MCP kaydı var mı, komut yolu çalıştırılabilir mi, devkit yönetimli mi, hook/skill/talimat bloğu yerinde mi.
3. **Çalışma sağlığı (`--deep`):** MCP sunucusu başlıyor mu (zaman aşımı 10 sn, paralel). Pack'e özel deneme: `bd status`, `rtk gain`, basic-memory proje listesi, serena dil sunucusu ve proje dosyası, ctx sağlık kontrolü.
4. **Proje (`--project`):** `.gitignore` bloğu, `.beads`/`.serena` varlığı, yapılandırma dosyalarının geçerli JSON/TOML olması.

**Kurallar**

- Çıkış kodu: 0 = hepsi OK, 1 = uyarı, 2 = hata.
- İstenmeyen ajanlar kontrol edilmez. "Kurulu değil" hata sayılmaz.
- Çıktıda token, anahtar ya da ortam değişkeni değeri basılmaz.

Örnek çıktı:

```
beads    OK    araç 1.4.0 (brew)
         OK    opencode MCP kaydı
         WARN  claude MCP kaydı yok → devkit install beads --claude
serena   FAIL  ikili yok            → devkit install serena
```

### B9. `--dry-run`

Tüm komutlarda aynı sözleşme: hiçbir komut yürütülmez, hiçbir dosya yazılmaz, `[plan]` satırları basılır.

| Komut | `--dry-run` ne yapar |
|---|---|
| `install` | Kurulacak araçları, yazılacak anahtarları ve `.gitignore` satırlarını gösterir. |
| `uninstall` | Silinecek anahtarları ve ignore bloğunu gösterir. |
| `doctor` | Çalışacak kontrolleri listeler (özellikle `--deep`), çalıştırmaz. |

Örnek:

```
[plan] beads   araç: command -v bd; bd --version
[plan] beads   opencode: ~/.config/opencode/opencode.json içinde mcp.beads okunur
[plan] beads   deep: launch-mcp beads başlatılır (zaman aşımı 10 sn)
[plan] gitignore: ./.gitignore içinde .serena/cache/ ignore ediliyor mu (git check-ignore)
```

Uygulama: `lib/common.sh` içindeki tek `run` sarmalayıcısı. `DRY_RUN=1` iken komutu çalıştırmaz, basar. Tüm pack'ler yan etkili komutları buradan geçirir. Dry-run'da dosya sistemi ve PATH değişmediğini doğrulayan bir shell testi yazılır.

### B10. `list`

Pack'leri, kurulu sürümü, tespit edilen ajan kayıtlarını ve kapsamı tablo olarak gösterir (`--json` destekli).

### B11. Teknik kararlar

- Yalnızca `sh`/bash. JSON düzenleme için `jq` bağımlılığı önerilir. TOML (Codex) için güvenli bir ekle/çıkar yardımcısı `lib/config.sh` içinde yazılır.
- Her yazma yedekli ve idempotent. `set -euo pipefail` ve temiz çıkış kodları.
- Şablonlar pack'in yanında: `templates/<pack>/{opencode,claude,codex}.tmpl`. Ajan farkı tek yerde yönetilir. Yeni ajan eklemek `lib/agents.sh` içine yeni bir yazıcı eklemek demek.
- Test: `shellcheck` temiz, `test/` altında `--dry-run` ve idempotentlik testleri, geçici HOME dizininde kurulum testi.
- Platform: macOS (Homebrew) varsayımı.

### B12. Uygulama sırası

1. İskele: `devkit`, `lib/common.sh` (log, `run`, dry-run, yedek), `help`.
2. `lib/agents.sh` ve `lib/config.sh`: yolları ve yazıcıları, opencode ile başla.
3. `ctx` ve `rtk` pack'leri (global, basit).
4. `list` ve `doctor` (araç + ajan katmanları).
5. `beads` ve `serena` (proje kapsamı, `.gitignore` mantığı).
6. `basic-memory` pack'i.
7. `uninstall`.
8. Claude ve Codex yazıcıları.
9. `--deep`, `--json`, testler, README.

---

## Açık sorular ve önerilen varsayılanlar

| # | Soru | Önerim |
|---|---|---|
| 1 | Claude eklentileri de kopyalansın mı, klasör adları kısalsın mı? | Evet, evet. |
| 2 | Ajan bayrağı yoksa sadece araç mı kurulsun? | Evet. |
| 3 | `beads` ve `serena` varsayılan proje kapsamlı mı? | Evet. |
| 4 | `.beads/` ve `.serena/project.yml` commit edilsin, cache ignore edilsin mi? | Evet. |
| 5 | Proje yapılandırma dosyaları (`opencode.json` vb.) git'e girsin mi? | Dokunma, sadece listele. |
| 6 | `jq` bağımlılığı kabul mü? | Evet. |
| 7 | Sadece macOS mı, Linux da mı? | Önce macOS. |
| 8 | `doctor --fix` ilk sürümde olmasın mı? | Olmasın. |
| 9 | `--deep` varsayılan kapalı mı? | Kapalı. |
| 10 | `beads` için `~/.config/agent-tools/launch-mcp` devkit'in parçası mı? | Önce incelenecek. |
| 11 | Her aracın proje içinde gerçekte ne ürettiği (`.rtk`, `.context-mode` vb.) | Uygulamadan önce doğrulanacak, şu an tahmin. |
