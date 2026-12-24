---
name: bibi-asr-plugin-dev
description: Author, review, debug, or package ASR plugins (`.bibi-asr.js`) and custom `market-index.json` feeds for BiBi Keyboard (说点啥) using SDK v1. Use when creating a new online JS or local `local_sherpa` speech recognition plugin, fixing manifest/validation errors, implementing WebSocket streaming, `hotwordSync`, `nativeVoiceEdit`, `recordedAudioReplay`, icons, or publishing a standalone/community plugin.
---

# BiBi Keyboard ASR Plugin Development (SDK v1)

Guide for authoring, validating, and packaging BiBi Keyboard (说点啥) ASR plugins that conform
strictly to the host API v1 contract (`sdk/plugin.d.ts` and `scripts/lib/plugin-manifest.mjs`).

Read [`references/contract-and-patterns.md`](references/contract-and-patterns.md) when you need
exact field validation rules, streaming `audioTransport` payloads, `hotwordSync` / `local_sherpa`
schemas, or `market-index.json` v1 formatting.

## 1. Choose the Right Plugin Runtime & Location

| Goal | `manifest.runtime` | Source path in `BiBi-Keyboard-Plugins` | Notes |
| ---- | ------------------ | -------------------------------------- | ----- |
| New community / extension cloud ASR | `"js"` (default) | `standalone/<id>/index.ts` | Built via `npm run build:standalone` & `npm run build:market` |
| New community / extension offline Sherpa model | `"local_sherpa"` | `standalone/<id>/index.ts` | Requires a model family compiled into the app's `sherpa-onnx` AAR |
| Modifying an existing built-in provider | `"js"` or `"local_sherpa"` | `plugins/<id>/index.ts` | Built via `npm run build`, then synced to Android app via `sync_builtin_plugins.py` |

- Directory `<id>` **must** match `manifest.id` (`^[a-z0-9][a-z0-9._-]{1,63}$`).
- Never use reserved native IDs (`siliconflow_free`).
- Output must be a **single self-contained ES2020 file** with `export default plugin`, UTF-8,
  ≤ 2 MiB, and **zero runtime imports** (type-only `import type { ... } from "../../sdk/plugin"` is
  erased by esbuild).

## 2. QuickJS Sandbox Rules (Online `runtime: "js"`)

The Android host executes JS plugins inside an isolated QuickJS sandbox. Never assume Node.js or
browser globals exist:

- **Forbidden / absent globals**: `fetch`, `WebSocket`, `Buffer`, `process`, `fs`, `setTimeout`,
  `setInterval`, `crypto.subtle`, `TextEncoder`, `TextDecoder`, `atob`, `btoa`.
- **Use global `host` instead**:
  - HTTP: `host.http.request(options)` + `host.http.markBusinessError(requestId, code, summary)`
  - WebSocket: `host.ws.connect(options)`
  - Crypto / Base64 / Hex / UUID: `host.crypto.{hmacSha1,hmacSha256,sha256,md5,base64Encode,base64Decode,hexEncode,uuid}`
  - Gzip / UTF-8: `host.codec.{gzipCompress,gzipDecompress,utf8Encode,utf8Decode}`
  - Cache & Secrets: `host.cache.{get,set,remove}`, `host.secrets.{nextKey,reportKeyFailed}`
  - Timing & Logs: `host.sleep(ms)`, `host.log.{debug,info,warn,error}`
- **Zero-copy audio**: Never pull raw audio bytes into JS arrays. Pass `AudioHandle` directly to
  `host.http.request` (`multipart` / `rawAudioHandle`), `host.crypto.base64Encode(audio)`, or
  `ws.sendBinaryParts([{ audioHandle: audio }])`.

## 3. Authoring Workflow

### Step A: Design the `manifest`

