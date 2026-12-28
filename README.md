# BiBi-Keyboard Plugins

Official ASR plugin sources, TypeScript SDK v1, icon assets, static plugin market builder, and
AI authoring skill for **BiBi Keyboard (说点啥)**.

- **Official Plugin Market**: <https://bibi.brycewg.com/plugins/> ([English](https://bibi.brycewg.com/en/plugins/))
- **User Guide (Installing & Managing Plugins)**: <https://bibi.brycewg.com/docs/features/plugins> ([English](https://bibi.brycewg.com/docs/en/features/plugins))
- **Plugin Development Guide (Authoring & Market Spec)**: <https://bibi.brycewg.com/docs/advanced/plugin-development> ([English](https://bibi.brycewg.com/docs/en/advanced/plugin-development))
- **AI Authoring Skill**: [`skills/bibi-asr-plugin-dev/SKILL.md`](skills/bibi-asr-plugin-dev/SKILL.md)
- **Live Market Index JSON (App / Release)**: `https://github.com/BryceWG/BiBi-Keyboard-Plugins/releases/download/plugins-latest/market-index.json`
- **Live Market Index JSON (Web / GitHub Pages)**: `https://brycewg.github.io/BiBi-Keyboard-Plugins/market-index.json`

## Scope

- **SDK v1 (`sdk/plugin.d.ts`)**: Authoritative TypeScript contract for online QuickJS plugins
  (`runtime: "js"`) and declarative on-device plugins (`runtime: "local_sherpa"`).
- **21 built-in plugins (`plugins/`)**: 14 online JS plugins plus 7 declarative `local_sherpa`
  plugins (including `x_asr`, which uses `localSherpa.engine = "x_asr_streaming"`). Synced into
  the main Android repository as the built-in baseline.
- **2 extension plugins (`standalone/`)**: `cohere_nano` (offline `local_sherpa`) and `mistral`
  (online JS non-streaming). Built independently and distributed through the official plugin market
  without growing the APK size.
- **`siliconflow_free`**: Remains a Kotlin native provider in the main app and is intentionally
  excluded from this repository.
- **Official static market (`dist-market/`)**: Built by `npm run build:market` and published
  automatically to GitHub Pages via `.github/workflows/publish-market.yml`, serving
  `market-index.json`, stable `plugins/<id>.bibi-asr.js` scripts, and `icons/<file>.webp` assets
  (23 plugins in total). The GitHub Pages root `index.html` redirects visitors to
  <https://bibi.brycewg.com/plugins/>.
- **Icons**: Built-in and extension icons are bundled from `@lobehub/icons-static-webp` or
  `icons/custom/*.webp`; plugins can also declare remote HTTPS `manifest.icon` URLs.
- **Single-plugin update checks**: Supported via optional HTTPS `manifest.updateUrl` (currently
  declared on `openrouter`, `x_asr`, `qwen3_asr`, `cohere_nano`, and `mistral`; other built-in
  plugins leave `updateUrl` unset).
- **Release notes**: Optional localized `manifest.releaseNotes` provides a concise current-version
  update summary (per-language non-blank text, ≤ 1000 characters) and is copied into
  `market-index.json` when declared.

## Repository Layout

```text
.github/workflows/publish-market.yml   GitHub Pages market build & deploy workflow
sdk/plugin.d.ts                        SDK v1 type declarations (authoritative host contract)
skills/bibi-asr-plugin-dev/            Agent Skill for AI-assisted community plugin authoring
plugins/<id>/index.ts                  Built-in plugin sources (synced into the Android app)
standalone/<id>/index.ts               Extension plugin sources (market / single-file distribution)
templates/batch-plugin/index.ts        Starter template for a non-streaming JS plugin
icons/custom/<id>.webp                 Custom 256x256 WebP brand icons not in @lobehub/icons
scripts/build-plugins.mjs              Single-file build + manifest extraction for built-ins
scripts/build-standalone.mjs           Single-file build for standalone extension plugins
scripts/build-market.mjs               Deterministic market-index.json + scripts/icons builder
scripts/lib/plugin-manifest.mjs        Manifest validator mirroring the Android host reader
scripts/lib/plugin-market.mjs          market-index.json v1 validator mirroring the host reader
scripts/lib/builtin-icons.mjs          Bundled icon mappings
dist/                                  Generated built-in local build output (gitignored)
dist-standalone/                       Generated standalone build output (gitignored)
dist-market/                           Generated market index + scripts + icons (gitignored)
```

Each plugin directory `<id>` must match `manifest.id`. Runtime imports and code-split chunks are
rejected; type-only imports from `../../sdk/plugin` are erased at build time.

## Built-in & Extension Plugins

Built-in plugins under `plugins/` (21):

- **Online JS (14)**: `cohere`, `dashscope`, `deepseek`, `elevenlabs`, `gemini`, `mimo`, `openai`,
  `openrouter`, `siliconflow`, `soniox`, `stepaudio`, `tencent`, `volc`, `zhipu`.
- **On-device `local_sherpa` (7)**: `firered_asr`, `funasr_nano`, `giga_am`, `parakeet`,
  `qwen3_asr`, `sensevoice`, `x_asr`.

Extension plugins under `standalone/` (2):

