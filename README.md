# BiBi-Keyboard Plugins

Official ASR plugin sources, SDK v1 types, and the **local trusted build path** for BiBi-Keyboard.

> Current scope:
>
> - SDK v1 types (`sdk/plugin.d.ts`), single-file local plugin builds, and local baseline sync into
>   the main Android repository.
> - **21 built-in plugins**: 14 online JS plugins plus 7 declarative `local_sherpa` plugins
>   (including `x_asr`, which uses the `x_asr_streaming` engine).
> - **1 standalone plugin**: `standalone/cohere_nano` (a declarative `local_sherpa` plugin that is
>   built separately and installed as a user `.bibi-asr.js` file; it is not synced as built-in).
> - `siliconflow_free` remains a Kotlin native provider in the main app and is intentionally not
>   part of this plugin repository or its sync output.
> - Official online distribution, a unified release `index.json`, Ed25519 signature
>   generation/verification, and an update-source publishing workflow are **not** implemented yet.
>   `dist/local-index.json` is an unsigned local build contract and must not be treated as an online
>   release index.
> - The host **does** support single-plugin update checks when a manifest declares an optional
>   HTTPS `manifest.updateUrl`; none of the current 21 built-in or 1 standalone manifests sets
>   `updateUrl` yet because no public release URLs exist.

## Repository layout

```text
sdk/plugin.d.ts                 SDK v1 type declarations (authoritative host contract)
plugins/<id>/index.ts           Built-in plugin source entry; one self-contained file per plugin
standalone/<id>/index.ts        Independently installable plugin source (not synced as built-in)
templates/batch-plugin/index.ts Copyable batch-plugin template
scripts/build-plugins.mjs       Single-file build + manifest extraction for built-in plugins
scripts/build-standalone.mjs    Single-file build for standalone plugins (no local index)
scripts/lib/plugin-manifest.mjs Manifest validation mirroring the host reader
dist/                           Generated built-in local build output (gitignored)
dist-standalone/                Generated standalone build output (gitignored)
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

Standalone plugin under `standalone/` (1 in total):

- `cohere_nano`: offline `local_sherpa` plugin (`offline_cohere_transcribe`) with `nano-int8` and
  `nano-full` variants. It is not included in `dist/local-index.json` or
  `app/src/main/assets/plugins/manifest-lock.json`.

## Commands

Run from this repository:

```bash
npm install
npm run typecheck                 # tsc --noEmit for sdk, plugins, standalone, and templates
npm run build                     # build all plugins/<id>/index.ts
npm run build -- zhipu            # build one plugin (also: npm run build -- --plugin zhipu)
npm run build:standalone          # build all standalone/<id>/index.ts
npm run check                     # typecheck + build all + build standalone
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
      "manifestSha256": "<sha256 of manifest bytes>"
    }
  ]
}
```

Plugins are sorted by `id`; build output contains no timestamps and is byte-for-byte reproducible.

### `localSherpa.engine`

`manifest.localSherpa.engine` defaults to `"offline_sherpa"`. The `"x_asr_streaming"` engine
reuses the host X-ASR streaming runtime and therefore omits `familyConfigClass`,
`modelConfigProperty`, and `bindings`.

## Standalone plugins

Sources under `standalone/<id>/index.ts` are built by `npm run build:standalone` into
`dist-standalone/plugins/<id>-<version>.bibi-asr.js` and `dist-standalone/manifests/<id>.json`.
They deliberately do **not** appear in `dist/local-index.json` and are not copied by
`scripts/sync_builtin_plugins.py`; distribute them as single-file `.bibi-asr.js` imports instead.
The current standalone plugin is `cohere_nano` (`cohere_nano-1.0.0.bibi-asr.js`).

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

Current status: **all 21 built-in plugins and `cohere_nano` leave `updateUrl` unset**. Add it to a
plugin manifest only when a stable public HTTPS script URL exists. A unified official release
`index.json`, Ed25519 signatures, and subscription/update-source management are not implemented
yet; those belong to the later release milestone.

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
4. Stores APK scripts at stable `scripts/<id>.bibi-asr.js` paths. Updates replace each
   changed file atomically and write `manifest-lock.json` last. If a sync is interrupted,
   rerun it before building the APK.
5. Removes obsolete generated scripts referenced by the previous lock, including old names
   with version or digest suffixes. Cleanup stays within the real `scripts/` directory
   and preserves unrelated assets.

`--check` currently expects 21 built-in plugins and 21 scripts to be up to date.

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

- No unified online release `index.json`, Ed25519 signature generation/verification,
  update-source/subscription management, or publishing workflow yet; those belong to the later
  release milestone. Single-plugin checks work only for plugins that declare `manifest.updateUrl`,
  and no current plugin does.
- The sync script validates manifests, paths, and file digests, not JavaScript runtime behavior.
  Plugin runtime behavior is covered by host validation, host tests/device use, and the in-app
  trial editor.
- The local build depends on Node.js and the pinned dev dependencies in `package.json`.