1. **Identity & localization**: Set `id`, `version` (strict SemVer), `minApiVersion: 1`, `name`,
   `description`, and `author`. Provide at least `default` (English) and `"zh-CN"` (`"zh-TW"`,
   `"ja"`, `"ar"` recommended for official submissions). Optionally add `releaseNotes`
   (`LocalizedText`) with a concise summary of only the current version's changes (not a full
   changelog); every provided language must be non-blank and ≤ 1000 characters.
2. **Capabilities & tags**:
   - `capabilities` drives host routing:
     - `"batch"` → JS plugin **must** export `recognize(audio, ctx)`.
     - `"streaming"` → JS plugin **must** export `createStreamSession(ctx, emitter)`.
     - `"backup_candidate"` → Eligible as backup engine.
     - `"hotwords"` → Recognition consumes `ctx.hotwords`.
     - `"precompiled_hotwords"` → Recognition consumes **only** `ctx.precompiledHotwordId` AND
       manifest declares `hotwordSync` AND plugin exports `syncHotwords(ctx, host)`.
     - `"context_prompt"` → Recognition consumes `ctx.contextPrompt`.
     - `"voice_edit_native"` → Pair with `nativeVoiceEdit` when supporting `ctx.voiceEditSourceText`.
     - `"local"` → Required for `runtime: "local_sherpa"`.
   - `tags` drives UI badges (`online`, `local`, `recommended`, `streaming`, `non_streaming`,
     `pseudo_streaming`, `custom`, `chinese_dialect`, `russian`, `accurate`).
3. **Network & security**:
   - List every required host in `allowedDomains` (wildcards like `*.aliyuncs.com` allowed; local
     plugins use `[]`). HTTP redirects are blocked by the host—always use final canonical HTTPS
     endpoints.
   - If the user can enter a custom base URL, mark that field `role: "endpoint"` and set
     `allowUserConfiguredEndpointHost: true`.
   - Set `logRedaction`: list auth headers in `sensitiveHeaders` (lowercase, e.g.
     `["authorization"]`), set `redactErrorBody: true` when errors might echo keys, and set
     `redactPath: true` if keys appear in URL paths/queries.
4. **Config form (`configSchema`)**:
   - Every credential field **must** use `type: "secret"` or `type: "secret_list"` with
     `role: "credential"` (never downgrade secrets to `text`).
   - Every field referenced in `visibleWhen`, `nativeVoiceEdit.when`, `recordedAudioReplay.rules`,
     or `hotwordSync` **must** exist in `configSchema`.
   - Provide sensible `defaultValue` for `select`, `switch`, `int`, and `slider` fields.
5. **Icon, update URL & release notes (optional)**:
   - `icon`: HTTPS URL string or `{ light, dark? }` (PNG/WebP, ≤ 256 KiB, no credentials/fragment,
     ≤ 2048 chars). For official repo plugins, prefer mapping `@lobehub/icons-static-webp` or
     adding a 256×256 WebP in `icons/custom/<id>.webp` via `scripts/lib/builtin-icons.mjs`.
   - `updateUrl`: Stable HTTPS `.bibi-asr.js` URL for extension plugins (leave unset for built-in
     `plugins/`).
   - `releaseNotes`: `LocalizedText` carrying a concise current-version update summary (not a full
     changelog). Every language value must be non-blank after trimming and ≤ 1000 characters;
     `default` + `zh-CN` is the minimum (`zh-TW`, `ja`, and `ar` recommended for official plugins).
     `build:market` copies it into `market-index.json` when present and omits the field otherwise.

### Step B: Implement Recognition Hooks

- **Non-streaming (`recognize`)**:
  - Validate required config first and return `{ error: { code, message, retryable: false } }`.
  - Check `response.ok`; mark `retryable: response.status === 429 || response.status >= 500`.
  - Wrap `response.json()` in `try/catch`; on malformed JSON or HTTP-200 business errors, call
    `host.http.markBusinessError(response.requestId, code, shortSummary)` and return `{ error }`.
  - Trim returned text; never log user transcripts or API keys.
