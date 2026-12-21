# AGENTS.md

Bu dosya zamanla güncellenir. Kısa tut, eskiyen bilgiyi sil.

## Proje

`ai-dev-kit`: AI ajanları için araç kurulum CLI'ı (`devkit/`) ve ajan eklentileri (`plugins/`). Genel bakış: `README.md`. Plan ve kararlar: `docs/devkit-plan-product.md`.

## Yapı

- `devkit/`: saf shell CLI. `lib/` ortak yardımcılar, `packs/` araç başına betik, `templates/` ajan başına yapılandırma şablonları, `test/` testler.
- `plugins/opencode|claude|codex/`: ajan başına eklentiler. Her eklenti kendi klasöründe bağımsızdır.

## Kurallar

- `devkit` yalnızca bash kullanır. JSON için `jq`. Her betik `set -euo pipefail` ile başlar.
- Her yan etkili komut `lib/common.sh` içindeki `run` sarmalayıcısından geçer, böylece `--dry-run` her yerde çalışır.
- Kurulum ve yazma işlemleri idempotent olmalı. Dosya yazmadan önce zaman damgalı yedek alınır.
- Kaldırma yalnızca devkit'in yönettiği anahtarları ve `devkit (managed)` bloklarını siler. Kullanıcının kendi ayarlarına dokunulmaz.
- `.gitignore` işleminde önce `git check-ignore` ile bakılır. Zaten ignore edilene ya da git'te izlenene dokunulmaz.
- Çıktıya ve loglara token, anahtar ya da ortam değişkeni değeri yazılmaz.
- Kullanıcı yapılandırmasını (`~/.config/opencode`, `~/.claude`, `~/.codex`) değiştirmeden önce yedek al, değişikliği özetle.

## Kontroller

- `shellcheck` temiz olmalı.
- `devkit/test/` testleri geçici bir HOME dizininde çalışır, gerçek kullanıcı yapılandırmasına yazmaz.
- Değişiklikten sonra ilgili pack için `devkit doctor` ve `--dry-run` çalıştır.

## Dil

Dokümantasyon ve kullanıcıya dönük mesajlar Türkçe. Kod, komut ve dosya adları İngilizce.

## Açık işler

`docs/devkit-plan-product.md` sonundaki "Açık sorular" tablosuna bak.
