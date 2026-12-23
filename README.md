# BiBi-Keyboard Plugins

Official ASR plugin sources, SDK v1 types, and the **local trusted build path** for BiBi-Keyboard.

> Current scope:
>
> - SDK v1 types (`sdk/plugin.d.ts`), single-file local plugin builds, and local baseline sync into
>   the main Android repository.
> - **21 built-in plugins**: 14 online JS plugins plus 7 declarative `local_sherpa` plugins
>   (including `x_asr`, which uses the `x_asr_streaming` engine).
> - **2 standalone plugins**: `standalone/cohere_nano` (a declarative `local_sherpa` plugin) and
>   `standalone/mistral` (an online JS batch plugin for Voxtral Mini Transcribe 3.1). Both are
>   built separately and installable as user `.bibi-asr.js` files or from the market; they are
>   not synced as built-ins.
> - `siliconflow_free` remains a Kotlin native provider in the main app and is intentionally not
>   part of this plugin repository or its sync output.
> - Bundled icons come from the pinned `@lobehub/icons-static-webp` package; plugins can also
>   declare a remote HTTPS `manifest.icon`.
> - `npm run build:market` produces a deterministic v1 `dist-market/market-index.json` plus stable
>   `plugins/<id>.bibi-asr.js` and `icons/<file>.webp` assets for static HTTPS hosting (all 21
>   built-in plugins + standalone `cohere_nano` and `mistral`, 23 plugins in total). The official
>   market homepage is `https://bibi.brycewg.com/plugins/`; the GitHub Pages root `index.html` is a
>   minimal redirect stub to that page.
> - Ed25519 signature generation/verification, update-source subscription management, and an
>   official hosted marketplace endpoint are **not** implemented yet. `dist/local-index.json` is an
>   unsigned local build contract and must not be treated as an online market index.
> - The host **does** support single-plugin update checks when a manifest declares an optional
>   HTTPS `manifest.updateUrl`; `cohere_nano` and `mistral` point at their stable GitHub Pages
>   `plugins/<id>.bibi-asr.js` URLs, while the 21 built-in plugins leave `updateUrl` unset.

## Repository layout

```text
.github/workflows/publish-market.yml  GitHub Pages market build and deploy workflow
sdk/plugin.d.ts                 SDK v1 type declarations (authoritative host contract)
plugins/<id>/index.ts           Built-in plugin source entry; one self-contained file per plugin
standalone/<id>/index.ts        Independently installable plugin source (not synced as built-in)
templates/batch-plugin/index.ts Copyable batch-plugin template
scripts/build-plugins.mjs       Single-file build + manifest extraction for built-in plugins
scripts/build-standalone.mjs    Single-file build for standalone plugins (no local index)
scripts/build-market.mjs        Deterministic market-index.json + stable scripts/icons build
scripts/lib/plugin-manifest.mjs Manifest validation mirroring the host reader
scripts/lib/plugin-market.mjs   market-index.json v1 validation mirroring the host reader
scripts/lib/builtin-icons.mjs   Built-in/standalone icon mapping (@lobehub/icons-static-webp)
dist/                           Generated built-in local build output (gitignored)
dist-standalone/                Generated standalone build output (gitignored)
dist-market/                    Generated market index + scripts + icons (gitignored)
```

Plugin source directory `<id>` must match `manifest.id`. Runtime imports and chunks are rejected;
type-only imports from `../../sdk/plugin` are erased at build time.

## Built-in and standalone plugins

Built-in plugins under `plugins/` (21 in total):

- **Online JS (14)**: `cohere`, `dashscope`, `deepseek`, `elevenlabs`, `gemini`, `mimo`, `openai`,
  `openrouter`, `siliconflow`, `soniox`, `stepaudio`, `tencent`, `volc`, `zhipu`.
- **Local `local_sherpa` (7)**: `firered_asr`, `funasr_nano`, `giga_am`, `parakeet`, `qwen3_asr`,
  `sensevoice`, `x_asr`. `x_asr` uses `localSherpa.engine = "x_asr_streaming"` and is
  streaming-only; `firered_asr` and `sensevoice` support pseudo-streaming.

Standalone plugins under `standalone/` (2 in total):