- **Streaming (`createStreamSession`)**:
  - Prefer host audio passthrough (`audioTransport: { type: "raw_binary" | "json_base64" | "binary_gzip_frame" }`)
    over `"custom"`. Use `deferAudioUntilReady: true` + `ws.setAudioReady(true)` if the server
    expects a JSON handshake first.
  - Guard terminal emission (`settled` flag) so `emitter.emitFinal` / `emitter.emitError` fires at
    most once.
  - **Critical**: On `onClose` or `onError`, NEVER fake an empty success (`emitFinal("")`) if no
    final transcript was received. Emit `emitter.emitError(...)` on abnormal close.
  - Always sanitize error text before passing to `ws.noteResponse(...)` or `host.log.*`.
- **Dual-mode (`batch` + `streaming`)**:
  - Export `resolveMode(ctx)` returning `"batch"` or `"streaming"`.
  - Export `resolveAudioSpec(ctx)` if audio format or sample rate depends on the chosen model/endpoint.
  - Declare `recordedAudioReplay` so Recognition History knows whether to use `direct_file`,
    `replay_stream`, `mapped_fallback`, or `unsupported`.
- **Precompiled hotwords (`hotwordSync`)**:
  - Use `host.http` only inside `syncHotwords(ctx, host)` (`host.ws` is disabled there).
  - Return `{ status: "synced", vocabId }` or `{ status: "deleted" | "not_applicable", vocabId: null }`.
  - During recognition, **only** read `ctx.precompiledHotwordId`; never trigger sync or inject raw
    `ctx.hotwords` alongside a precompiled vocabulary.
- **On-device (`runtime: "local_sherpa"`)**:
  - Do **not** export `recognize`, `createStreamSession`, `prepare`, or `syncHotwords`.
  - Set `localSherpa.family`, `familyConfigClass`, `modelConfigProperty`, `storageRoot`, `bindings`,
    and `variants` (prefer exact `sizeBytes` + lowercase 64-char `sha256` on `files`; use
    `omitIfBlank: true` on optional hotword/config bindings).

### Step C: Validate, Build & Test

Run from `BiBi-Keyboard-Plugins`:

```bash
npm run typecheck
npm run build:standalone          # for standalone/<id>/index.ts
npm run build:market              # verify market-index.json + SHA-256 + icons
npm run check                     # full verification gate (must pass before PR)
```

For built-in plugins (`plugins/<id>/index.ts`), also sync into the main Android repo:

```bash
uv run scripts/sync_builtin_plugins.py --dist BiBi-Keyboard-Plugins/dist
uv run scripts/sync_builtin_plugins.py --dist BiBi-Keyboard-Plugins/dist --check
```

Then verify on an Android device:
1. Import the generated `.bibi-asr.js` in `Settings → ASR Settings → Providers → Add → Import plugin`.
2. Verify permission confirmation shows only expected domains and credentials.
3. Run the in-app **Trial** runner (sample audio + live mic) and check **API Log** for clean status
   and zero leaked keys or transcripts.

## 4. Common Pitfalls Checklist

- [ ] No Node/browser globals (`fetch`, `Buffer`, `setTimeout`, `WebSocket`) anywhere in plugin code.
- [ ] Every URL host is covered by `allowedDomains` (or `role: "endpoint"` + `allowUserConfiguredEndpointHost: true`); no redirect-dependent URLs.
- [ ] All API keys/tokens use `type: "secret"` or `"secret_list"`, and auth headers are listed in `logRedaction.sensitiveHeaders`.
- [ ] Declared `capabilities` match actual behavior (do not claim `hotwords` or `context_prompt` if the default model ignores them).
- [ ] Streaming `onClose` never turns abnormal disconnects into empty final text; terminal events fire at most once.
- [ ] `local_sherpa` plugins export no online hooks and include `omitIfBlank: true` on optional hotword/string bindings.
- [ ] `releaseNotes` (if present) is concise current-version text with every language non-blank and ≤ 1000 characters.
- [ ] `npm run check` passes with zero errors.
