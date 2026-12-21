(function () {
  "use strict";

  var STORAGE_KEY = "ai-dev-kit-lang";
  var DEFAULT_LANG = "en";

  var strings = {
    en: {
      "nav.why": "Why",
      "nav.packs": "Packs",
      "nav.usage": "Usage",
      "nav.plugins": "Plugins",
      "hero.badge": "In development · macOS",
      "hero.title": "One CLI for the tools your AI coding agents rely on.",
      "hero.lead": "devkit installs, configures and checks basic-memory, serena, ctx, rtk and beads for OpenCode, Claude Code and Codex, with plain shell commands.",
      "hero.cta1": "How to use",
      "hero.cta2": "View on GitHub",
      "why.title": "Why this exists",
      "why.a.title": "Setup is scattered",
      "why.a.text": "Each tool installs differently (brew, uv, npm) and each agent keeps its config in a different file and format.",
      "why.b.title": "Drift goes unnoticed",
      "why.b.text": "A missing MCP entry or a broken path only shows up when the agent misbehaves. There is no single place to check.",
      "why.c.title": "Repeat per project",
      "why.c.text": "Some tools are global, others live inside each project. Doing this by hand for every repo is slow and error-prone.",
      "why.note": "devkit gives you one idempotent, reversible command set. It backs up files before writing and only removes what it created.",
      "packs.title": "Packs",
      "packs.sub": "Each pack installs a tool and wires it into the agents you choose.",
      "packs.h.pack": "Pack",
      "packs.h.what": "What it gives your agent",
      "packs.h.scope": "Default scope",
      "packs.basic": "Notes that persist across chats.",
      "packs.serena": "Symbol-level code navigation and editing.",
      "packs.ctx": "Keeps large command output out of the conversation.",
      "packs.rtk": "Condenses terminal output to save tokens.",
      "packs.beads": "Task tracking that lives in the repository.",
      "scope.global": "global",
      "scope.project": "project",
      "usage.title": "How to use",
      "usage.s1": "1. Install packs",
      "usage.s2": "2. Preview before writing",
      "usage.s2t": "Prints every step as a plan. Nothing is run or written.",
      "usage.s3": "3. Check health",
      "usage.s3t": "Read-only. Each problem comes with the command that fixes it.",
      "usage.s4": "4. Remove cleanly",
      "usage.s4t": "Only entries created by devkit are removed. Your own settings stay untouched.",
      "usage.f1": "Without an agent flag, only the tool is installed.",
      "usage.f2": "In project scope, .gitignore is checked first; paths already ignored or tracked are left alone.",
      "usage.f3": "Every write is idempotent and backed up with a timestamp.",
      "plugins.title": "Plugins",
      "plugins.sub": "Agent-specific plugins live next to devkit, one folder per agent.",
      "plugins.codex": "Coming later.",
      "sponsor.label": "Sponsor",
      "sponsor.text": "Web hosting and domain services in Türkiye.",
      "footer.blog": "Blog"
    },
    tr: {
      "nav.why": "Neden",
      "nav.packs": "Paketler",
      "nav.usage": "Kullanım",
      "nav.plugins": "Eklentiler",
      "hero.badge": "Geliştirme aşamasında · macOS",
      "hero.title": "AI kodlama ajanlarının kullandığı araçlar için tek CLI.",
      "hero.lead": "devkit; basic-memory, serena, ctx, rtk ve beads araçlarını OpenCode, Claude Code ve Codex için düz shell komutlarıyla kurar, ayarlar ve kontrol eder.",
      "hero.cta1": "Nasıl kullanılır",
      "hero.cta2": "GitHub'da görüntüle",
      "why.title": "Neden var?",
      "why.a.title": "Kurulum dağınık",
      "why.a.text": "Her araç farklı kuruluyor (brew, uv, npm) ve her ajan ayarını farklı bir dosyada, farklı bir biçimde tutuyor.",
      "why.b.title": "Sapmalar fark edilmiyor",
      "why.b.text": "Eksik bir MCP kaydı ya da bozuk bir yol, ancak ajan beklenmedik davrandığında ortaya çıkıyor. Kontrol edecek tek bir yer yok.",
      "why.c.title": "Her projede tekrar",
      "why.c.text": "Bazı araçlar global, bazıları her projenin içinde yaşıyor. Her depo için elle yapmak yavaş ve hataya açık.",
      "why.note": "devkit tek, idempotent ve geri alınabilir bir komut seti sunar. Yazmadan önce yedek alır, yalnızca kendi oluşturduğunu kaldırır.",
      "packs.title": "Paketler",
      "packs.sub": "Her paket bir aracı kurar ve seçtiğin ajanlara bağlar.",
      "packs.h.pack": "Paket",
      "packs.h.what": "Ajanına ne kazandırır",
      "packs.h.scope": "Varsayılan kapsam",
      "packs.basic": "Sohbetler arasında kalıcı notlar.",
      "packs.serena": "Sembol düzeyinde kod gezinme ve düzenleme.",
      "packs.ctx": "Büyük komut çıktılarını konuşmanın dışında tutar.",
      "packs.rtk": "Terminal çıktısını özetleyerek token tasarrufu sağlar.",
      "packs.beads": "Depo içinde yaşayan görev takibi.",
      "scope.global": "global",
      "scope.project": "proje",
      "usage.title": "Nasıl kullanılır",
      "usage.s1": "1. Paketleri kur",
      "usage.s2": "2. Yazmadan önce önizle",
      "usage.s2t": "Her adımı plan olarak yazdırır. Hiçbir şey çalıştırılmaz ya da yazılmaz.",
      "usage.s3": "3. Sağlığı kontrol et",
      "usage.s3t": "Salt okunur. Her sorun, onu düzelten komutla birlikte gelir.",
      "usage.s4": "4. Temiz kaldır",
      "usage.s4t": "Yalnızca devkit'in oluşturduğu kayıtlar silinir. Kendi ayarlarına dokunulmaz.",
      "usage.f1": "Ajan bayrağı verilmezse yalnızca araç kurulur.",
      "usage.f2": "Proje kapsamında önce .gitignore kontrol edilir; zaten ignore edilen ya da git'te izlenen yollara dokunulmaz.",
      "usage.f3": "Her yazma idempotenttir ve zaman damgalı yedeği alınır.",
      "plugins.title": "Eklentiler",
      "plugins.sub": "Ajana özel eklentiler devkit'in yanında, her ajan için ayrı klasörde durur.",
      "plugins.codex": "Daha sonra gelecek.",
      "sponsor.label": "Sponsor",
      "sponsor.text": "Türkiye'de web hosting ve alan adı hizmetleri.",
      "footer.blog": "Blog"
    }
  };

  function storedLang() {
    try {
      var value = localStorage.getItem(STORAGE_KEY);
      return strings[value] ? value : null;
    } catch (error) {
      return null;
    }
  }

  function applyLang(lang) {
    var dict = strings[lang];
    document.documentElement.lang = lang;
    document.querySelectorAll("[data-i18n]").forEach(function (node) {
      var text = dict[node.getAttribute("data-i18n")];
      if (text !== undefined) node.textContent = text;
    });
    document.querySelectorAll(".lang button").forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.dataset.lang === lang));
    });
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch (error) {
      /* storage unavailable: language just won't persist */
    }
  }

  document.querySelectorAll(".lang button").forEach(function (button) {
    button.addEventListener("click", function () {
      applyLang(button.dataset.lang);
    });
  });

  var year = document.getElementById("year");
  if (year) year.textContent = String(new Date().getFullYear());

  applyLang(storedLang() || DEFAULT_LANG);
})();
