# BiBi-Keyboard Plugins

Official ASR plugin sources, SDK v1 types, and the **local trusted build path** for BiBi-Keyboard.

> Current scope: SDK v1 types, single-file local plugin builds, and local baseline sync into the main
> Android repository. Official online distribution, release `index.json`, and Ed25519 signature
> verification are **not** implemented yet. `dist/local-index.json` is an unsigned local build
> contract and must not be treated as an online release index.

## Repository layout

```text
sdk/plugin.d.ts                 SDK v1 type declarations (authoritative host contract)
plugins/<id>/index.ts           Plugin source entry; one self-contained file per plugin
templates/batch-plugin/index.ts Copyable batch-plugin template
scripts/build-plugins.mjs       Single-file build + manifest extraction
scripts/lib/plugin-manifest.mjs Manifest validation mirroring the host reader
dist/                           Generated local build output (gitignored)
```

Plugin source directory `<id>` must match `manifest.id`. Runtime imports and chunks are rejected;
type-only imports from `../../sdk/plugin` are erased at build time.

## Commands

Run from this repository:

```bash
npm install
npm run typecheck                 # tsc --noEmit for sdk, plugins, and templates
npm run build                     # build all plugins/<id>/index.ts
npm run build -- zhipu            # build one plugin (also: npm run build -- --plugin zhipu)
npm run check                     # typecheck + build all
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
  exact bytes to a content-addressed `assets/plugins/scripts/<id>-<sha256>.bibi-asr.js` name).
  Single ES2020 ES module with `export default plugin`, no external imports or chunks, UTF-8, at
  most 2 MiB. It must export `recognize` when the manifest declares `batch`, and
  `createStreamSession` when it declares `streaming`.
- `manifests/<id>.json`: pure JSON manifest extracted from the built module and validated against
  the host API v1 rules (IDs, SemVer, tags, capabilities, domains, audio settings, log redaction,
  config schema, `visibleWhen`, and capability/export consistency). Object keys are sorted for
  deterministic bytes.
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
4. Stores APK scripts content-addressed as `scripts/<id>-<sha256>.bibi-asr.js`. New scripts are
   installed atomically **before** `manifest-lock.json` is replaced, so rebuilding the same
   `id`/`version` with new content never overwrites a script still referenced by the old lock. If
   the lock update fails or is interrupted, the old lock and all of its scripts remain readable.
5. After the new lock commits, removes only exact generated `.bibi-asr.js` files referenced by
   the previous lock (including legacy `scripts/<id>-<version>.bibi-asr.js` names), strictly
   within a real `scripts/` directory. Symlinked directories/files are refused or left untouched,
   and unrelated or manually placed assets are preserved.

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
      "script": "scripts/zhipu-<sha256 of script bytes>.bibi-asr.js",
      "sha256": "<sha256 of script bytes>",
      "manifest": { "...": "validated pure manifest object" }
    }
  ]
}
```

The lock is the single visibility commit point; script paths are relative to `assets/plugins/`.
The host verifies the script SHA-256 lazily when a session reads the snapshot. `dist/` keeps its
versioned `plugins/<id>-<version>.bibi-asr.js` output; only the APK asset scripts and lock paths
use the content-addressed name.

## Adding a plugin

1. Copy `templates/batch-plugin/index.ts` to `plugins/<id>/index.ts` and update `manifest.id`
   and implementation.
2. Run `npm run check` (or `npm run typecheck && npm run build -- <id>`).
3. Re-run the main-repo sync command above.

## Current limitations

- No online release `index.json`, signature generation/verification, update-source fetching, or
  publishing workflow yet; those belong to the later release milestone.
- The sync script validates manifests and file digests, not JavaScript runtime behavior. Plugin
  behavior is covered by host/plugin tests and device use.
- The local build depends on Node.js and the pinned dev dependencies in `package.json`.
