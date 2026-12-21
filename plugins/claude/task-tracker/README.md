# task-tracker

**English** · [Türkçe](#türkçe)

A local-first task tracker for Claude Code. After you and the AI agree on a plan, the AI records it as an **epic with subtasks** and keeps every task's status current while it works. You follow it live in a pane next to the chat: search, filter by status or label, and open any task to see its details, links and history.

No account, no server, no GitHub connection needed. Tasks are a plain JSON file in your project.

## What you get

- **A live task pane** beside the chat, updated as the AI works.
- **Two levels:** an epic (a top-level task with subtasks) and its subtasks, with a `done/total` progress count.
- **Statuses:** Created, In progress, Blocked, Completed, Cancelled, each with its own color.
- **Dates:** created, started, updated and completed times are kept. The list shows more date columns as the pane gets wider; the details always show them all.
- **Labels:** several per task, each label has its own color. Labels are separate from the epic a task belongs to.
- **Search and filters:** search title, description, labels and links; filter by status or label.
- **Task details:** description, note (for example why it is blocked), links to issues and pull requests, and a short history of who changed what (AI or you).
- **A skill** (`task-tracking`) that tells the AI when to create tasks, when to update them and how to attach issue and PR links from `gh`.

## Install from GitHub

```bash
claude plugin install task-tracker --marketplace yildizib/claude-code-task-plugin
```

In a session, the same is `/plugin install task-tracker --marketplace yildizib/claude-code-task-plugin`.

## Install locally

Get the folder first and note its absolute path, for example `/Users/you/Projects/claude-code-task-plugin`.

### Option A: try it for one session (nothing is installed)

```bash
claude --plugin-dir /absolute/path/to/claude-code-task-plugin
```

For the Claude desktop app, which has no flag, put the folder in `~/.claude/settings.json` and restart the app:

```json
{
  "env": { "CLAUDE_CODE_PLUGIN_DIRS": "/absolute/path/to/claude-code-task-plugin" }
}
```

Edits to the plugin's files reload by themselves while you develop.

### Option B: install it for good from the local folder

This repository is also a one-plugin marketplace, so you can install from its path.

In a terminal session:

```
/plugin install task-tracker --marketplace /absolute/path/to/claude-code-task-plugin
```

From a shell:

```bash
claude plugin install task-tracker --marketplace /absolute/path/to/claude-code-task-plugin
```

In the desktop app (where `/plugin` does not run): click **+** next to the prompt box, then **Plugins**, **Add marketplace** with the folder path, then **Add plugin**.

Answer `y` to "Add marketplace?" and pick the **user** scope to have it in every session. The plugin is active right away.

## Use it

1. Open the pane with the **Tasks** button above the prompt, or with `/board` (it also opens by itself when the project already has tasks, or when the AI creates the first ones).
2. Ask Claude to plan something. The plan becomes an epic with subtasks.
3. As the AI works, statuses change from Created to In progress to Completed. If it gets stuck it marks the task Blocked and writes why in the note.
4. Click a task to open its details, or an epic to see its subtasks; each fills the pane, with a button to go back. Long lists turn in pages instead of scrolling. Change a task's status yourself with the Stage selector in its details, or click the circle at the start of a row to complete or reopen it.
5. **Recent** at the top holds the last 10 tasks whose status changed. Completed tasks are hidden; **Show completed** lists only those, latest first, and **Show open tasks** goes back.
6. Search or filter at the top; **Clear filters** resets them.

To attach links, tell the AI "link the PR to this task". It reads the URL from `gh` (for example `gh pr view --json url,title`) and never guesses one.

## Where the data lives

Tasks are kept per project, in `.claude/tasks.json` under the project's root, so each project has its own board. It is readable JSON: commit it to share the board with your team, or add it to `.gitignore` to keep it private. If you edit it by hand, press **Refresh** in the pane.

## For the AI: tools

| Tool | What it does |
| --- | --- |
| `task_create` | Create a task, or an epic with `subtasks` in one call. |
| `task_update` | Change status, title, description, note, labels, or add links. |
| `task_list` | List or search tasks; with `id`, show one in full. |
| `task_label` | Create a label or change its color. |

## Limits of this first version

- No task deletion (use Cancelled), and no way to add a task from the pane yet: the AI creates them.
- Label colors can only be changed through the AI (`task_label`).
- Nothing syncs with GitHub; issue and PR URLs are plain links on a task.

## Develop

```bash
claude plugin validate .
```

The code is in `hooks/` (`model.ts` holds the task logic, `register.tsx` the tools and the pane, `look.ts` the colors, pills and dates) and the skill in `skills/task-tracking/`.

---

## Türkçe

[English](#task-tracker) · **Türkçe**

Claude Code için yerel (local-first) bir görev takip aracı. Sen ve AI bir plan üzerinde anlaşınca AI planı **alt görevli bir epic** olarak kaydeder ve çalışırken her görevin durumunu günceller. Sohbetin yanındaki bir panelde canlı takip edersin: arama yapabilir, duruma veya etikete göre filtreleyebilir, herhangi bir görevi açıp detayını, bağlantılarını ve geçmişini görebilirsin.

Hesap, sunucu ya da GitHub bağlantısı gerekmez. Görevler projendeki düz bir JSON dosyasında durur.

## Neler sunuyor

- **Canlı görev paneli:** AI çalıştıkça güncellenir.
- **Tarihler:** oluşturulma, başlama, güncellenme ve tamamlanma zamanları tutulur. Panel genişledikçe listede daha çok tarih sütunu görünür; detayda hepsi her zaman vardır.
- **İki seviye:** epic (alt görevi olan üst seviye görev) ve alt görevleri; `biten/toplam` ilerleme sayacı.
- **Durumlar:** Created (oluşturuldu), In progress (işlemde), Blocked (engelli), Completed (tamamlandı), Cancelled (iptal). Her birinin rengi ayrı.
- **Etiketler:** bir göreve birden fazla etiket verilebilir, her etiketin kendi rengi vardır. Etiketler, görevin ait olduğu epic'ten ayrıdır.
- **Arama ve filtre:** başlık, açıklama, etiket ve bağlantılarda arama; duruma veya etikete göre filtre.
- **Görev detayı:** açıklama, not (örneğin neden engelli olduğu), issue ve PR bağlantıları ve kimin (AI mı sen mi) neyi değiştirdiğini gösteren kısa geçmiş.
- **Bir skill** (`task-tracking`): AI'a görevleri ne zaman açacağını, ne zaman güncelleyeceğini ve `gh` çıktısından issue/PR linklerini nasıl ekleyeceğini anlatır.

## GitHub'dan kurulum

```bash
claude plugin install task-tracker --marketplace yildizib/claude-code-task-plugin
```

Oturum içinde aynısı: `/plugin install task-tracker --marketplace yildizib/claude-code-task-plugin`.

## Yerelde kurulum

Önce klasörü indir ve mutlak yolunu not et; örneğin `/Users/sen/Projects/claude-code-task-plugin`.

### Seçenek A: tek oturumluk deneme (kurulum yapılmaz)

```bash
claude --plugin-dir /absolute/path/to/claude-code-task-plugin
```

Bayrak kullanamadığın Claude masaüstü uygulamasında klasörü `~/.claude/settings.json` içine yaz ve uygulamayı yeniden başlat:

```json
{
  "env": { "CLAUDE_CODE_PLUGIN_DIRS": "/absolute/path/to/claude-code-task-plugin" }
}
```

Geliştirirken plugin dosyalarındaki değişiklikler kendiliğinden yeniden yüklenir.

### Seçenek B: yerel klasörden kalıcı kurulum

Bu repo aynı zamanda tek pluginlik bir marketplace'tir; klasör yolundan kurabilirsin.

Terminal oturumunda:

```
/plugin install task-tracker --marketplace /absolute/path/to/claude-code-task-plugin
```

Shell'den:

```bash
claude plugin install task-tracker --marketplace /absolute/path/to/claude-code-task-plugin
```

Masaüstü uygulamasında (`/plugin` çalışmaz): prompt kutusunun yanındaki **+**'ya tıkla, sonra **Plugins**, **Add marketplace** ile klasör yolunu gir, ardından **Add plugin**.

"Add marketplace?" sorusuna `y` de ve her oturumda kullanmak için **user** kapsamını seç. Plugin hemen aktif olur.

## Kullanım

1. Paneli mesaj kutusunun üstündeki **Tasks** düğmesiyle veya `/board` ile aç (projede zaten görev varsa ya da AI ilk görevleri oluşturunca kendiliğinden açılır).
2. Claude'dan bir şey planlamasını iste. Plan, alt görevli bir epic'e dönüşür.
3. AI çalışırken durumlar Created'dan In progress'e, oradan Completed'a geçer. Takılırsa görevi Blocked yapar ve nedenini nota yazar.
4. Detayı için bir göreve, alt görevleri için bir epic'e tıkla; ikisi de paneli kaplar, geri dönmek için düğmesi vardır. Uzun listeler kaydırılmaz, sayfa sayfa gezilir. Görevin durumunu detaydaki Stage seçicisiyle kendin de değiştirebilirsin; satır başındaki daire görevi tamamlar ya da yeniden açar.
5. En üstteki **Recent**, durumu en son değişen 10 görevi gösterir. Tamamlananlar gizlidir; **Show completed** yalnızca onları, en yenisi üstte olacak şekilde listeler; **Show open tasks** geri döner.
6. Üstten ara veya filtrele; **Clear filters** filtreleri sıfırlar.

Bağlantı eklemek için AI'a "PR'ı bu göreve bağla" de. URL'yi `gh`'den okur (örneğin `gh pr view --json url,title`), asla tahmin etmez.

## Veri nerede duruyor

Görevler proje bazında tutulur: her projenin kök klasöründeki `.claude/tasks.json` dosyasında, yani her projenin kendi panosu vardır. Okunabilir bir JSON'dur: panoyu ekiple paylaşmak için commit'le, gizli tutmak için `.gitignore`'a ekle. Elle düzenlersen panelde **Refresh**'e bas.

## AI için araçlar

| Araç | Ne yapar |
| --- | --- |
| `task_create` | Bir görev ya da tek çağrıda `subtasks` ile epic oluşturur. |
| `task_update` | Durum, başlık, açıklama, not, etiket değiştirir veya link ekler. |
| `task_list` | Görevleri listeler veya arar; `id` ile birinin tamamını gösterir. |
| `task_label` | Etiket oluşturur veya rengini değiştirir. |

## İlk sürümün sınırları

- Görev silme yok (İptal'i kullan) ve panelden görev ekleme henüz yok: görevleri AI açar.
- Etiket renkleri yalnızca AI üzerinden (`task_label`) değiştirilebilir.
- GitHub ile senkron yok; issue ve PR URL'leri görev üzerinde düz bağlantılardır.

## Geliştirme

```bash
claude plugin validate .
```

Kod `hooks/` altındadır (`model.ts` görev mantığını, `register.tsx` araçları ve paneli, `look.ts` renkleri, rozetleri ve tarihleri içerir), skill ise `skills/task-tracking/` altındadır.