- `cohere_nano`: offline `local_sherpa` plugin (`offline_cohere_transcribe`) with `nano-int8` and
  `nano-full` variants.
- `mistral`: online JS batch plugin using `voxtral-mini-transcribe-3-1` against `api.mistral.ai`,
  with `logRedaction` for the authorization header and error body.

Neither standalone plugin is included in `dist/local-index.json` or
`app/src/main/assets/plugins/manifest-lock.json`; both are published in `dist-market/` and
declare their GitHub Pages `updateUrl` (and `icon` where applicable).

## Commands

Run from this repository:

```bash
npm install
npm run typecheck                 # tsc --noEmit for sdk, plugins, standalone, and templates
npm run build                     # build all plugins/<id>/index.ts
npm run build -- zhipu            # build one plugin (also: npm run build -- --plugin zhipu)
npm run build:standalone          # build all standalone/<id>/index.ts
npm run build:market              # build dist-market/ (21 built-in + 2 standalone)
npm run build:market -- --standalone-only
npm run build:market -- --updated-at 2026-12-23T00:00:00Z
npm run build:market -- --base-url https://brycewg.github.io/BiBi-Keyboard-Plugins
npm run check                     # typecheck + build all + standalone + market
```

Without a filter, `dist/plugins/` and `dist/manifests/` are cleaned to match the newly built
plugin set. A filtered build preserves other existing index entries and their artifacts while
replacing only the selected plugin and removing that plugin's stale version outputs.

## Local dist contract

```text
dist/
  local-index.json
  manifests/<id>.json
  plugins/<id>-<version>.bibi-asr.js
  icons/<file>.webp
```

- `plugins/<id>-<version>.bibi-asr.js`: local dist output (the main-repo sync step copies the
  exact bytes to `assets/plugins/scripts/<id>.bibi-asr.js`).
  Single ES2020 ES module with `export default plugin`, no external imports or chunks, UTF-8, at
  most 2 MiB. It must export `recognize` when the manifest declares `batch`, and
  `createStreamSession` when it declares `streaming`. A `local_sherpa` plugin must declare
  `runtime: "local_sherpa"` and `localSherpa`, and must not export online hooks such as
  `recognize` or `createStreamSession`.
- `manifests/<id>.json`: pure JSON manifest extracted from the built module and validated against
  the host API v1 rules (IDs, SemVer, tags, capabilities, domains, audio settings, log redaction,
  config schema, `visibleWhen`, and capability/export consistency). Object keys are sorted for
  deterministic bytes. `updateUrl`, when present, must be an HTTPS `.bibi-asr.js` URL without
  credentials or a fragment.
- `local-index.json`:

```json
{
  "schemaVersion": 1,
  "kind": "bibi-keyboard-plugins-local-build",
  "plugins": [
    {
      "id": "zhipu",
      "version": "1.0.0",
      "script": "plugins/zhipu-1.0.0.bibi-asr.js",
      "sha256": "<sha256 of script bytes>",
      "manifest": "manifests/zhipu.json",
      "manifestSha256": "<sha256 of manifest bytes>",
      "bundledIcon": {
        "light": "icons/zhipu.webp"
      }
    }
  ]
}
```

Plugins are sorted by `id`; build output contains no timestamps and is byte-for-byte reproducible.
`bundledIcon` is optional (only present for plugins with a mapped local icon) and may contain
`light` only or both `light` and `dark`; icon paths are relative to the assets root.

### `localSherpa.engine`

`manifest.localSherpa.engine` defaults to `"offline_sherpa"`. The `"x_asr_streaming"` engine
reuses the host X-ASR streaming runtime and therefore omits `familyConfigClass`,
`modelConfigProperty`, and `bindings`.

## Standalone plugins

Sources under `standalone/<id>/index.ts` are built by `npm run build:standalone` into
`dist-standalone/plugins/<id>-<version>.bibi-asr.js` and `dist-standalone/manifests/<id>.json`.
They deliberately do **not** appear in `dist/local-index.json` and are not copied by
`scripts/sync_builtin_plugins.py`; distribute them as single-file `.bibi-asr.js` imports instead.
The current standalone plugins are `cohere_nano` (`cohere_nano-1.0.0.bibi-asr.js`) and `mistral`
(`mistral-1.0.0.bibi-asr.js`).

