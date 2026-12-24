# BiBi ASR Plugin v1 Contract & Implementation Patterns

Quick reference distilled from `sdk/plugin.d.ts`, `scripts/lib/plugin-manifest.mjs`, and
`scripts/lib/plugin-market.mjs`.

## 1. Strict Manifest Validation Rules

- `id`: `/^[a-z0-9][a-z0-9._-]{1,63}$/`, not `siliconflow_free`, matches directory name.
- `version`: Strict SemVer (`major.minor.patch` with optional prerelease/build).
- `minApiVersion`: Must equal `1`.
- `runtime`: `"js"` (default) or `"local_sherpa"`.
- `name`: Required `LocalizedText`; `default` must be non-blank.
- `description` (optional): `LocalizedText` (string or `{ default, [langTag]: string }`).
- `releaseNotes` (optional): `LocalizedText` summarizing only the current version's changes (not a
  full changelog); every provided language must be non-blank after trimming and ≤ 1000 characters.
  Copied into `market-index.json` entries when present and omitted otherwise.
- `icon` (optional): HTTPS URL string or `{ light: string, dark?: string }`; no credentials, no
  `#fragment`, ≤ 2048 chars; host accepts PNG/WebP up to 256 KiB.
- `updateUrl` (optional): HTTPS URL without credentials or `#fragment`.
- `streamSampleRate`: `16000` or `24000` (default `16000`).
- `streamFrameMs`: Integer `40..500` (default `200`).
- `batchAudioFormat`: `"wav_16k_mono"` (default), `"pcm_16k_mono"`, `"pcm_24k_mono"`,
  `"ogg_opus_16k"`, `"mp3_16k"`, `"aac_adts_16k"`, or `"m4a_aac_16k"`.
- `configSchema` types: `"text"`, `"secret"`, `"secret_list"`, `"select"`, `"multi_select"`,
  `"switch"`, `"int"`, `"slider"`, `"action_link"`.
  - `slider` requires `min`, `max`, `step`, and a numeric `defaultValue` within `[min, max]`.
  - `visibleWhen` conditions must reference existing `configSchema` keys.
- `nativeVoiceEdit`: Requires `"voice_edit_native"` in `capabilities`; `when` fields must exist in
  `configSchema`.
- `recordedAudioReplay`:
  - `rules[].mode`: `"direct_file" | "replay_stream" | "mapped_fallback" | "unsupported"`.
  - `"mapped_fallback"` requires non-empty `fallbackModel`.
  - `defaultMode`: `"direct_file" | "replay_stream" | "unsupported"` (cannot be `"mapped_fallback"`).
- `hotwordSync`:
  - Only allowed when `runtime === "js"`.
  - Requires `"precompiled_hotwords"` in `capabilities` and exported `syncHotwords`.
  - `scopeConfigKeys` must be a non-empty unique array of keys present in `configSchema`.
  - `maxWords` (optional) must be a positive integer.

## 2. Streaming WebSocket Pattern (Safe Terminal State)

```ts
import type { AsrPlugin, AsrSessionContext, StreamEmitter, StreamSession, WsClient } from "../../sdk/plugin";

function createMyStreamSession(ctx: AsrSessionContext, emitter: StreamEmitter): StreamSession {
  let ws: WsClient | null = null;
  let settled = false;
  let finishing = false;
  let lastText = "";

  const emitErrorOnce = (msg: string, code?: string | number) => {
    if (settled) return;
    settled = true;
    emitter.emitError(msg, code);
  };

  const emitFinalOnce = (text: string) => {
    if (settled) return;
    settled = true;
    emitter.emitFinal(text);
  };

  return {
    async start() {
      const apiKey = String(ctx.config.apiKey ?? "").trim();
      if (!apiKey) {
        emitErrorOnce("Missing API Key", "MISSING_API_KEY");
        return;
      }
      ws = await host.ws.connect({
        url: "wss://api.example.com/v1/realtime",
        headers: { Authorization: `Bearer ${apiKey}` },
        audioTransport: {
          type: "json_base64",
          templateJson: JSON.stringify({ type: "audio", data: "{{base64}}" }),
        },
        deferAudioUntilReady: true,
        logModel: "example-stream-v1",
        onOpen() {
          ws?.sendText(JSON.stringify({ type: "start", format: "pcm", sample_rate: 16000 }));
        },
        onTextMessage(raw) {
          if (settled) return;
          const msg = JSON.parse(raw);
          if (msg.type === "ready") {
            ws?.setAudioReady(true);
          } else if (msg.type === "partial" && typeof msg.text === "string") {
            lastText = msg.text;
            emitter.emitPartial(lastText);
          } else if (msg.type === "final") {
            emitFinalOnce(String(msg.text ?? lastText).trim());
            ws?.close(1000, "done");
          } else if (msg.type === "error") {
            emitErrorOnce(String(msg.message ?? "Server error"), msg.code);
            ws?.close(1000, "error");
          }
        },
        onError(message) {
          emitErrorOnce(message || "WebSocket error", "WS_ERROR");
        },
        onClose(code, reason) {
          if (settled) return;
          if (finishing && lastText.trim()) {
            emitFinalOnce(lastText.trim());
          } else {
            emitErrorOnce(`Socket closed (${code})${reason ? `: ${reason}` : ""}`, "CLOSED_WITHOUT_FINAL");
          }
        },
      });
    },

    async finish() {
      finishing = true;
      ws?.sendText(JSON.stringify({ type: "end" }));
    },

    cancel() {
      settled = true;
      ws?.close(1000, "cancelled");
      ws = null;
    },
  };
}
```