- `cohere_nano`: Offline `local_sherpa` plugin (`offline_cohere_transcribe`) with `nano-int8` and
  `nano-full` variants.
- `mistral`: Online JS non-streaming plugin for `voxtral-mini-transcribe-3-1` on `api.mistral.ai`.

## Quick Start for Plugin Authors

Read the full **[Plugin Development Guide](https://bibi.brycewg.com/docs/advanced/plugin-development)**
([English](https://bibi.brycewg.com/docs/en/advanced/plugin-development)) for the complete manifest
reference, `HostBridge` API, streaming audio passthrough modes, `local_sherpa` bindings, and custom
market hosting instructions.

### Using the AI Authoring Skill (`bibi-asr-plugin-dev`)

This repository includes an Agent Skill at
[`skills/bibi-asr-plugin-dev/SKILL.md`](skills/bibi-asr-plugin-dev/SKILL.md) (with contract and
pattern references in
[`skills/bibi-asr-plugin-dev/references/contract-and-patterns.md`](skills/bibi-asr-plugin-dev/references/contract-and-patterns.md))
to help Claude Code, OpenCode, Codex, Antigravity, and other skill-compatible coding agents write
v1-compliant BiBi ASR plugins without missing manifest rules or QuickJS sandbox constraints.

To use it locally, clone this repo (or copy `skills/bibi-asr-plugin-dev/` into your agent’s skills
directory, such as `.agents/skills/bibi-asr-plugin-dev/`) and ask your agent to create or update a
BiBi ASR plugin.

### Building & Validating Locally

```bash
npm install
npm run typecheck                 # Type-check sdk, plugins, standalone, and templates
npm run build                     # Build all built-in plugins -> dist/
npm run build -- zhipu            # Build a single built-in plugin
npm run build:standalone          # Build all standalone extension plugins -> dist-standalone/
npm run build:market              # Build dist-market/ (21 built-in + 2 extension plugins)
npm run build:market -- --standalone-only
npm run build:market -- --updated-at 2026-12-23T00:00:00Z
npm run build:market -- --base-url https://brycewg.github.io/BiBi-Keyboard-Plugins
npm run check                     # Full check: typecheck + build + build:standalone + build:market
```

### Adding an Extension Plugin (PR Workflow)

1. Copy `templates/batch-plugin/index.ts` to `standalone/<id>/index.ts` (or use
   `standalone/cohere_nano/index.ts` as a reference for `local_sherpa` plugins), keeping `<id>`
   identical to `manifest.id`.
2. Add localized `name` / `description` / field labels (`default` + `zh-CN` at minimum; `zh-TW`,
   `ja`, and `ar` recommended) and configure `allowedDomains` + `logRedaction`. Optionally add
   `manifest.releaseNotes` to summarize the current version's changes (each language non-blank,
   ≤ 1000 characters; not a full changelog); it is copied into `market-index.json` when declared and
   omitted otherwise.
3. Optionally map a brand icon in `scripts/lib/builtin-icons.mjs` (from `@lobehub/icons-static-webp`
   or a 256×256 WebP in `icons/custom/<id>.webp`) or set a remote HTTPS `manifest.icon`.
4. Run `npm run check` and verify the generated `.bibi-asr.js` on a real device via the in-app
   Provider Manager / Trial runner before opening a PR.

## Syncing Built-ins into the Android App

From the main `asr-keyboard` repository root (`scripts/sync_builtin_plugins.py` runs via `uv`):

```bash
uv run scripts/sync_builtin_plugins.py --dist BiBi-Keyboard-Plugins/dist
uv run scripts/sync_builtin_plugins.py --dist BiBi-Keyboard-Plugins/dist --check
```

`--check` verifies the 21 built-in plugins, 21 scripts, 20 bundled WebP icons, and
`app/src/main/assets/plugins/manifest-lock.json` SHA-256 digests. Standalone plugins under
`standalone/` are intentionally excluded from built-in APK sync.

## Market Index & Publishing (`dist-market/`)

`npm run build:market` produces a deterministic static market tree:

```text
dist-market/
  index.html                     # Redirect stub to https://bibi.brycewg.com/plugins/
  market-index.json              # v1 market index (schemaVersion: 1)
  .nojekyll                      # Disables Jekyll on GitHub Pages
  plugins/<id>.bibi-asr.js       # Stable single-file plugin scripts
  icons/<file>.webp              # Bundled WebP icons
```

Plugin entries in `market-index.json` may include an optional localized `releaseNotes` copied from
`manifest.releaseNotes`; plugins without it omit the field, and each provided language must be
non-blank and ≤ 1000 characters.

Pushing to `main` triggers `.github/workflows/publish-market.yml`, which runs `npm run check`,
rebuilds `dist-market/` with a UTC `--updated-at` timestamp, and deploys it to GitHub Pages. To
host your own third-party market source, publish `dist-market/` to any static HTTPS host and follow
the `market-index.json` v1 rules in the
[Plugin Development Guide](https://bibi.brycewg.com/docs/advanced/plugin-development).

## Current Limitations

- Ed25519 signature verification is not enabled yet; plugin downloads are verified by HTTPS +
  SHA-256 checksum and explicit user permission confirmation before installation.
- Build scripts validate TypeScript types, manifest schema, paths, and file digests; runtime
  behavior must still be verified on-device via the in-app Trial runner and real dictation.