## Icons (`manifest.icon` and bundled icons)

`PluginManifest.icon` is optional and accepts either a single remote HTTPS URL or a
`{ light: "<https URL>", dark?: "<https URL>" }` pair. Every icon URL must use `https://`, have no
username/password and no `#fragment`, and be at most 2048 characters long. This is enforced by
`scripts/lib/plugin-manifest.mjs`, the main-repo sync script and the host manifest reader.

Bundled icons are declared in `scripts/lib/builtin-icons.mjs`. Most come from the exact files
shipped by the pinned `@lobehub/icons-static-webp@2.11.0` devDependency; brands without a matching
package icon can provide a custom WebP under `icons/custom/`:

- Color icons are stored once and shared by their related plugins, for example
  `dashscope` / `funasr_nano` / `qwen3_asr` -> `icons/qwen.webp`, and `parakeet` ->
  `icons/nvidia.webp`.
- Monochrome brands (`openai`, `elevenlabs`, `mimo`) ship separate light/dark WebP files
  (`icons/<name>-light.webp` and `icons/<name>-dark.webp`); `openrouter` uses its color icon
  (`icons/openrouter.webp`).
- `siliconflow` uses the fixed output path `icons/siliconflow.webp` so the native
  `siliconflow_free` provider can reuse the same asset.
- `sensevoice` uses the package's ModelScope color icon (`modelscope-color.webp`) ->
  `icons/modelscope.webp`.
- Standalone `mistral` uses the package's color icon (`mistral-color.webp`) ->
  `icons/mistral.webp`; `dist-market/` includes it and its manifest declares the published HTTPS
  icon URL.
- Custom icons under `icons/custom/<id>.webp` are validated as `RIFF....WEBP` and copied to
  `icons/<id>.webp`: `soniox` uses the official color icon from `https://soniox.com/brand`
  (`soniox-icon-blue-white.png`, 256x256), and `firered_asr` uses its GitHub avatar
  (`https://avatars.githubusercontent.com/u/178460259?s=256&v=4`, 256x256).
- Built-in plugins without a matching brand icon (`giga_am`, `x_asr`) omit `bundledIcon` and let
  the host fall back to its semantic placeholder icon.
- Standalone `cohere_nano` also gets the bundled `icons/cohere.webp` in `dist-market/`, and its
  manifest additionally declares a verified remote fallback URL:
  `https://cdn.jsdelivr.net/npm/@lobehub/icons-static-webp@2.11.0/light/cohere-color.webp`.

When a market icon is resolved, a locally bundled icon wins; otherwise the build passes through
`manifest.icon` as-is; if neither exists the `icon` field is omitted.

## Market index (`dist-market/`)

`npm run build:market` builds `standalone/` and `plugins/` into a deterministic static market tree:

```text
dist-market/
  index.html                     # minimal redirect stub to https://bibi.brycewg.com/plugins/
  market-index.json
  .nojekyll                      # empty file disabling Jekyll processing on GitHub Pages
  plugins/<id>.bibi-asr.js       # stable path, same bytes as the built plugin
  icons/<file>.webp              # only icons referenced by bundled mappings
```

The official plugin market homepage is hosted at `https://bibi.brycewg.com/plugins/`. GitHub Pages
remains the static CDN for `market-index.json`, `plugins/*.bibi-asr.js`, and `icons/*.webp`; its
root `index.html` is a compact self-contained redirect stub that sends visitors to the official
homepage via `<meta http-equiv="refresh">` and `window.location.replace`, with `<noscript>` and
fallback links to the official homepage, `./market-index.json`, and the GitHub repository.

`market-index.json` v1 fields:

- `schemaVersion`: `1`.
- `market`: `{ id: "bibi-official", name, description, homepage }`, where `name`/`description`
  include `default`, `zh-CN`, `zh-TW`, `ja`, and `ar`, and `homepage` is the HTTPS repository URL.
- `updatedAt`: optional; **omitted by default** so builds are byte-for-byte deterministic. Pass
  `--updated-at 2026-12-23T00:00:00Z` (or another valid ISO-8601 UTC timestamp) to include it.
