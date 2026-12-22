# mask

A Claude Code mod that keeps sensitive data away from the model.

## What it does

- **Masks what you type and what commands print:** secrets (`*_PASSWORD=`, tokens, API keys), e-mail, phone, IBAN, cards, national and tax IDs, amounts, birth dates, addresses, plus your own words and patterns. The model sees `[MASKED:EMAIL]` instead of the value.
- **Blocks secret files:** `Read`, `Edit` and `Write` are denied for `.env*`, SSH private keys, `*.pem`, `*.p12`, `*.pfx`, `*.key`, `credentials`, `.npmrc`, `.netrc`, `.pgpass`, `.git-credentials`, `kubeconfig` (case-insensitive), and shell commands that mention them are refused. The shell check is best effort, not a sandbox.
- **Scans documents** (docx, xlsx, pptx, csv, txt, PDF, images) and asks before sending ones with sensitive data: send masked, send as is, or cancel.
- **Optional person-name detection** with a local Ollama model. Without it, the rules above still work. If Ollama is not running or the model is missing, you get one warning and masking continues rule-based.

## Where you see it

Toasts such as "sensitive data masked", questions when a file contains sensitive data, and a **Mask** pane for your rules (`/mask`).

## Install

With devkit (planned): `devkit install mask --claude`.

By hand (Claude Code 2.1.275 or later), try it for one session:

```bash
claude --plugin-dir /absolute/path/to/mask
```

Or install it from this folder as a local marketplace:

```bash
claude plugin marketplace add /absolute/path/to/mask
claude plugin install mask@mask-marketplace
```

Optional name detection: run `./install.sh` (installs Ollama if you agree, pulls the `gemma4:e2b` model, sets the plugin option). Cloud models are refused.

## Use

- `/mask` opens the rules pane. `/mask add ali veli -> CUSTOMER_1`, `/mask add /ABC-\d+/ -> [PROJECT]`, `/mask rm <no>`, `/mask list`.
- Reference a file with `@/path/report.xlsx` and answer the question if it contains sensitive data.

## Settings

Plugin options: **Custom terms**, **Local Ollama model**, **Extra rules for the model**, **Language** (`en` or `tr`, default `en`). The built-in detection understands English and Turkish keywords whichever language you choose.

Known limits: images and PDFs need `python3` (PDF text and OCR use `swift`, so macOS) and, for images, the local model; otherwise they pass unchecked and you are told. Symlinks to secret files are resolved (needs `realpath`). `Grep` aimed at a secret file, by path or by a glob such as `.env*`, is refused; broad searches over a folder and `Glob` (names only) are not filtered, and `Bash` is guarded only by the words of the command.

## Develop

`claude plugin test .` runs the mod's tests; `./test/install.test.sh` runs the installer against a fake Ollama.
