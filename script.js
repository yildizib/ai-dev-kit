(function () {
  "use strict";

  var STORAGE_KEY = "ai-dev-kit-lang";
  var DEFAULT_LANG = "en";

  var strings = {
    en: {
      "nav.devkit": "devkit",
      "nav.plugins": "Plugins",
      "nav.usage": "Usage",
      "hero.badge": "In development · macOS & Linux",
      "hero.title": "The solo developer's toolbox for building with AI agents.",
      "hero.lead": "You are the whole team, and your AI agent is your colleague. ai-dev-kit gives that colleague a memory, a map of your code, a task board and a tight token budget, and gives you the panels to see it all. One command sets it up.",
      "hero.cta1": "Meet devkit",
      "hero.cta2": "Browse the plugins",
      "stats.cli": "command-line installer",
      "stats.packs": "tool packs",
      "stats.plugins": "agent plugins",
      "stats.agents": "supported agents",
      "why.title": "Why this exists",
      "why.a.title": "You are the whole team",
      "why.a.text": "Nobody else sets up your tooling. Every hour spent on config is an hour not spent building your product.",
      "why.b.title": "The toolbox keeps growing",
      "why.b.text": "Memory, code navigation, task tracking and token savings each install differently, and each agent wires them in its own way.",
      "why.c.title": "Setups drift apart",
      "why.c.text": "Across machines and repos, a missing entry or a broken path only shows up when the agent misbehaves. devkit makes that visible.",
      "devkit.eyebrow": "Part one",
      "devkit.story": "Working alone with an AI agent means assembling a toolbox: memory that survives between chats, code navigation that understands symbols, a task board, and ways to stop wasting tokens. Each piece installs differently, and each agent (OpenCode, Claude Code, Codex) wants it wired in its own way. devkit is the small shell program that does that assembly for you, and keeps it healthy afterwards. It needs only bash and jq.",
      "devkit.packsTitle": "Five packs, each one a problem solved",
      "devkit.cmdTitle": "Four commands, and they are careful",
      "devkit.install": "Installs tools and wires them into the agents you pick, globally or per project.",
      "devkit.doctor": "A read-only health check. Every problem it finds comes with the command that fixes it.",
      "devkit.uninstall": "Removes only what devkit created. Your own settings are never touched.",
      "devkit.list": "Shows the available packs and what is installed where.",
      "devkit.careful": "Every write is idempotent and backed up with a timestamp first. --dry-run prints the whole plan before anything happens. In a project, .gitignore is checked and paths that are already ignored or tracked are left alone.",
      "packs.basic": "Your agent forgets everything when a chat ends. Basic Memory keeps decisions, lessons and notes as plain Markdown that every future chat can read.",
      "packs.serena": "Reading whole files to change one function wastes tokens and attention. Serena lets the agent navigate by symbol: jump to a definition, find its references, edit just that body.",
      "packs.ctx": "A test run or a log can dump thousands of lines into the conversation. ctx runs the work in a sandbox and returns only the answer; the rest stays searchable.",
      "packs.rtk": "Everyday commands print far more than the model needs. rtk condenses the output of git, ls and friends before it reaches the agent, so the same work costs a fraction of the tokens.",
      "packs.beads": "A plan that lives only in a chat dies with it. Beads is a task tracker inside the repository, so any agent in any session can pick the work up where it stopped.",
      "scope.global": "global",
      "scope.project": "project",
      "plugins.eyebrow": "Part two",
      "plugins.title": "Plugins",
      "plugins.story": "The tools work in the background. Plugins are what you actually see and feel while you build: panels beside the chat that show what your agents are doing, where the plan stands and what it costs, and guards that keep your secrets and your token budget safe. Ten plugins today, one folder per agent.",
      "plugins.see": "Where you see it:",
      "plugins.source": "Source",
      "plugins.installNote": "Installing plugins through devkit is planned. Until then, every plugin folder has a README with a short manual setup.",
      "filter.all": "All",
      "g.agents.title": "See what your agents are doing",
      "g.agents.sub": "Delegating is only comfortable when you can look over the shoulder.",
      "g.state.title": "Keep the plan, the memory and the budget in sight",
      "g.state.sub": "What is left to do, what you already decided, and what it all costs.",
      "g.ssh.title": "Reach your servers without handing over the keys",
      "g.ssh.sub": "A solo developer is also the ops team.",
      "g.claude.title": "Guards and a plan for Claude Code",
      "g.claude.sub": "Keep secrets private, keep the plan honest, keep the budget under control.",
      "g.codex.title": "Coming later",
      "g.codex.sub": "The folder is reserved. devkit already installs the packs for Codex today.",
      "p.agents.tag": "Subagents",
      "p.agents.story": "Hand a few tasks to subagents and it is easy to lose the thread: who is still working, who is stuck waiting for your approval, who quietly failed? This section lists every subagent of your project as it runs, with elapsed time and a clear state: running, waiting, finished, failed or stopped. Click one to follow its messages and tool calls live.",
      "p.agents.see": "In the sidebar under \"Agents\", with the number of active and past ones.",
      "p.worktree.tag": "Git",
      "p.worktree.story": "Git worktrees are how a solo developer works on several things at once, and how branches get forgotten. The sidebar lists every worktree of the repository with its branch, a marker for the current one and a short diff summary against its base. Open the built-in diff viewer to review local changes or commits against any branch, without leaving the agent.",
      "p.worktree.see": "In the sidebar under \"Working branches\". Keys: 1, 2, 3 switch the view, b picks the base, f picks a file.",
      "p.beads.tag": "Tasks",
      "p.beads.story": "The face of the Beads pack: your task board, always next to the chat. Tasks are grouped by state (in progress, ready, waiting, blocked, failed, done, cancelled) and a click opens priority, type, assignee, what a task waits on, notes and the close reason. It only reads; you and your agent change tasks with bd. No Beads in the project yet? A button sets it up.",
      "p.beads.see": "In the sidebar under \"Beads\". Needs the beads pack.",
      "p.memory.tag": "Memory",
      "p.memory.story": "Notes from earlier chats only help if you can find them. This section gathers your Basic Memory vaults and the project's Serena memories, sorts them by project and by kind (decisions, lessons learned, technical notes, bugs and fixes) and lets you read, search or jump back into an earlier OpenCode session of the same project. Your active project comes first.",
      "p.memory.see": "In the sidebar under your project's name.",
      "p.usage.tag": "Quota",
      "p.usage.story": "How much quota is left before the window resets? How many tokens did this session burn, and how many did rtk and ctx save? This panel answers with your ChatGPT / Codex and Claude quota (the 5-hour and weekly windows), the session's input, output and cache tokens, and a list of where the context is going, largest first. It signs in to nothing on its own and stores no token.",
      "p.usage.see": "In the sidebar. Open sections refresh every minute.",
      "p.sshm.tag": "Servers",
      "p.sshm.story": "Saves your SSH servers so the AI can run a command or move a file on them (\"On demo, show disk usage\") while passwords and keys never enter the conversation. Profiles sit in an encrypted local vault whose key lives in your OS keyring. The AI gets six tools (list, connect, exec, upload, download, disconnect); each call asks for permission and names the server. The host fingerprint is checked on first login, and a changed key blocks the connection.",
      "p.sshm.see": "The /ssh command in the TUI: add, test, edit, groups, sudo, key install.",
      "p.sshs.tag": "Sidebar",
      "p.sshs.story": "The display companion of ssh-manager. It lists your saved servers by number, alias and host, grouped as in the manager, so \"connect to server 2\" is always one glance away. A click shows port, user, authentication method and the SHA-256 host fingerprint. It never connects and never sees a password or key.",
      "p.sshs.see": "In the sidebar under \"SSH servers\". Needs ssh-manager.",
      "p.mask.tag": "Privacy",
      "p.mask.story": "Some data should never reach a model. mask masks secrets, e-mail, phone numbers, IBANs, cards, national and tax IDs, amounts and addresses, both in what you type and in what commands print: the model sees [MASKED:EMAIL] instead of the value. It denies Read, Edit and Write on .env files, private keys, credentials and kubeconfig, and scans documents (docx, xlsx, pptx, csv, PDF, images), asking before it sends one that holds sensitive data. A local Ollama model can optionally spot person names; without it the rules keep working.",
      "p.mask.see": "Toasts when something is masked, a question before a sensitive file goes out, and the /mask pane for your own rules.",
      "p.tracker.tag": "Tasks",
      "p.tracker.story": "After you and the AI agree on a plan, it records the plan as an epic with subtasks and keeps every status current while it works: created, in progress, blocked, completed or cancelled. Tasks carry notes, issue and PR links, labels, dates and a short history of who changed what, you or the AI. Everything is one JSON file in your project, with no account and no server.",
      "p.tracker.see": "A live Tasks pane beside the chat, a footer button with done/total, and the /board command.",
      "p.saver.tag": "Tokens",
      "p.saver.story": "Conservative, recoverable token savings: whatever it trims stays on disk or is replaced by a clear pointer, so nothing the model might need is silently lost. It blocks a third identical read of an unchanged file, truncates huge command output, minifies large JSON, folds repetitive logs and summarizes test runs. It warns as the context fills and can compact between turns. It never summarizes with an LLM, fails open on any error, and one variable switches it all off.",
      "p.saver.see": "A Token Saver side panel (session, project, all projects) and the /token-saver usage report.",
      "usage.title": "How to use",
      "usage.s1": "1. Install packs",
      "usage.s2": "2. Preview before writing",
      "usage.s2t": "Prints every step as a plan. Nothing is run or written.",
      "usage.s3": "3. Check health",
      "usage.s3t": "Read-only. Each problem comes with the command that fixes it.",
      "usage.s4": "4. Remove cleanly",
      "usage.s4t": "Only entries created by devkit are removed. Your own settings stay untouched.",
      "usage.f1": "Without an agent flag, only the tool is installed.",
      "sponsor.label": "Sponsor",
      "sponsor.text": "Web hosting and domain services in Türkiye.",
      "footer.blog": "Blog"
    },
    tr: {
      "nav.devkit": "devkit",
      "nav.plugins": "Eklentiler",
      "nav.usage": "Kullanım",
      "hero.badge": "Geliştirme aşamasında · macOS & Linux",
      "hero.title": "AI ajanlarıyla ürün geliştiren solo geliştiricinin alet çantası.",
      "hero.lead": "Tüm ekip sensin, AI ajanın da iş arkadaşın. ai-dev-kit bu arkadaşa bir hafıza, kodunun haritası, bir görev panosu ve disiplinli bir token bütçesi verir; sana da hepsini görebileceğin panelleri. Tek komutla kurulur.",
      "hero.cta1": "devkit'i tanı",
      "hero.cta2": "Eklentilere göz at",
      "stats.cli": "komut satırı kurucu",
      "stats.packs": "araç paketi",
      "stats.plugins": "ajan eklentisi",
      "stats.agents": "desteklenen ajan",
      "why.title": "Neden var?",
      "why.a.title": "Tüm ekip sensin",
      "why.a.text": "Araçlarını senin yerine kuracak kimse yok. Ayara harcanan her saat, ürününü geliştirmediğin bir saat.",
      "why.b.title": "Alet çantası büyüyor",
      "why.b.text": "Hafıza, kod gezinme, görev takibi ve token tasarrufu farklı kuruluyor, her ajan da bunları kendi yöntemiyle bağlıyor.",
      "why.c.title": "Kurulumlar birbirinden uzaklaşır",
      "why.c.text": "Makineler ve depolar arasında eksik bir kayıt ya da bozuk bir yol, ancak ajan beklenmedik davrandığında ortaya çıkar. devkit bunu görünür kılar.",
      "devkit.eyebrow": "Birinci bölüm",
      "devkit.story": "Bir AI ajanıyla tek başına çalışmak, bir alet çantası kurmak demek: sohbetler arasında yaşayan hafıza, sembolleri anlayan kod gezinme, bir görev panosu ve token israfını önleyen yöntemler. Her parça farklı kurulur, her ajan (OpenCode, Claude Code, Codex) da onu kendi yöntemiyle bağlamak ister. devkit bu kurulumu senin yerine yapan, sonrasında da sağlıklı tutan küçük bir shell programı. Yalnızca bash ve jq yeterli.",
      "devkit.packsTitle": "Beş paket, her biri çözülmüş bir dert",
      "devkit.cmdTitle": "Dört komut, ve özenlidirler",
      "devkit.install": "Araçları kurar ve seçtiğin ajanlara bağlar; global ya da proje bazında.",
      "devkit.doctor": "Salt okunur sağlık kontrolü. Bulduğu her sorun, onu düzelten komutla birlikte gelir.",
      "devkit.uninstall": "Yalnızca devkit'in oluşturduğunu kaldırır. Kendi ayarlarına asla dokunmaz.",
      "devkit.list": "Mevcut paketleri ve nelerin nerede kurulu olduğunu gösterir.",
      "devkit.careful": "Her yazma idempotenttir ve önce zaman damgalı yedeği alınır. --dry-run, hiçbir şey olmadan önce tüm planı yazdırır. Projede .gitignore kontrol edilir; zaten ignore edilen ya da git'te izlenen yollara dokunulmaz.",
      "packs.basic": "Sohbet bitince ajanın her şeyi unutur. Basic Memory kararları, dersleri ve notları düz Markdown olarak saklar; sonraki her sohbet onları okuyabilir.",
      "packs.serena": "Tek bir fonksiyonu değiştirmek için dosyaların tamamını okumak token ve dikkat israfı. Serena ajanın sembollerle gezinmesini sağlar: tanıma git, referansları bul, yalnızca o gövdeyi düzenle.",
      "packs.ctx": "Bir test çalıştırması ya da log, konuşmaya binlerce satır boşaltabilir. ctx işi bir kum havuzunda yapar ve yalnızca cevabı döndürür; gerisi aranabilir kalır.",
      "packs.rtk": "Gündelik komutlar modelin ihtiyacından çok daha fazlasını yazdırır. rtk, git, ls ve benzerlerinin çıktısını ajana ulaşmadan özetler; aynı iş token'ın çok küçük bir kısmına mal olur.",
      "packs.beads": "Yalnızca sohbette yaşayan bir plan, sohbetle birlikte ölür. Beads depo içinde bir görev takipçisidir; her oturumdaki her ajan işi kaldığı yerden alabilir.",
      "scope.global": "global",
      "scope.project": "proje",
      "plugins.eyebrow": "İkinci bölüm",
      "plugins.title": "Eklentiler",
      "plugins.story": "Araçlar arka planda çalışır. Eklentiler ise ürün geliştirirken gerçekten gördüğün ve hissettiğin kısım: sohbetin yanında ajanlarının ne yaptığını, planın nerede olduğunu ve bunun neye mal olduğunu gösteren paneller; sırlarını ve token bütçeni koruyan bekçiler. Bugün on eklenti var, her ajan için ayrı klasörde.",
      "plugins.see": "Nerede görürsün:",
      "plugins.source": "Kaynak",
      "plugins.installNote": "Eklentileri devkit ile kurmak planlanıyor. O zamana kadar her eklenti klasöründe kısa bir elle kurulum anlatan README var.",
      "filter.all": "Tümü",
      "g.agents.title": "Ajanlarının ne yaptığını gör",
      "g.agents.sub": "İş devretmek, omzunun üzerinden bakabildiğinde rahattır.",
      "g.state.title": "Planı, hafızayı ve bütçeyi gözünün önünde tut",
      "g.state.sub": "Yapılacaklar, verdiğin kararlar ve hepsinin maliyeti.",
      "g.ssh.title": "Anahtarları teslim etmeden sunucularına ulaş",
      "g.ssh.sub": "Solo geliştirici aynı zamanda operasyon ekibidir.",
      "g.claude.title": "Claude Code için bekçiler ve bir plan",
      "g.claude.sub": "Sırlar gizli kalsın, plan dürüst kalsın, bütçe kontrolde kalsın.",
      "g.codex.title": "Daha sonra gelecek",
      "g.codex.sub": "Klasör ayrılmış durumda. devkit paketleri bugün Codex için zaten kuruyor.",
      "p.agents.tag": "Alt ajanlar",
      "p.agents.story": "Birkaç işi alt ajanlara verince ipin ucunu kaçırmak kolay: kim hâlâ çalışıyor, kim onayını bekleyip takılmış, kim sessizce başarısız olmuş? Bu bölüm projenin her alt ajanını çalışırken listeler; geçen süre ve net bir durumla: çalışıyor, bekliyor, bitti, başarısız ya da durduruldu. Birine tıkla, mesajlarını ve araç çağrılarını canlı izle.",
      "p.agents.see": "Kenar çubuğunda \"Agents\" altında; aktif ve geçmiş sayısıyla.",
      "p.worktree.tag": "Git",
      "p.worktree.story": "Git worktree'ler, solo geliştiricinin aynı anda birkaç işi yürütme yöntemi; aynı zamanda dalların unutulma yolu. Kenar çubuğu deponun her worktree'sini dalıyla, geçerli olanın işaretiyle ve tabanına göre kısa bir fark özetiyle listeler. Yerleşik diff görüntüleyiciyi aç; ajandan çıkmadan yerel değişiklikleri ya da commit'leri herhangi bir dalla karşılaştır.",
      "p.worktree.see": "Kenar çubuğunda \"Working branches\" altında. Tuşlar: 1, 2, 3 görünümü değiştirir, b tabanı, f dosyayı seçer.",
      "p.beads.tag": "Görevler",
      "p.beads.story": "Beads paketinin yüzü: görev panon, hep sohbetin yanında. Görevler duruma göre gruplanır (sürüyor, hazır, bekliyor, engelli, başarısız, bitti, iptal) ve tıklayınca öncelik, tür, atanan, neyi beklediği, notlar ve kapanış nedeni açılır. Yalnızca okur; görevleri sen ve ajanın bd ile değiştirirsiniz. Projede Beads yok mu? Bir düğme kurar.",
      "p.beads.see": "Kenar çubuğunda \"Beads\" altında. beads paketi gerekir.",
      "p.memory.tag": "Hafıza",
      "p.memory.story": "Eski sohbetlerin notları, ancak bulabilirsen işe yarar. Bu bölüm Basic Memory kasalarını ve projenin Serena hafızalarını toplar; proje ve türe göre (kararlar, çıkarılan dersler, teknik notlar, hatalar ve çözümler) sıralar; okumanı, aramanı ya da aynı projenin eski bir OpenCode oturumuna dönmeni sağlar. Aktif projen en başta gelir.",
      "p.memory.see": "Kenar çubuğunda projenin adı altında.",
      "p.usage.tag": "Kota",
      "p.usage.story": "Pencere sıfırlanmadan önce ne kadar kota kaldı? Bu oturum kaç token yaktı, rtk ve ctx kaç tanesini kurtardı? Bu panel şunlarla yanıtlar: ChatGPT / Codex ve Claude kotan (5 saatlik ve haftalık pencereler), oturumun girdi, çıktı ve önbellek token'ları, bağlamın nereye gittiğinin büyükten küçüğe listesi. Kendi başına hiçbir yere giriş yapmaz, token saklamaz.",
      "p.usage.see": "Kenar çubuğunda. Açık bölümler her dakika yenilenir.",
      "p.sshm.tag": "Sunucular",
      "p.sshm.story": "SSH sunucularını kaydeder; AI, parolalar ve anahtarlar konuşmaya hiç girmeden bir komut çalıştırabilir ya da dosya taşıyabilir (\"demo'da disk kullanımını göster\"). Profiller, anahtarı işletim sistemi anahtarlığında duran şifreli bir yerel kasada durur. AI altı araç alır (list, connect, exec, upload, download, disconnect); her çağrı izin ister ve sunucuyu adıyla söyler. Host parmak izi ilk girişte doğrulanır, anahtar değişirse bağlantı engellenir.",
      "p.sshm.see": "TUI'de /ssh komutu: ekle, test et, düzenle, gruplar, sudo, anahtar kurulumu.",
      "p.sshs.tag": "Kenar çubuğu",
      "p.sshs.story": "ssh-manager'ın görüntü arkadaşı. Kayıtlı sunucularını numara, takma ad ve host ile, yöneticideki gibi gruplayarak listeler; \"2 numaralı sunucuya bağlan\" hep bir bakış uzağında. Tıklayınca port, kullanıcı, kimlik doğrulama yöntemi ve SHA-256 host parmak izi görünür. Asla bağlanmaz, parola ya da anahtar görmez.",
      "p.sshs.see": "Kenar çubuğunda \"SSH servers\" altında. ssh-manager gerekir.",
      "p.mask.tag": "Gizlilik",
      "p.mask.story": "Bazı veriler asla modele ulaşmamalı. mask; gizli anahtarları, e-postayı, telefonu, IBAN'ı, kartları, kimlik ve vergi numaralarını, tutarları ve adresleri, hem yazdıklarında hem komutların çıktısında maskeler: model değer yerine [MASKED:EMAIL] görür. .env dosyalarında, özel anahtarlarda, credentials ve kubeconfig'de Read, Edit ve Write'ı reddeder; belgeleri (docx, xlsx, pptx, csv, PDF, görseller) tarar ve hassas veri içerenleri göndermeden önce sorar. Yerel bir Ollama modeli isteğe bağlı olarak kişi adlarını yakalayabilir; olmadan da kurallar çalışmaya devam eder.",
      "p.mask.see": "Bir şey maskelenince bildirim, hassas bir dosya çıkmadan önce soru ve kendi kuralların için /mask paneli.",
      "p.tracker.tag": "Görevler",
      "p.tracker.story": "Sen ve AI bir planda anlaştıktan sonra AI planı alt görevli bir epic olarak kaydeder ve çalışırken her durumu güncel tutar: oluşturuldu, sürüyor, engelli, tamamlandı ya da iptal. Görevler not, issue ve PR bağlantıları, etiketler, tarihler ve kimin neyi değiştirdiğinin (sen mi AI mı) kısa geçmişini taşır. Hepsi projende tek bir JSON dosyası; hesap yok, sunucu yok.",
      "p.tracker.see": "Sohbetin yanında canlı Tasks paneli, biten/toplam yazan alt çubuk düğmesi ve /board komutu.",
      "p.saver.tag": "Token",
      "p.saver.story": "Temkinli ve geri alınabilir token tasarrufu: kırptığı her şey diskte kalır ya da net bir işaretçiyle değiştirilir; modelin ihtiyaç duyabileceği hiçbir şey sessizce kaybolmaz. Değişmemiş bir dosyanın üçüncü aynı okumasını engeller, dev komut çıktısını keser, büyük JSON'u küçültür, tekrarlayan logları katlar ve test çalıştırmalarını özetler. Bağlam dolarken uyarır, turlar arasında sıkıştırabilir. Asla LLM ile özet çıkarmaz, her hatada açık kalır (fail open), tek bir değişkenle tamamen kapanır.",
      "p.saver.see": "Token Saver yan paneli (oturum, proje, tüm projeler) ve /token-saver usage raporu.",
      "usage.title": "Nasıl kullanılır",
      "usage.s1": "1. Paketleri kur",
      "usage.s2": "2. Yazmadan önce önizle",
      "usage.s2t": "Her adımı plan olarak yazdırır. Hiçbir şey çalıştırılmaz ya da yazılmaz.",
      "usage.s3": "3. Sağlığı kontrol et",
      "usage.s3t": "Salt okunur. Her sorun, onu düzelten komutla birlikte gelir.",
      "usage.s4": "4. Temiz kaldır",
      "usage.s4t": "Yalnızca devkit'in oluşturduğu kayıtlar silinir. Kendi ayarlarına dokunulmaz.",
      "usage.f1": "Ajan bayrağı verilmezse yalnızca araç kurulur.",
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

  function applyFilter(agent) {
    document.querySelectorAll(".plugin-group").forEach(function (group) {
      group.hidden = agent !== "all" && group.dataset.agent !== agent;
    });
    document.querySelectorAll(".filter button").forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.dataset.filter === agent));
    });
  }

  document.querySelectorAll(".lang button").forEach(function (button) {
    button.addEventListener("click", function () {
      applyLang(button.dataset.lang);
    });
  });

  document.querySelectorAll(".filter button").forEach(function (button) {
    button.addEventListener("click", function () {
      applyFilter(button.dataset.filter);
    });
  });

  var year = document.getElementById("year");
  if (year) year.textContent = String(new Date().getFullYear());

  applyLang(storedLang() || DEFAULT_LANG);
})();