- `plugins`: sorted by `id`, one entry per plugin (21 built-ins + standalone `cohere_nano` and
  `mistral` by default, 23 in total; `--standalone-only` limits it to `standalone/`). Each entry
  has `id`, `version`,
  `runtime`, `name`, `description`, `author` (defaults to `BiBi-Keyboard` when absent in the
  manifest), `tags`, `capabilities`, optional `icon`, `scriptUrl`, `sha256` (of the emitted
  `.bibi-asr.js` bytes), `minApiVersion` (`manifest.minApiVersion ?? 1`), and for `local_sherpa`
  plugins the optional `requiresSherpaFamily` / `requiresSherpaFamilyClass` fields copied from
  `manifest.localSherpa`.
- `icon`: a relative path such as `icons/qwen.webp`, a `{ light, dark }` object for paired assets,
  or a remote HTTPS URL passed through from `manifest.icon`.
- `scriptUrl`: `plugins/<id>.bibi-asr.js` by default. With
  `--base-url https://brycewg.github.io/BiBi-Keyboard-Plugins`, it becomes the corresponding full
  HTTPS URL; local icon paths stay relative and resolve against the `market-index.json` URL.

The builder validates manifests through `scripts/lib/plugin-manifest.mjs`, validates the emitted
index through `scripts/lib/plugin-market.mjs`, and re-reads `dist-market/` after writing to verify
that every script file exists, every `sha256` matches its bytes, and every local icon file exists
and is non-empty.

### Publishing `dist-market/` to GitHub Pages or static HTTPS

The repository includes `.github/workflows/publish-market.yml`. Every push to `main` (or a manual
`workflow_dispatch`) installs dependencies with `npm ci`, runs `npm run check`, rebuilds with a
release UTC timestamp via
`node scripts/build-market.mjs --updated-at "$(date -u +%Y-%m-%dT%H:%M:%SZ)"`, uploads
`dist-market/` with `actions/upload-pages-artifact@v3`, and deploys it with
`actions/deploy-pages@v4` using `pages: write` and `id-token: write` permissions. The builder
writes an empty `.nojekyll` file so GitHub Pages serves the tree without Jekyll processing.

For local or alternative static hosting:

1. Run `npm run check` (rebuilds `dist/`, `dist-standalone/`, and `dist-market/`).
2. For the simplest portable release, publish the contents of `dist-market/` as-is (relative
   `scriptUrl`/`icon` paths work on any host). If you want absolute script URLs, rebuild with
   `npm run build:market -- --base-url https://brycewg.github.io/BiBi-Keyboard-Plugins`.
3. Upload `dist-market/` to GitHub Pages (for example a `gh-pages` branch or a Pages deployment
   action) or any static HTTPS host so the final paths are:
   - `https://bibi.brycewg.com/plugins/` (official plugin market homepage)
   - `https://brycewg.github.io/BiBi-Keyboard-Plugins/` (`index.html` redirect stub to the official homepage)
   - `https://brycewg.github.io/BiBi-Keyboard-Plugins/market-index.json`
   - `https://brycewg.github.io/BiBi-Keyboard-Plugins/plugins/<id>.bibi-asr.js`
   - `https://brycewg.github.io/BiBi-Keyboard-Plugins/icons/<file>.webp`
4. Keep the whole tree together when publishing: `market-index.json` must be committed last in
   deployment tooling if you can publish incrementally, and `/plugins/` and `/icons/` must be
   reachable over HTTPS without credentials or fragments. `dist-market/` is gitignored; publish the
   generated artifact (not the source tree) from CI or a release job.

## Single-plugin update checks (`manifest.updateUrl`)

The host has a single-plugin update check path (`AsrProviderUpdateCheck` and the
“检查更新 / Check updates” action in the provider manager):

- Only plugins whose effective manifest declares `manifest.updateUrl` participate.
- The URL must be HTTPS without credentials or a fragment; downloads do not follow redirects,
  time out after 30 seconds, and reject scripts larger than 2 MiB.
- A candidate must have the same plugin ID and a strictly newer SemVer version; it is validated
  before the user confirms installation and before the repository replaces the active version.
