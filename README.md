# ai-dev-kit

AI kodlama ajanları (OpenCode, Claude Code, Codex) için kişisel geliştirme araç seti. İki parçadan oluşur:

- **`devkit`**: Ajanların kullandığı araçları (basic-memory, serena, ctx, rtk, beads) tek komutla kuran, ayarlayan ve kontrol eden shell CLI.
- **`plugins/`**: Ajanlara özel eklentiler (`opencode/`, `claude/`, `codex/`).

## devkit

```
devkit install   <pack>... | all   [--opencode] [--claude] [--codex] [--global | --project <yol>] [--dry-run]
devkit uninstall <pack>... | all   [aynı bayraklar]
devkit doctor    [<pack>...]       [--deep] [--json]
devkit list
```

Örnekler:

```
devkit install all --opencode --claude --codex
devkit install beads serena --project . --opencode
devkit doctor --deep
```

Ajan bayrağı verilmezse yalnızca araç kurulur. `--dry-run` hiçbir şey yazmadan ne yapılacağını gösterir. Proje kapsamında kurulumda `.gitignore` kontrol edilir, gerekli yollar eklenir, zaten ignore edilenlere dokunulmaz.

Pack'ler: `basic-memory`, `serena`, `ctx`, `rtk`, `beads`.

## plugins

| Klasör | İçerik |
|---|---|
| `plugins/opencode/` | ssh-manager, ssh-sidebar, usage-sidebar, agents-sidebar, worktree-sidebar, beads-sidebar, project-memory |
| `plugins/claude/` | mask, task-tracker, token-saver |
| `plugins/codex/` | henüz boş |

## Durum

Tasarım aşamasında. Ayrıntılar: [docs/devkit-plan-product.md](docs/devkit-plan-product.md). Platform: macOS.