## 3. Background Precompiled Hotword Sync Pattern

```ts
// In manifest:
capabilities: ["batch", "streaming", "precompiled_hotwords"],
hotwordSync: {
  scopeConfigKeys: ["apiKey", "region", "model"],
  maxWords: 1000,
},

// Hook (runs only in background sync runner; host.ws is intentionally disabled):
async syncHotwords(ctx, host) {
  const apiKey = String(ctx.config.apiKey ?? "").trim();
  if (!apiKey) {
    return { status: "not_applicable", vocabId: null };
  }
  if (ctx.hotwords.length === 0) {
    // Delete previous vocab if ctx.previousVocabId exists, then:
    return { status: "deleted", vocabId: null };
  }
  // Create or update remote vocabulary via host.http.request(...)
  return { status: "synced", vocabId: "vocab_12345" };
}
```

Inside `recognize` / `createStreamSession`, read only `ctx.precompiledHotwordId`.

## 4. `local_sherpa` Binding Patterns

Supported `SherpaFieldBinding.source` kinds:
- `{ kind: "file", slot: "encoder" }` → absolute path of the matched variant file
- `{ kind: "dir", slot?: "tokens", relativePath?: "subdir" }` → directory path
- `{ kind: "config", key: "numThreads" }` → value from user's saved config (supports `cast: "int" | "float" | "boolean" | "string"`)
- `{ kind: "const", value: "cpu" }` → literal constant
- `{ kind: "hotwords" }` → normalized newline-joined session hotwords (**always** set `omitIfBlank: true`)

Common `OfflineModelConfig` targets:
- `target: "family"` → specific `Offline*ModelConfig` fields (`encoder`, `decoder`, `joiner`, `model`, `language`, `useItn`, `hotwords`, etc.)
- `target: "model"` → `tokens`, `numThreads` / `num_threads`, `provider`, `modelType` / `model_type`, `debug`
- `target: "recognizer"` → `decodingMethod` / `decoding_method`, `maxActivePaths`

## 5. `market-index.json` v1 Schema

```json
{
  "schemaVersion": 1,
  "market": {
    "id": "my-market",
    "name": { "default": "My Market", "zh-CN": "我的插件市场" },
    "description": { "default": "Custom ASR plugins.", "zh-CN": "自定义语音识别插件。" },
    "homepage": "https://example.com/plugins"
  },
  "updatedAt": "2026-12-23T00:00:00Z",
  "plugins": [
    {
      "id": "example_asr",
      "version": "1.0.0",
      "runtime": "js",
      "name": { "default": "Example ASR", "zh-CN": "示例语音识别" },
      "description": { "default": "Description.", "zh-CN": "简介。" },
      "releaseNotes": { "default": "Current version highlights.", "zh-CN": "当前版本更新说明。" },
      "author": "AuthorName",
      "tags": ["online", "non_streaming"],
      "capabilities": ["batch", "backup_candidate"],
      "icon": "icons/example_asr.webp",
      "scriptUrl": "plugins/example_asr.bibi-asr.js",
      "sha256": "<64-char lowercase hex sha256 of script bytes>",
      "minApiVersion": 1
    }
  ]
}
```

`releaseNotes` is optional in market entries; `build:market` copies it from `manifest.releaseNotes`,
omits it when undeclared, and validates that each language value is non-blank and ≤ 1000 characters.
For `local_sherpa` entries, also include `requiresSherpaFamily` and `requiresSherpaFamilyClass`.
`plugins` must be sorted by `id` with unique IDs.