- An installed plugin keeps its previously confirmed update URL unless the URL is explicitly
  allowed to change; provider configs are never touched by plugin replacement.

Current status: the **21 built-in plugins leave `updateUrl` unset**; the two standalone plugins
`cohere_nano` and `mistral` declare their stable GitHub Pages
`plugins/<id>.bibi-asr.js` URLs. Add `updateUrl` to other plugin manifests only when a stable
public HTTPS script URL exists. The market build above provides stable
`plugins/<id>.bibi-asr.js` paths, while Ed25519 signatures and subscription/update-source
management are not implemented yet.

## Sync into the main Android repository

From the main `asr-keyboard` repository root (`scripts/sync_builtin_plugins.py` uses PEP 723
metadata and runs through `uv`):

```bash
uv run scripts/sync_builtin_plugins.py --dist BiBi-Keyboard-Plugins/dist
uv run scripts/sync_builtin_plugins.py --dist BiBi-Keyboard-Plugins/dist --check
```

Defaults: `--dist BiBi-Keyboard-Plugins/dist`, target `app/src/main/assets/plugins`.

The sync script:

1. Reads `local-index.json` and rejects unsupported/online indexes or invalid kinds.
2. Verifies each entry's safe relative paths, exact dist script/manifest names, lowercase
   SHA-256 digests against actual bytes, and validates the actual manifest JSON with the host API
   v1 rules (including ID/alias ownership and native-reserved IDs).
3. Writes the complete desired state to a temporary staging directory, re-validates the staged
   `manifest-lock.json` and script digests, and only then updates the target.
4. Stores APK scripts at stable `scripts/<id>.bibi-asr.js` paths and bundled icons at stable
   `icons/<file>.webp` paths. Updates replace changed files atomically and write
   `manifest-lock.json` last. If a sync is interrupted, rerun it before building the APK.
5. Removes obsolete generated scripts/icons referenced by the previous lock, including old script
   names with version or digest suffixes. Cleanup stays within the real `scripts/` and `icons/`
   directories and preserves unrelated assets.

`--check` currently expects 21 built-in plugins, 21 scripts, and 20 icons to be up to date.

### `manifest-lock.json` contract

Written to `app/src/main/assets/plugins/manifest-lock.json` and consumed by
`PluginScriptRepository`:

```json
{
  "schemaVersion": 1,
  "plugins": [
    {
      "id": "zhipu",
      "version": "1.0.0",
      "script": "scripts/zhipu.bibi-asr.js",
      "sha256": "<sha256 of script bytes>",
      "manifest": { "...": "validated pure manifest object" }
    }
  ]
}
```

Script paths in the lock are relative to `assets/plugins/`. The host checks the SHA-256
when a session loads the script. Release build output keeps its versioned
`dist/plugins/<id>-<version>.bibi-asr.js` name.

## Adding a plugin

1. Copy `templates/batch-plugin/index.ts` to `plugins/<id>/index.ts` and update `manifest.id`
   and implementation (or add a declarative `local_sherpa` plugin manifest under `plugins/<id>/`).
2. Run `npm run check` (or `npm run typecheck && npm run build -- <id>`).
3. Re-run the main-repo sync command above and verify with `--check`.
4. For a standalone plugin, add `standalone/<id>/index.ts`, build with
   `npm run build:standalone`, and install the generated `.bibi-asr.js` through the app's provider
   manager.

See the main repository’s plugin authoring guide at
`references/dev_docs/asr-plugin/07-plugin-capabilities-and-authoring-guide.md` for the full
capability matrix, SDK contract, and debugging/safety/update workflow.

## Current limitations

- No Ed25519 signature generation/verification, update-source/subscription management, or hosted
  marketplace API yet; the GitHub Pages workflow publishes the static `dist-market/` tree
  automatically (see above). Single-plugin checks work only for plugins that declare
  `manifest.updateUrl` (currently `cohere_nano` and `mistral`).
- The sync script validates manifests, paths, and file digests, not JavaScript runtime behavior.
  Plugin runtime behavior is covered by host validation, host tests/device use, and the in-app
  trial editor.
- The local build depends on Node.js and the pinned dev dependencies in `package.json`.
