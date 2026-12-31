/**
 * DashScope (Alibaba Qianwen) ASR plugin.
 *
 * Preserves the former native file-recognition and realtime WebSocket protocols:
 * - Fun-ASR-Flash / Qwen-Audio 3.x REST multimodal generation
 * - Qwen3-ASR-Flash REST asr_options path
 * - Qwen3.5/3.8-Omni compatible chat completions (JSON or SSE)
 * - Fun-ASR / Qwen-Audio Recognition WebSocket tasks (raw PCM, run-task/finish-task)
 * - Qwen3-ASR-Flash-Realtime WebSocket session protocol (JSON base64 frames)
 */

import type {
  AsrPlugin,
  AsrSessionContext,
  AudioHandle,
  AudioSpecOverride,
  BatchRecognizeResult,
  HostBridge,
  HotwordSyncContext,
  HotwordSyncResult,
  HttpResponse,
  LocalizedText,
  SelectOption,
  StreamEmitter,
  StreamSession,
  WsClient,
} from "../../sdk/plugin";

const DEFAULT_MODEL = "qwen-audio-3.0-asr-flash";
const LEGACY_QWEN3_REALTIME_MODEL = "qwen3-asr-flash-realtime-2026-02-10";
const QWEN3_REALTIME_MODEL = "qwen3-asr-flash-realtime";
const QWEN3_FLASH_MODEL = "qwen3-asr-flash";
const QWEN_AUDIO_4_STREAMING_MODEL = "qwen-audio-4-asr-streaming";
const QWEN_AUDIO_4_MODEL = "qwen-audio-4-asr";
const QWEN_AUDIO_31_FLASH_MODEL = "qwen-audio-3.1-asr-flash";
const QWEN_AUDIO_31_STREAMING_MODEL = "qwen-audio-3.1-asr-flash-streaming";
const QWEN_AUDIO_31_MESSAGE_MODEL = "qwen-audio-3.1-asr-flash-message";
const QWEN_AUDIO_30_STREAMING_MODEL = "qwen-audio-3.0-asr-flash-streaming";
const QWEN_AUDIO_30_FLASH_MODEL = "qwen-audio-3.0-asr-flash";
const FUN_ASR_REALTIME_MODEL = "fun-asr-realtime";
const FUN_ASR_FLASH_MODEL = "fun-asr-flash-2026-06-15";
const QWEN35_OMNI_FLASH_MODEL = "qwen3.5-omni-flash";
const QWEN38_OMNI_FLASH_MODEL = "qwen3.8-omni-flash";
const QWEN35_OMNI_PLUS_MODEL = "qwen3.5-omni-plus";

const CN_HTTP_ORIGIN = "https://maas.qianwenaiapi.com";
const INTL_HTTP_ORIGIN = "https://maas.qwencloudapi.com";
const GENERATION_PATH = "/api/v1/services/aigc/multimodal-generation/generation";
const CHAT_COMPLETIONS_PATH = "/compatible-mode/v1/chat/completions";
const CUSTOMIZATION_PATH = "/api/v1/services/audio/asr/customization";
const INFERENCE_WS_PATH = "/api-ws/v1/inference";
const REALTIME_WS_PATH = "/api-ws/v1/realtime";
const SAMPLE_RATE = 16000;
const MAX_LANGUAGE_HINTS = 4;
const BASE64_PLACEHOLDER = "{{base64}}";
const SPEECH_BIASING_MODEL = "speech-biasing";
const DEFAULT_VOCAB_PREFIX = "asrkb";
const MAX_DASH_HOTWORDS = 2000;
const MAX_DASH_SUPER_HOTWORDS = 50;
const SUPER_DASH_HOTWORD_WEIGHT = 50;
const DEFAULT_DASH_HOTWORD_WEIGHT = 4;
const MIN_DASH_HOTWORD_WEIGHT = 1;
const MAX_DASH_HOTWORD_WEIGHT = 5;
const MAX_CONTEXT_TURN_CHARS = 400;
const DEFAULT_POLISH_MODE = "level_2";
const DEFAULT_SMOOTH_LEVEL = 2;
const VOCAB_STATUS_POLL_ATTEMPTS = 8;
const VOCAB_STATUS_POLL_INTERVAL_MS = 500;
const VOCAB_LIST_PAGE_SIZE = 10;
const HOTWORD_SYNC_REQUEST_TIMEOUT_MS = 20000;

const APPEND_AUDIO_TEMPLATE = JSON.stringify({
  event_id: "event_{{eventId}}",
  type: "input_audio_buffer.append",
  audio: BASE64_PLACEHOLDER,
});

const DEFAULT_OMNI_PROMPTS = {
  en: "Please transcribe the following audio verbatim into text. Do not output explanations, prefixes, or suffixes. The input language may be Chinese, English, or other languages.",
  zhCN: "请将以下音频逐字转写为文本，不要输出解释或前后缀。输入语言可能是中文、英文或其他语言。",
  zhTW: "請將以下音訊逐字轉寫為文字，不要輸出解釋或前後綴。輸入語言可能是中文、英文或其他語言。",
  ja: "以下の音声を文字起こししてください。説明や前後の文言は出力しないでください。入力言語は中国語・英語・その他の言語の可能性があります。",
  ar: "يرجى نسخ الصوت التالي حرفياً إلى نص. لا تُخرج شروحات أو بادئات أو لاحقات. قد تكون لغة الإدخال صينية أو إنجليزية أو غيرها.",
};

const GENERATION_MODELS = new Set<string>([
  FUN_ASR_FLASH_MODEL,
  QWEN_AUDIO_4_MODEL,
  QWEN_AUDIO_31_FLASH_MODEL,
  QWEN_AUDIO_30_FLASH_MODEL,
]);

const QWEN_AUDIO_MODELS = new Set<string>([
  QWEN_AUDIO_4_MODEL,
  QWEN_AUDIO_4_STREAMING_MODEL,
  QWEN_AUDIO_31_FLASH_MODEL,
  QWEN_AUDIO_30_FLASH_MODEL,
  QWEN_AUDIO_31_STREAMING_MODEL,
  QWEN_AUDIO_30_STREAMING_MODEL,
]);

const OMNI_MODELS = new Set<string>([
  QWEN35_OMNI_FLASH_MODEL,
  QWEN38_OMNI_FLASH_MODEL,
  QWEN35_OMNI_PLUS_MODEL,
]);

const RECOGNITION_STREAMING_MODELS = new Set<string>([
  FUN_ASR_REALTIME_MODEL,
  QWEN_AUDIO_4_STREAMING_MODEL,
  QWEN_AUDIO_31_MESSAGE_MODEL,
  QWEN_AUDIO_31_STREAMING_MODEL,
  QWEN_AUDIO_30_STREAMING_MODEL,
]);

const LANGUAGE_MODELS = [
  QWEN_AUDIO_4_STREAMING_MODEL,
  QWEN_AUDIO_4_MODEL,
  QWEN_AUDIO_31_FLASH_MODEL,
  QWEN_AUDIO_30_FLASH_MODEL,
  QWEN3_FLASH_MODEL,
  FUN_ASR_REALTIME_MODEL,
  QWEN_AUDIO_31_STREAMING_MODEL,
  QWEN_AUDIO_30_STREAMING_MODEL,
  QWEN3_REALTIME_MODEL,
];

const KEEP_DIALECT_MODELS = [
  QWEN_AUDIO_4_STREAMING_MODEL,
  QWEN_AUDIO_4_MODEL,
  QWEN_AUDIO_31_FLASH_MODEL,
  QWEN_AUDIO_31_MESSAGE_MODEL,
  QWEN_AUDIO_31_STREAMING_MODEL,
];

const AUTO_POLISH_MODELS = [
  QWEN_AUDIO_4_STREAMING_MODEL,
  QWEN_AUDIO_4_MODEL,
  QWEN_AUDIO_31_FLASH_MODEL,
  QWEN_AUDIO_31_MESSAGE_MODEL,
];

const DETAILED_POLISH_MODELS = [
  QWEN_AUDIO_4_STREAMING_MODEL,
];

const DETAILED_POLISH_MODEL_SET = new Set<string>(DETAILED_POLISH_MODELS);

const PROMPT_MODELS = [
  QWEN3_FLASH_MODEL,
  QWEN3_REALTIME_MODEL,
  QWEN38_OMNI_FLASH_MODEL,
  QWEN35_OMNI_FLASH_MODEL,
  QWEN35_OMNI_PLUS_MODEL,
];

const PRECOMPILED_HOTWORD_MODELS = new Set<string>([
  FUN_ASR_REALTIME_MODEL,
  FUN_ASR_FLASH_MODEL,
  QWEN_AUDIO_4_STREAMING_MODEL,
  QWEN_AUDIO_4_MODEL,
  QWEN_AUDIO_31_STREAMING_MODEL,
  QWEN_AUDIO_31_MESSAGE_MODEL,
  QWEN_AUDIO_31_FLASH_MODEL,
  QWEN_AUDIO_30_STREAMING_MODEL,
  QWEN_AUDIO_30_FLASH_MODEL,
]);

const INLINE_HOTWORD_MODELS = new Set<string>([
  QWEN_AUDIO_4_STREAMING_MODEL,
  QWEN_AUDIO_4_MODEL,
]);

const STREAM_CONTEXT_MODELS = new Set<string>([
  QWEN_AUDIO_4_STREAMING_MODEL,
  QWEN_AUDIO_31_STREAMING_MODEL,
  QWEN_AUDIO_31_MESSAGE_MODEL,
  QWEN_AUDIO_30_STREAMING_MODEL,
  FUN_ASR_REALTIME_MODEL,
]);

const NEAR_FIELD_VAD_MODELS = new Set<string>([
  QWEN_AUDIO_4_STREAMING_MODEL,
  QWEN_AUDIO_31_STREAMING_MODEL,
  QWEN_AUDIO_31_MESSAGE_MODEL,
]);
function localized(en: string, zhCN: string, zhTW: string, ja: string, ar: string): LocalizedText {
  return {
    default: en,
    "zh-CN": zhCN,
    "zh-TW": zhTW,
    ja,
    ar,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function readDirectText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function readRawString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function configOf(ctx: AsrSessionContext): Record<string, unknown> {
  return isRecord(ctx.config) ? ctx.config : {};
}

function readBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
  }
  return fallback;
}

function readHostErrorCode(error: unknown): string {
  try {
    if (error !== null && typeof error === "object") {
      const code = (error as { code?: unknown }).code;
      if (typeof code === "string") return code;
    }
  } catch (_) {
    // Ignore unexpected host error shapes.
  }
  return "";
}

function normalizeModel(raw: unknown): string {
  const trimmed = readDirectText(raw).trim();
  if (trimmed.length === 0) return DEFAULT_MODEL;
  if (trimmed.toLowerCase() === LEGACY_QWEN3_REALTIME_MODEL) return QWEN3_REALTIME_MODEL;
  return trimmed;
}

function resolveModelFromConfig(config: Record<string, unknown>): string {
  return normalizeModel(config.model);
}

function resolveModel(ctx: AsrSessionContext): string {
  return resolveModelFromConfig(configOf(ctx));
}

function modelKey(model: string): string {
  return model.toLowerCase();
}

function isGenerationModel(model: string): boolean {
  return GENERATION_MODELS.has(modelKey(model));
}

function isQwenAudioModel(model: string): boolean {
  return QWEN_AUDIO_MODELS.has(modelKey(model));
}

function isQwenAudio4Model(model: string): boolean {
  return modelKey(model) === QWEN_AUDIO_4_MODEL;
}

function isQwenAudio4Streaming(model: string): boolean {
  return modelKey(model) === QWEN_AUDIO_4_STREAMING_MODEL;
}

function isDetailedPolishModel(model: string): boolean {
  return DETAILED_POLISH_MODEL_SET.has(modelKey(model));
}

function isQwenAudio31Flash(model: string): boolean {
  return modelKey(model) === QWEN_AUDIO_31_FLASH_MODEL;
}

function isQwenAudio31Message(model: string): boolean {
  return modelKey(model) === QWEN_AUDIO_31_MESSAGE_MODEL;
}

function isOmniModel(model: string): boolean {
  return OMNI_MODELS.has(modelKey(model));
}

function isQwen38OmniFlash(model: string): boolean {
  return modelKey(model) === QWEN38_OMNI_FLASH_MODEL;
}

function isQwen3FlashModel(model: string): boolean {
  return modelKey(model) === QWEN3_FLASH_MODEL;
}

function isQwen3RealtimeModel(model: string): boolean {
  return modelKey(model) === QWEN3_REALTIME_MODEL;
}

function isRecognitionStreamingModel(model: string): boolean {
  return RECOGNITION_STREAMING_MODELS.has(modelKey(model));
}

function isStreamingModel(model: string): boolean {
  return isRecognitionStreamingModel(model) || isQwen3RealtimeModel(model);
}

function isBatchModel(model: string): boolean {
  return isGenerationModel(model) || isQwen3FlashModel(model) || isOmniModel(model);
}

function resolveApiKey(ctx: AsrSessionContext): string {
  return readDirectText(configOf(ctx).apiKey).trim();
}

function normalizeLanguages(value: unknown): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string): void => {
    const code = raw.trim();
    if (code.length === 0) return;
    if (seen.has(code)) return;
    seen.add(code);
    if (result.length < MAX_LANGUAGE_HINTS) result.push(code);
  };
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item !== "string") continue;
      for (const part of item.split(",")) push(part);
    }
  } else if (typeof value === "string") {
    for (const part of value.split(",")) push(part);
  }
  return result;
}

function resolveLanguages(ctx: AsrSessionContext): string[] {
  return normalizeLanguages(configOf(ctx).language);
}

function resolveRegionFromConfig(config: Record<string, unknown>): "cn" | "intl" | "custom" {
  const region = readDirectText(config.region).trim().toLowerCase();
  if (region === "intl") return "intl";
  if (region === "custom") return "custom";
  return "cn";
}

function resolveRegion(ctx: AsrSessionContext): "cn" | "intl" | "custom" {
  return resolveRegionFromConfig(configOf(ctx));
}

function resolveCustomEndpointFromConfig(config: Record<string, unknown>): string {
  return readRawString(config.customEndpoint);
}

function resolveCustomEndpoint(ctx: AsrSessionContext): string {
  return resolveCustomEndpointFromConfig(configOf(ctx));
}

function normalizeCustomHttpOrigin(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || /\s/.test(trimmed)) return null;
  const match = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^/?#]*)(?:[/?#].*)?$/.exec(trimmed);
  if (!match) return null;
  const scheme = match[1].toLowerCase();
  if (scheme !== "http" && scheme !== "https") return null;

  let authority = match[2];
  const at = authority.lastIndexOf("@");
  if (at >= 0) authority = authority.slice(at + 1);
  if (authority.length === 0) return null;

  let host = "";
  let port = "";
  let hasPort = false;
  if (authority.startsWith("[")) {
    const close = authority.indexOf("]");
    if (close <= 1) return null;
    const inner = authority.slice(1, close);
    if (!/^[0-9A-Fa-f:.]+$/.test(inner)) return null;
    host = `[${inner}]`;
    const rest = authority.slice(close + 1);
    if (rest.length > 0) {
      if (!rest.startsWith(":")) return null;
      hasPort = true;
      port = rest.slice(1);
    }
  } else {
    const colon = authority.indexOf(":");
    if (colon >= 0) {
      if (authority.indexOf(":", colon + 1) >= 0) return null;
      host = authority.slice(0, colon);
      hasPort = true;
      port = authority.slice(colon + 1);
    } else {
      host = authority;
    }
    if (host.length === 0) return null;
    if (/[/?#@\\]/.test(host)) return null;
    if (host.startsWith(".") || host.includes("..")) return null;
  }

  if (hasPort) {
    if (!/^\d{1,5}$/.test(port)) return null;
    const value = Number(port);
    if (!Number.isInteger(value) || value < 1 || value > 65535) return null;
    port = String(value);
  }
  return `${scheme}://${host}${hasPort ? `:${port}` : ""}`;
}

function resolveHttpOriginFromConfig(config: Record<string, unknown>): string {
  const region = resolveRegionFromConfig(config);
  if (region === "intl") return INTL_HTTP_ORIGIN;
  if (region === "custom") {
    const custom = resolveCustomEndpointFromConfig(config);
    return normalizeCustomHttpOrigin(custom) ?? custom;
  }
  return CN_HTTP_ORIGIN;
}

function resolveHttpOrigin(ctx: AsrSessionContext): string {
  return resolveHttpOriginFromConfig(configOf(ctx));
}

function toWebsocketOrigin(httpOrigin: string): string {
  if (/^https?:\/\//i.test(httpOrigin)) {
    return "wss://" + httpOrigin.replace(/^https?:\/\//i, "");
  }
  return httpOrigin;
}

function resolveGenerationEndpoint(ctx: AsrSessionContext): string {
  return resolveHttpOrigin(ctx) + GENERATION_PATH;
}

function resolveChatCompletionsEndpoint(ctx: AsrSessionContext): string {
  return resolveHttpOrigin(ctx) + CHAT_COMPLETIONS_PATH;
}

function resolveInferenceWsUrl(ctx: AsrSessionContext): string {
  return toWebsocketOrigin(resolveHttpOrigin(ctx)) + INFERENCE_WS_PATH;
}

function resolveRealtimeWsUrl(ctx: AsrSessionContext, model: string): string {
  return `${toWebsocketOrigin(resolveHttpOrigin(ctx))}${REALTIME_WS_PATH}?model=${model}`;
}

function defaultOmniPrompt(appLocale: string): string {
  const locale = readDirectText(appLocale).trim().toLowerCase().replace(/_/g, "-");
  if (locale.startsWith("zh")) {
    return locale.includes("tw") ||
        locale.includes("hk") ||
        locale.includes("mo") ||
        locale.includes("hant")
      ? DEFAULT_OMNI_PROMPTS.zhTW
      : DEFAULT_OMNI_PROMPTS.zhCN;
  }
  if (locale.startsWith("ja")) return DEFAULT_OMNI_PROMPTS.ja;
  if (locale.startsWith("ar")) return DEFAULT_OMNI_PROMPTS.ar;
  return DEFAULT_OMNI_PROMPTS.en;
}

function resolveOmniPrompt(ctx: AsrSessionContext): string {
  const trimmed = readRawString(configOf(ctx).prompt).trim();
  return trimmed.length > 0 ? trimmed : defaultOmniPrompt(ctx.appLocale);
}

interface UploadFormat {
  format: "wav" | "m4a" | "aac";
  mimeType: string;
}

function resolveUploadFormat(audio: AudioHandle): UploadFormat {
  switch (audio.format) {
    case "m4a_aac_16k":
      return { format: "m4a", mimeType: "audio/mp4" };
    case "aac_adts_16k":
      return { format: "aac", mimeType: "audio/aac" };
    case "wav_16k_mono":
      return { format: "wav", mimeType: "audio/wav" };
    default:
      return { format: "wav", mimeType: "audio/wav" };
  }
}

function buildAudioDataUri(base64Audio: string, mimeType: string): string {
  return `data:${mimeType};base64,${base64Audio}`;
}

// DashScope hotwords are consumed exclusively through the precompiled vocabulary ID
// (`precompiledHotwordId` -> `parameters.vocabulary_id`); never inject `ctx.hotwords` into prompts.
function appendContextPrompt(basePrompt: string, ctx: AsrSessionContext): string {
  const contextText = (ctx.contextPrompt ?? "").trim();
  if (contextText.length === 0) return basePrompt;
  const section = `## 场景/上下文信息\n${contextText}`;
  return basePrompt.trim().length > 0 ? `${basePrompt}\n\n${section}` : section;
}

function supportsPrecompiledHotwords(model: string): boolean {
  return PRECOMPILED_HOTWORD_MODELS.has(modelKey(model));
}

function supportsInlineHotwords(model: string): boolean {
  return INLINE_HOTWORD_MODELS.has(modelKey(model));
}

function supportsStreamContext(model: string): boolean {
  return STREAM_CONTEXT_MODELS.has(modelKey(model));
}

function buildStreamContextInput(ctx: AsrSessionContext, model: string): Record<string, unknown> {
  if (!supportsStreamContext(model)) return {};
  const raw = (ctx.contextPrompt ?? "").trim();
  if (raw.length === 0) return {};
  const text = raw.length > MAX_CONTEXT_TURN_CHARS ? raw.slice(0, MAX_CONTEXT_TURN_CHARS) : raw;
  return {
    context: [
      {
        role: "user",
        content: [{ type: "input_text", text }],
      },
    ],
  };
}

function buildInlineVocabulary(ctx: AsrSessionContext, model: string): Record<string, number> | null {
  if (!supportsInlineHotwords(model)) return null;
  const items = ctx.hotwords;
  if (!Array.isArray(items) || items.length === 0) return null;
  const seen = new Set<string>();
  const vocabulary: Record<string, number> = {};
  let count = 0;
  let superCount = 0;
  for (const item of items) {
    if (!isRecord(item)) continue;
    const text = normalizeDashHotwordText(item.word);
    if (!isLikelyDashscopeValidHotword(text)) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    let weight = DEFAULT_DASH_HOTWORD_WEIGHT;
    const rawWeight = item.weight;
    if (typeof rawWeight === "number" && Number.isFinite(rawWeight)) {
      const truncated = Math.trunc(rawWeight);
      if (truncated === SUPER_DASH_HOTWORD_WEIGHT && superCount < MAX_DASH_SUPER_HOTWORDS) {
        weight = SUPER_DASH_HOTWORD_WEIGHT;
        superCount += 1;
      } else {
        weight = Math.min(
          MAX_DASH_HOTWORD_WEIGHT,
          Math.max(MIN_DASH_HOTWORD_WEIGHT, truncated),
        );
      }
    }
    seen.add(key);
    vocabulary[text] = weight;
    count += 1;
    if (count >= MAX_DASH_HOTWORDS) break;
  }
  return count > 0 ? vocabulary : null;
}

function resolvePolishMode(config: Record<string, unknown>): string {
  const mode = readDirectText(config.polishMode).trim().toLowerCase();
  if (
    mode === "level_1" ||
    mode === "level_2" ||
    mode === "level_3" ||
    mode === "level_4" ||
    mode === "custom"
  ) {
    return mode;
  }
  return DEFAULT_POLISH_MODE;
}

function resolveSmoothLevel(polishMode: string): number {
  switch (polishMode) {
    case "level_1":
      return 1;
    case "level_3":
      return 3;
    case "level_4":
      return 4;
    default:
      return DEFAULT_SMOOTH_LEVEL;
  }
}

function applyPolishParameters(
  parameters: Record<string, unknown>,
  model: string,
  autoPolish: boolean,
  polishMode: string,
  smoothPrompt: string,
): void {
  if (isDetailedPolishModel(model)) {
    parameters.disfluency_removal_enabled = autoPolish;
    if (!autoPolish) return;
    if (polishMode === "custom") {
      const trimmedPrompt = smoothPrompt.trim();
      if (trimmedPrompt.length > 0) {
        parameters.smooth_prompt = trimmedPrompt;
        return;
      }
    }
    parameters.smooth_level = resolveSmoothLevel(polishMode);
    return;
  }
  if (isQwenAudio4Model(model) || isQwenAudio31Flash(model) || isQwenAudio31Message(model)) {
    parameters.disfluency_removal_enabled = autoPolish;
  }
}

function getPrecompiledDashVocabularyId(ctx: AsrSessionContext, model: string): string | null {
  if (resolveApiKey(ctx).length === 0 || !supportsPrecompiledHotwords(model)) return null;
  const raw = ctx.precompiledHotwordId;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function buildGenerationRequestBody(
  ctx: AsrSessionContext,
  model: string,
  base64Audio: string,
  upload: UploadFormat,
  languages: string[],
  keepDialect: boolean,
  autoPolish: boolean,
  polishMode: string,
  smoothPrompt: string,
  vocabularyId: string | null,
  inlineVocabulary: Record<string, number> | null,
): Record<string, unknown> {
  const parameters: Record<string, unknown> = {
    format: upload.format,
    sample_rate: String(SAMPLE_RATE),
  };
  if (isQwenAudioModel(model) && languages.length > 0) {
    parameters.language_hints = languages;
  }
  if (isQwenAudio4Model(model)) {
    parameters.acoustic_scene = "near_field";
    parameters.keep_dialect = keepDialect;
    applyPolishParameters(parameters, model, autoPolish, polishMode, smoothPrompt);
  } else if (isQwenAudio31Flash(model)) {
    parameters.keep_dialect = keepDialect;
    applyPolishParameters(parameters, model, autoPolish, polishMode, smoothPrompt);
  }
  if (supportsPrecompiledHotwords(model) && vocabularyId !== null && vocabularyId.length > 0) {
    parameters.vocabulary_id = vocabularyId;
  } else if (inlineVocabulary !== null) {
    parameters.vocabulary = inlineVocabulary;
  }
  const messages: Array<Record<string, unknown>> = [];
  if (modelKey(model) === FUN_ASR_FLASH_MODEL || isQwenAudioModel(model)) {
    const contextText = appendContextPrompt("", ctx).trim();
    if (contextText.length > 0) {
      const clipped = contextText.length > MAX_CONTEXT_TURN_CHARS
        ? contextText.slice(0, MAX_CONTEXT_TURN_CHARS)
        : contextText;
      messages.push({
        role: "user",
        content: [{ type: "input_text", text: clipped }],
      });
    }
  }
  messages.push({
    role: "user",
    content: [
      {
        type: "input_audio",
        input_audio: {
          data: buildAudioDataUri(base64Audio, upload.mimeType),
        },
      },
    ],
  });
  return {
    model,
    input: { messages },
    parameters,
  };
}

function buildQwen3FlashRequestBody(
  model: string,
  base64Audio: string,
  upload: UploadFormat,
  prompt: string,
  languages: string[],
  ctx: AsrSessionContext,
): Record<string, unknown> {
  const messages: Array<Record<string, unknown>> = [];
  const trimmedPrompt = appendContextPrompt(prompt.trim(), ctx).trim();
  if (trimmedPrompt.length > 0) {
    messages.push({
      role: "system",
      content: [{ text: trimmedPrompt }],
    });
  }
  messages.push({
    role: "user",
    content: [{ audio: buildAudioDataUri(base64Audio, upload.mimeType) }],
  });
  const asrOptions: Record<string, unknown> = { enable_itn: true };
  if (languages.length > 0 && languages[0].trim().length > 0) {
    asrOptions.language = languages[0].trim();
  }
  return {
    model,
    input: { messages },
    parameters: { asr_options: asrOptions },
  };
}

function buildOmniRequestBody(
  model: string,
  base64Audio: string,
  upload: UploadFormat,
  prompt: string,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model,
    stream: true,
    modalities: ["text"],
  };
  if (isQwen38OmniFlash(model)) body.reasoning_effort = "none";
  body.messages = [
    {
      role: "system",
      content: [{ type: "text", text: prompt }],
    },
    {
      role: "user",
      content: [
        {
          type: "input_audio",
          input_audio: {
            data: buildAudioDataUri(base64Audio, upload.mimeType),
            format: upload.format,
          },
        },
      ],
    },
  ];
  return body;
}

function appendSentence(existing: string, sentence: string): string {
  const next = sentence.trim();
  if (next.length === 0) return existing;
  const current = existing.trim();
  if (current.length === 0) return next;
  const last = current.charCodeAt(current.length - 1);
  const first = next.charCodeAt(0);
  const lastIsAscii = (last >= 48 && last <= 57) ||
    (last >= 65 && last <= 90) ||
    (last >= 97 && last <= 122);
  const firstIsAscii = (first >= 48 && first <= 57) ||
    (first >= 65 && first <= 90) ||
    (first >= 97 && first <= 122);
  return lastIsAscii && firstIsAscii ? `${current} ${next}` : current + next;
}

function buildRecognitionParameters(
  model: string,
  languages: string[],
  keepDialect: boolean,
  autoPolish: boolean,
  polishMode: string,
  smoothPrompt: string,
  taskId: string,
  vocabularyId: string | null,
  inlineVocabulary: Record<string, number> | null,
): Record<string, unknown> {
  const parameters: Record<string, unknown> = {
    format: "pcm",
    sample_rate: SAMPLE_RATE,
  };
  const isV4 = isQwenAudio4Streaming(model);
  const isMessage = isQwenAudio31Message(model);
  if (!isMessage) {
    const hints = isQwenAudioModel(model) ? languages : languages.slice(0, 1);
    if (hints.length > 0) parameters.language_hints = hints;
  }
  if (isV4) {
    parameters.heartbeat = true;
    parameters.intermediate_result_enabled = true;
    parameters.keep_dialect = keepDialect;
    applyPolishParameters(parameters, model, autoPolish, polishMode, smoothPrompt);
  } else {
    parameters.disfluency_removal_enabled = false;
    if (isRecognitionStreamingModel(model)) {
      parameters.semantic_punctuation_enabled = true;
      parameters.heartbeat = true;
    }
    if (modelKey(model) === QWEN_AUDIO_31_STREAMING_MODEL || isMessage) {
      parameters.keep_dialect = keepDialect;
    }
    if (isMessage) {
      parameters.intermediate_result_enabled = true;
      applyPolishParameters(parameters, model, autoPolish, polishMode, smoothPrompt);
    }
    parameters.pre_task_id = taskId;
  }
  if (NEAR_FIELD_VAD_MODELS.has(modelKey(model))) {
    parameters.vad_model = "near_meeting_16k";
  }
  if (supportsPrecompiledHotwords(model) && vocabularyId !== null && vocabularyId.length > 0) {
    parameters.vocabulary_id = vocabularyId;
  } else if (inlineVocabulary !== null) {
    parameters.vocabulary = inlineVocabulary;
  }
  return parameters;
}

function buildRealtimeSessionConfig(ctx: AsrSessionContext): Record<string, unknown> {
  const config = configOf(ctx);
  const languages = resolveLanguages(ctx);
  const firstLanguage = languages.length > 0 ? languages[0] : "";
  const trimmedPrompt = appendContextPrompt(readRawString(config.prompt).trim(), ctx);
  const transcription: Record<string, unknown> = { model: null };
  if (firstLanguage.length > 0) transcription.language = firstLanguage;
  if (trimmedPrompt.length > 0) transcription.corpus = { text: trimmedPrompt };
  return {
    modalities: ["text"],
    input_audio_format: "pcm",
    output_audio_format: "pcm24",
    sample_rate: SAMPLE_RATE,
    input_audio_transcription: transcription,
    turn_detection: null,
  };
}

function sanitizeSensitive(raw: string, secrets: string[]): string {
  let out = raw;
  for (const secret of secrets) {
    if (secret.length === 0) continue;
    out = out.split(secret).join("***");
  }
  out = out.replace(
    /\b(authorization)\b\s*[:=]\s*(?:(?:bearer|basic)\s+)?(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi,
    "$1=***",
  );
  out = out.replace(/\b(bearer)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 ***");
  return out.length > 200 ? out.slice(0, 200) : out;
}

function extractErrorHint(body: string, secrets: string[]): string {
  const trimmed = body.trim();
  if (trimmed.length === 0) return "";
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (isRecord(parsed)) {
      if (hasOwn(parsed, "error")) {
        const errorValue = parsed.error;
        const errorMessage = isRecord(errorValue) ? readDirectText(errorValue.message).trim() : "";
        const rootMessage = readDirectText(parsed.message).trim();
        return sanitizeSensitive(errorMessage.length > 0 ? errorMessage : rootMessage, secrets);
      }
      if (hasOwn(parsed, "message")) {
        return sanitizeSensitive(readDirectText(parsed.message).trim(), secrets);
      }
      return sanitizeSensitive(trimmed.slice(0, 200).trim(), secrets);
    }
  } catch (_) {
    // Fall through to the bounded raw body hint.
  }
  return sanitizeSensitive(trimmed.slice(0, 200).trim(), secrets);
}

function httpFailure(response: HttpResponse, secrets: string[]): BatchRecognizeResult {
  const hint = extractErrorHint(response.text, secrets);
  const message = hint.length > 0
    ? `Recognition request failed: HTTP ${response.status} — ${hint}`
    : `Recognition request failed: HTTP ${response.status}`;
  return {
    error: {
      code: response.status,
      message,
      retryable: response.status === 429 || response.status >= 500,
    },
  };
}

function normalizeBusinessCode(raw: unknown): string | number {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim().length > 0) return raw.trim().slice(0, 64);
  return "API_ERROR";
}

interface BusinessErrorInfo {
  code: string | number;
  message: string;
}

function detectBusinessError(data: unknown, secrets: string[]): BusinessErrorInfo | null {
  if (!isRecord(data)) return null;
  if (hasOwn(data, "error")) {
    const errorValue = data.error;
    if (isRecord(errorValue)) {
      const message = readDirectText(errorValue.message).trim();
      return {
        code: normalizeBusinessCode(errorValue.code),
        message: sanitizeSensitive(message.length > 0 ? message : "API error", secrets),
      };
    }
    if (typeof errorValue === "string" && errorValue.trim().length > 0) {
      return {
        code: "API_ERROR",
        message: sanitizeSensitive(errorValue.trim(), secrets),
      };
    }
  }
  if (
    hasOwn(data, "code") &&
    !hasOwn(data, "output") &&
    !hasOwn(data, "choices") &&
    !hasOwn(data, "text") &&
    !hasOwn(data, "sentence") &&
    hasOwn(data, "message")
  ) {
    const rawCode = readDirectText(data.code).trim();
    const message = readDirectText(data.message).trim();
    if (
      rawCode.length > 0 &&
      rawCode !== "0" &&
      rawCode.toLowerCase() !== "200" &&
      message.length > 0
    ) {
      return {
        code: normalizeBusinessCode(data.code),
        message: sanitizeSensitive(message, secrets),
      };
    }
  }
  return null;
}

function markBusinessError(response: HttpResponse, info: BusinessErrorInfo): void {
  try {
    host.http.markBusinessError(response.requestId, info.code, info.message);
  } catch (_) {
    // API Log business-error marking is best effort.
  }
}

function parseDashscopeSdkText(body: string): string {
  if (body.trim().length === 0) return "";
  try {
    const parsed: unknown = JSON.parse(body);
    if (!isRecord(parsed) || !isRecord(parsed.output)) return "";
    const choices = parsed.output.choices;
    if (!Array.isArray(choices) || choices.length === 0) return "";
    const firstChoice = choices[0];
    if (!isRecord(firstChoice) || !isRecord(firstChoice.message)) return "";
    const content = firstChoice.message.content;
    if (!Array.isArray(content)) return "";
    for (const item of content) {
      if (!isRecord(item) || !hasOwn(item, "text")) continue;
      const text = readDirectText(item.text).trim();
      if (text.length > 0) return text;
    }
    return "";
  } catch (_) {
    return "";
  }
}

function parseGenerationText(body: string): string {
  const sdkText = parseDashscopeSdkText(body);
  if (sdkText.length > 0) return sdkText;
  if (body.trim().length === 0) return "";
  try {
    const parsed: unknown = JSON.parse(body);
    if (!isRecord(parsed)) return "";
    const output = isRecord(parsed.output) ? parsed.output : null;
    const topSentence = isRecord(parsed.sentence) ? parsed.sentence.text : parsed.sentence;
    const outputSentence = output !== null
      ? (isRecord(output.sentence) ? output.sentence.text : output.sentence)
      : undefined;
    const candidates: unknown[] = [
      parsed.text,
      topSentence,
    ];
    if (output !== null) {
      candidates.push(
        output.text,
        outputSentence,
        output.transcript,
        output.transcription,
        output.result,
      );
    }
    candidates.push(
      parsed.transcript,
      parsed.transcription,
      parsed.result,
    );
    for (const candidate of candidates) {
      const text = readDirectText(candidate).trim();
      if (text.length > 0) return text;
    }
    return "";
  } catch (_) {
    return "";
  }
}

function appendChatDeltaContent(delta: unknown, chunks: string[]): void {
  if (!isRecord(delta)) return;
  const content = delta.content;
  if (typeof content === "string") {
    if (content.length > 0) chunks.push(content);
    return;
  }
  if (!Array.isArray(content)) return;
  for (const item of content) {
    if (typeof item === "string") {
      if (item.length > 0) chunks.push(item);
      continue;
    }
    if (!isRecord(item)) continue;
    let piece = readDirectText(item.text);
    if (piece.trim().length === 0) piece = readDirectText(item.content);
    if (piece.trim().length > 0) chunks.push(piece);
  }
}

interface OmniSseParseResult {
  text: string;
  businessError: BusinessErrorInfo | null;
}

function parseOmniSseText(body: string, secrets: string[]): OmniSseParseResult {
  if (body.trim().length === 0) return { text: "", businessError: null };
  const chunks: string[] = [];
  let eventData = "";
  let businessError: BusinessErrorInfo | null = null;
  const flushEvent = (): void => {
    const rawData = eventData.trim();
    eventData = "";
    if (rawData.length === 0 || rawData === "[DONE]") return;
    try {
      const parsed: unknown = JSON.parse(rawData);
      if (businessError === null) {
        const detected = detectBusinessError(parsed, secrets);
        if (detected !== null) {
          businessError = detected;
          return;
        }
      }
      if (!isRecord(parsed)) return;
      const choices = parsed.choices;
      if (!Array.isArray(choices) || choices.length === 0) return;
      const firstChoice = choices[0];
      if (!isRecord(firstChoice)) return;
      appendChatDeltaContent(firstChoice.delta, chunks);
    } catch (_) {
      // Match the old parser: ignore malformed SSE events.
    }
  };
  const lines = body.split(/\r\n|\n|\r/);
  for (const line of lines) {
    if (line.length === 0) {
      flushEvent();
    } else if (line.startsWith("data:")) {
      eventData += line.slice(5).trim() + "\n";
    }
  }
  flushEvent();
  return { text: chunks.join("").trim(), businessError };
}

function parseOmniChatText(body: string): string {
  if (body.trim().length === 0) return "";
  try {
    const parsed: unknown = JSON.parse(body);
    if (!isRecord(parsed)) return "";
    const choices = parsed.choices;
    if (!Array.isArray(choices) || choices.length === 0) return "";
    const firstChoice = choices[0];
    if (!isRecord(firstChoice) || !isRecord(firstChoice.message)) return "";
    const message = firstChoice.message;
    if (!hasOwn(message, "content") || message.content === null) return "";
    const content = message.content;
    if (typeof content === "string") return content.trim();
    if (!Array.isArray(content)) return "";
    const pieces: string[] = [];
    for (const item of content) {
      if (typeof item === "string") {
        if (item.trim().length > 0) pieces.push(item);
        continue;
      }
      if (!isRecord(item)) continue;
      let piece = readDirectText(item.text);
      if (piece.trim().length === 0) piece = readDirectText(item.content);
      if (piece.trim().length > 0) pieces.push(piece);
    }
    return pieces.join("").trim();
  } catch (_) {
    return "";
  }
}

function getHeader(headers: Record<string, string>, name: string): string {
  const target = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === target) return headers[key] ?? "";
  }
  return "";
}

function looksLikeSse(response: HttpResponse): boolean {
  const contentType = getHeader(response.headers, "content-type");
  if (contentType.toLowerCase().includes("text/event-stream")) return true;
  return response.text.split(/\r\n|\n|\r/).some((line) => line.startsWith("data:"));
}

function mapBatchHostError(error: unknown): BatchRecognizeResult {
  const code = readHostErrorCode(error);
  switch (code) {
    case "INVALID_URL":
      return {
        error: {
          code: "INVALID_URL",
          message: "Invalid HTTP(S) URL",
          retryable: false,
        },
      };
    case "DOMAIN_NOT_ALLOWED":
      return {
        error: {
          code: "DOMAIN_NOT_ALLOWED",
          message: "Request host is not allowed by plugin manifest",
          retryable: false,
        },
      };
    case "TIMEOUT":
      return {
        error: {
          code: "TIMEOUT",
          message: "Network request timed out",
          retryable: true,
        },
      };
    case "CANCELED":
      return {
        error: {
          code: "CANCELED",
          message: "Request canceled",
          retryable: false,
        },
      };
    case "RESPONSE_TOO_LARGE":
      return {
        error: {
          code: "RESPONSE_TOO_LARGE",
          message: "Response body exceeds the maximum allowed size",
          retryable: false,
        },
      };
    default:
      return {
        error: {
          code: "NETWORK_ERROR",
          message: "Network request failed",
          retryable: true,
        },
      };
  }
}

function mapStreamConnectError(error: unknown): { code: string; message: string } {
  const code = readHostErrorCode(error);
  switch (code) {
    case "INVALID_URL":
      return { code: "INVALID_URL", message: "Invalid WebSocket URL" };
    case "DOMAIN_NOT_ALLOWED":
      return { code: "DOMAIN_NOT_ALLOWED", message: "Request host is not allowed by plugin manifest" };
    case "CANCELED":
      return { code: "CANCELED", message: "WebSocket connection canceled" };
    case "WEBSOCKET_CONNECT_FAILED":
      return { code: "WEBSOCKET_CONNECT_FAILED", message: "WebSocket connection failed" };
    default:
      return { code: "WEBSOCKET_CONNECT_FAILED", message: "WebSocket connection failed" };
  }
}

function missingKeyResult(): BatchRecognizeResult {
  return {
    error: {
      code: "MISSING_API_KEY",
      message: "DashScope API Key not set",
      retryable: false,
    },
  };
}

function unsupportedBatchModelResult(model: string): BatchRecognizeResult {
  return {
    error: {
      code: "UNSUPPORTED_MODEL",
      message: `Recognition failed: Unsupported DashScope ASR model: ${model}`,
      retryable: false,
    },
  };
}

function createUnsupportedStreamSession(
  ctx: AsrSessionContext,
  emitter: StreamEmitter,
  model: string,
): StreamSession {
  return {
    async start(): Promise<void> {
      const apiKey = resolveApiKey(ctx);
      if (apiKey.length === 0) {
        emitter.emitError("DashScope API Key not set", "MISSING_API_KEY");
        return;
      }
      emitter.emitError(
        `Recognition failed: Unsupported DashScope ASR model: ${model}`,
        "UNSUPPORTED_MODEL",
      );
    },
    finish(): Promise<void> {
      return Promise.resolve();
    },
    cancel(): void {
      // Nothing to release before a connection is established.
    },
  };
}

function createRecognitionStreamSession(
  ctx: AsrSessionContext,
  emitter: StreamEmitter,
  model: string,
): StreamSession {
  const config = configOf(ctx);
  const languages = resolveLanguages(ctx);
  const keepDialect = readBool(config.keepDialect, false);
  const autoPolish = readBool(config.autoPolish, true);
  const polishMode = resolvePolishMode(config);
  const smoothPrompt = readRawString(config.smoothPrompt);

  let ws: WsClient | null = null;
  let connecting = false;
  let terminal = false;
  let canceled = false;
  let finishing = false;
  let ready = false;
  let endSent = false;
  let finishResolver: (() => void) | null = null;
  let finishPromise: Promise<void> | null = null;
  let taskId = "";
  let currentTurnText = "";
  let currentTurnStash = "";

  function settleFinish(): void {
    const resolve = finishResolver;
    finishResolver = null;
    if (resolve) resolve();
  }

  function emitFinalOnce(text: string): void {
    if (terminal || canceled) return;
    terminal = true;
    try {
      emitter.emitFinal(text.trim());
    } finally {
      settleFinish();
    }
  }

  function emitErrorOnce(message: string, code: string | number): void {
    if (terminal || canceled) return;
    terminal = true;
    try {
      emitter.emitError(message, code);
    } finally {
      settleFinish();
    }
  }

  function emitPartial(text: string): void {
    if (terminal || canceled) return;
    try {
      emitter.emitPartial(text);
    } catch (_) {
      // Partial delivery is best effort; the terminal result still settles the session.
    }
  }

  function closeClient(code: number, reason: string): void {
    const client = ws;
    ws = null;
    if (!client) return;
    try {
      client.close(code, reason.slice(0, 120));
    } catch (_) {
      // The host may have already closed the socket; terminal state is settled separately.
    }
  }

  function noteResponse(client: WsClient | null, summary: string): void {
    if (!client) return;
    try {
      client.noteResponse(summary);
    } catch (_) {
      // API Log summary is best effort.
    }
  }

  function failInvalidEvent(): void {
    const client = ws;
    noteResponse(client, "invalid_event");
    emitErrorOnce("Recognition failed: Invalid response from DashScope", "server_error");
    closeClient(1000, "invalid_event");
  }

  function handleSentence(sentence: Record<string, unknown>): void {
    const sentenceText = readDirectText(sentence.text);
    if (sentenceText.trim().length === 0) return;
    const isEnd = sentence.sentence_end === true ||
      (sentence.end_time !== undefined && sentence.end_time !== null);
    if (isEnd) {
      currentTurnText = appendSentence(currentTurnText, sentenceText);
      currentTurnStash = "";
    } else {
      currentTurnStash = sentenceText;
    }
    if (terminal || canceled || finishing) return;
    const preview = (currentTurnText + currentTurnStash).trim();
    if (preview.length > 0) emitPartial(preview);
  }

  function handleOutput(output: unknown): void {
    if (!isRecord(output)) return;
    const rawSentence = output.sentence;
    if (!isRecord(rawSentence)) return;
    if (rawSentence.heartbeat === true || output.heartbeat === true) return;
    handleSentence(rawSentence);
  }

  function sendFinishTask(): void {
    if (terminal || canceled || endSent || !ready) return;
    const client = ws;
    if (!client) {
      emitErrorOnce("WebSocket connection failed", "WEBSOCKET_CONNECT_FAILED");
      return;
    }
    endSent = true;
    const message = {
      header: {
        action: "finish-task",
        task_id: taskId,
        streaming: "duplex",
      },
      payload: {
        input: {},
      },
    };
    try {
      client.sendText(JSON.stringify(message));
    } catch (_) {
      emitErrorOnce("WebSocket connection failed", "WEBSOCKET_CONNECT_FAILED");
      closeClient(1000, "finish_error");
    }
  }

  function handleTaskStarted(parsed: Record<string, unknown>): void {
    if (ready) return;
    ready = true;
    const client = ws;
    if (!client) {
      emitErrorOnce("WebSocket connection failed", "WEBSOCKET_CONNECT_FAILED");
      return;
    }
    try {
      // Flush all host-buffered PCM before sending finish-task if recording stopped early.
      client.setAudioReady(true);
    } catch (_) {
      emitErrorOnce("WebSocket connection failed", "WEBSOCKET_CONNECT_FAILED");
      closeClient(1000, "config_error");
      return;
    }
    const payload = isRecord(parsed.payload) ? parsed.payload : null;
    if (payload !== null && isRecord(payload.output)) handleOutput(payload.output);
    if (finishing) sendFinishTask();
  }

  function handleTaskFailed(
    parsed: Record<string, unknown>,
    header: Record<string, unknown>,
  ): void {
    const code = readDirectText(header.error_code).trim() || readDirectText(parsed.code).trim();
    const message = readDirectText(header.error_message).trim() ||
      readDirectText(parsed.message).trim();
    const parts = [code, message].filter((part) => part.length > 0);
    const detail = sanitizeSensitive(parts.length > 0 ? parts.join(": ") : "Task failed", [resolveApiKey(ctx)]);
    noteResponse(ws, "task.failed");
    emitErrorOnce(`Recognition failed: ${detail}`, "server_error");
    closeClient(1000, "task_failed");
  }

  function handleTextMessage(raw: string): void {
    if (terminal || canceled) return;
    let parsedValue: unknown;
    try {
      parsedValue = JSON.parse(raw);
    } catch (_) {
      failInvalidEvent();
      return;
    }
    if (!isRecord(parsedValue)) {
      failInvalidEvent();
      return;
    }
    const header = isRecord(parsedValue.header) ? parsedValue.header : null;
    if (header === null) {
      failInvalidEvent();
      return;
    }
    const event = readDirectText(header.event);
    if (event.length === 0) {
      failInvalidEvent();
      return;
    }
    const payload = isRecord(parsedValue.payload) ? parsedValue.payload : {};
    switch (event) {
      case "task-started":
        handleTaskStarted(parsedValue);
        return;
      case "result-generated": {
        if (isRecord(payload.output)) handleOutput(payload.output);
        return;
      }
      case "task-finished": {
        if (isRecord(payload.output)) handleOutput(payload.output);
        if (terminal || canceled) return;
        noteResponse(ws, "task.finished");
        emitFinalOnce(currentTurnText + currentTurnStash);
        closeClient(1000, "task_finished");
        return;
      }
      case "task-failed":
        handleTaskFailed(parsedValue, header);
        return;
      default:
        return;
    }
  }

  function handleSocketError(message: string): void {
    if (terminal || canceled) return;
    ws = null;
    const trimmed = message.trim();
    const detail = sanitizeSensitive(
      trimmed.length > 0 ? trimmed : "WebSocket connection failed",
      [resolveApiKey(ctx)],
    );
    emitErrorOnce(
      detail === "WebSocket connection failed" ? detail : `Recognition failed: ${detail}`,
      "WEBSOCKET_CONNECT_FAILED",
    );
  }

  function handleSocketClose(_code: number, reason: string): void {
    const client = ws;
    ws = null;
    if (terminal || canceled) return;
    if (finishing) {
      noteResponse(client, "task.closed_fallback");
      emitFinalOnce(currentTurnText + currentTurnStash);
      return;
    }
    noteResponse(client, "closed_without_final");
    const trimmedReason = reason.trim();
    emitErrorOnce(
      trimmedReason.length > 0
        ? `WebSocket closed before final result: ${trimmedReason}`
        : "WebSocket closed before final result",
      "closed_without_final",
    );
  }

  return {
    async start(): Promise<void> {
      if (terminal || canceled) return;
      const apiKey = resolveApiKey(ctx);
      if (apiKey.length === 0) {
        emitErrorOnce("DashScope API Key not set", "MISSING_API_KEY");
        return;
      }
      if (!isRecognitionStreamingModel(model)) {
        emitErrorOnce(
          `Recognition failed: Unsupported DashScope ASR model: ${model}`,
          "UNSUPPORTED_MODEL",
        );
        return;
      }
      taskId = host.crypto.uuid();
      const wsUrl = resolveInferenceWsUrl(ctx);
      connecting = true;
      let client: WsClient;
      try {
        client = await host.ws.connect({
          url: wsUrl,
          headers: {
            Authorization: `Bearer ${apiKey}`,
          },
          audioTransport: { type: "raw_binary" },
          deferAudioUntilReady: true,
          logModel: model,
          onTextMessage: (text) => handleTextMessage(text),
          onClose: (code, reason) => handleSocketClose(code, reason),
          onError: (message) => handleSocketError(message),
        });
      } catch (error) {
        connecting = false;
        if (terminal || canceled) return;
        const mapped = mapStreamConnectError(error);
        emitErrorOnce(mapped.message, mapped.code);
        return;
      }
      connecting = false;
      if (terminal || canceled) {
        try {
          client.close(1000, "canceled");
        } catch (_) {
          // Session was canceled while the connection opened.
        }
        return;
      }
      ws = client;
      const runTask = {
        header: {
          action: "run-task",
          task_id: taskId,
          streaming: "duplex",
        },
        payload: {
          model,
          task_group: "audio",
          task: "asr",
          function: "recognition",
          input: buildStreamContextInput(ctx, model),
          parameters: buildRecognitionParameters(
            model,
            languages,
            keepDialect,
            autoPolish,
            polishMode,
            smoothPrompt,
            taskId,
            getPrecompiledDashVocabularyId(ctx, model),
            buildInlineVocabulary(ctx, model),
          ),
        },
      };
      try {
        client.sendText(JSON.stringify(runTask));
      } catch (_) {
        emitErrorOnce("WebSocket connection failed", "WEBSOCKET_CONNECT_FAILED");
        closeClient(1000, "run_task_error");
      }
    },

    finish(): Promise<void> {
      if (terminal || canceled) return Promise.resolve();
      if (finishPromise) return finishPromise;
      finishing = true;
      finishPromise = new Promise<void>((resolve) => {
        finishResolver = resolve;
      });
      if (ready) {
        sendFinishTask();
      } else if (!connecting && !ws) {
        emitErrorOnce("WebSocket connection failed", "WEBSOCKET_CONNECT_FAILED");
      }
      return finishPromise;
    },

    cancel(): void {
      if (canceled) return;
      canceled = true;
      settleFinish();
      closeClient(1000, "cancel");
    },
  };
}

function createQwen3RealtimeStreamSession(
  ctx: AsrSessionContext,
  emitter: StreamEmitter,
  model: string,
): StreamSession {
  let ws: WsClient | null = null;
  let connecting = false;
  let terminal = false;
  let canceled = false;
  let finishing = false;
  let ready = false;
  let endSent = false;
  let finishResolver: (() => void) | null = null;
  let finishPromise: Promise<void> | null = null;
  let currentTurnText = "";
  let currentTurnStash = "";
  let completedReceived = false;
  let completedTranscript = "";

  function settleFinish(): void {
    const resolve = finishResolver;
    finishResolver = null;
    if (resolve) resolve();
  }

  function emitFinalOnce(text: string): void {
    if (terminal || canceled) return;
    terminal = true;
    try {
      emitter.emitFinal(text.trim());
    } finally {
      settleFinish();
    }
  }

  function emitErrorOnce(message: string, code: string | number): void {
    if (terminal || canceled) return;
    terminal = true;
    try {
      emitter.emitError(message, code);
    } finally {
      settleFinish();
    }
  }

  function emitPartial(text: string): void {
    if (terminal || canceled) return;
    try {
      emitter.emitPartial(text);
    } catch (_) {
      // Partial delivery is best effort; the terminal result still settles the session.
    }
  }

  function closeClient(code: number, reason: string): void {
    const client = ws;
    ws = null;
    if (!client) return;
    try {
      client.close(code, reason.slice(0, 120));
    } catch (_) {
      // The host may have already closed the socket; terminal state is settled separately.
    }
  }

  function noteResponse(client: WsClient | null, summary: string): void {
    if (!client) return;
    try {
      client.noteResponse(summary);
    } catch (_) {
      // API Log summary is best effort.
    }
  }

  function newEventId(): string {
    return "event_" + host.crypto.uuid().replace(/-/g, "");
  }

  function failInvalidEvent(): void {
    const client = ws;
    noteResponse(client, "invalid_event");
    emitErrorOnce("Recognition failed: Invalid response from DashScope", "server_error");
    closeClient(1000, "invalid_event");
  }

  function finalizeCompleted(note: string): void {
    if (terminal || canceled) return;
    const client = ws;
    noteResponse(client, note);
    emitFinalOnce(completedTranscript);
    closeClient(1000, "final");
  }

  function fallbackFinal(note: string): void {
    if (terminal || canceled) return;
    const client = ws;
    noteResponse(client, note);
    const fallback = completedReceived
      ? completedTranscript
      : currentTurnText + currentTurnStash;
    emitFinalOnce(fallback);
  }

  function sendEndMessages(): void {
    if (terminal || canceled || endSent || !ready) return;
    const client = ws;
    if (!client) {
      emitErrorOnce("WebSocket connection failed", "WEBSOCKET_CONNECT_FAILED");
      return;
    }
    endSent = true;
    try {
      client.sendText(JSON.stringify({
        event_id: newEventId(),
        type: "input_audio_buffer.commit",
      }));
      client.sendText(JSON.stringify({
        event_id: newEventId(),
        type: "session.finish",
      }));
    } catch (_) {
      emitErrorOnce("WebSocket connection failed", "WEBSOCKET_CONNECT_FAILED");
      closeClient(1000, "finish_error");
    }
  }

  function handleSessionUpdated(): void {
    if (ready) return;
    ready = true;
    const client = ws;
    if (!client) {
      emitErrorOnce("WebSocket connection failed", "WEBSOCKET_CONNECT_FAILED");
      return;
    }
    try {
      // Flush host-buffered PCM before commit/session.finish if recording stopped early.
      client.setAudioReady(true);
    } catch (_) {
      emitErrorOnce("WebSocket connection failed", "WEBSOCKET_CONNECT_FAILED");
      closeClient(1000, "config_error");
      return;
    }
    if (finishing) sendEndMessages();
  }

  function handleTextMessage(raw: string): void {
    if (terminal || canceled) return;
    let parsedValue: unknown;
    try {
      parsedValue = JSON.parse(raw);
    } catch (_) {
      failInvalidEvent();
      return;
    }
    if (!isRecord(parsedValue)) {
      failInvalidEvent();
      return;
    }
    const eventType = readDirectText(parsedValue.type);
    if (eventType.length === 0) return;
    switch (eventType) {
      case "session.updated":
        handleSessionUpdated();
        return;
      case "input_audio_buffer.committed":
        return;
      case "conversation.item.input_audio_transcription.text": {
        if (terminal || canceled || finishing) return;
        currentTurnText = readDirectText(parsedValue.text);
        currentTurnStash = readDirectText(parsedValue.stash);
        const preview = currentTurnText + currentTurnStash;
        if (preview.length > 0) emitPartial(preview);
        return;
      }
      case "conversation.item.input_audio_transcription.completed": {
        if (terminal || canceled) return;
        completedReceived = true;
        completedTranscript = readDirectText(parsedValue.transcript);
        currentTurnText = completedTranscript;
        currentTurnStash = "";
        noteResponse(ws, "transcription.completed");
        // Wait for the official session.finished event before finalizing.
        return;
      }
      case "conversation.item.input_audio_transcription.failed": {
        const errorValue = isRecord(parsedValue.error) ? parsedValue.error : null;
        const rawMessage = errorValue ? readDirectText(errorValue.message).trim() : "";
        const detail = sanitizeSensitive(
          rawMessage.length > 0 ? rawMessage : "Transcription failed",
          [resolveApiKey(ctx)],
        );
        if (completedReceived) {
          finalizeCompleted("transcription.completed");
          return;
        }
        noteResponse(ws, "transcription.failed");
        emitErrorOnce(`Recognition failed: ${detail}`, "server_error");
        closeClient(1000, "transcription_failed");
        return;
      }
      case "error": {
        const errorValue = isRecord(parsedValue.error) ? parsedValue.error : null;
        const rawMessage = errorValue
          ? readDirectText(errorValue.message).trim()
          : readDirectText(parsedValue.message).trim();
        const detail = sanitizeSensitive(
          rawMessage.length > 0 ? rawMessage : "Unknown error",
          [resolveApiKey(ctx)],
        );
        if (completedReceived) {
          finalizeCompleted("transcription.completed");
          return;
        }
        noteResponse(ws, "server_error");
        emitErrorOnce(`Recognition failed: ${detail}`, "server_error");
        closeClient(1000, "server_error");
        return;
      }
      case "session.finished": {
        const finalText = completedReceived
          ? completedTranscript
          : currentTurnText + currentTurnStash;
        const client = ws;
        noteResponse(client, "session.finished");
        emitFinalOnce(finalText);
        closeClient(1000, "session_finished");
        return;
      }
      default:
        return;
    }
  }

  function handleSocketError(message: string): void {
    if (terminal || canceled) return;
    ws = null;
    if (finishing) {
      fallbackFinal("session.error_fallback");
      return;
    }
    const trimmed = sanitizeSensitive(
      message.trim().length > 0 ? message.trim() : "WebSocket connection failed",
      [resolveApiKey(ctx)],
    );
    emitErrorOnce(
      trimmed === "WebSocket connection failed" ? trimmed : `Recognition failed: ${trimmed}`,
      "WEBSOCKET_CONNECT_FAILED",
    );
  }

  function handleSocketClose(_code: number, reason: string): void {
    const client = ws;
    ws = null;
    if (terminal || canceled) return;
    if (finishing) {
      fallbackFinal("session.closed_fallback");
      return;
    }
    noteResponse(client, "closed_without_final");
    const trimmedReason = reason.trim();
    emitErrorOnce(
      trimmedReason.length > 0
        ? `WebSocket closed before final result: ${trimmedReason}`
        : "WebSocket closed before final result",
      "closed_without_final",
    );
  }

  return {
    async start(): Promise<void> {
      if (terminal || canceled) return;
      const apiKey = resolveApiKey(ctx);
      if (apiKey.length === 0) {
        emitErrorOnce("DashScope API Key not set", "MISSING_API_KEY");
        return;
      }
      if (!isQwen3RealtimeModel(model)) {
        emitErrorOnce(
          `Recognition failed: Unsupported DashScope ASR model: ${model}`,
          "UNSUPPORTED_MODEL",
        );
        return;
      }
      const wsUrl = resolveRealtimeWsUrl(ctx, model);
      connecting = true;
      let client: WsClient;
      try {
        client = await host.ws.connect({
          url: wsUrl,
          headers: {
            Authorization: `Bearer ${apiKey}`,
          },
          audioTransport: {
            type: "json_base64",
            templateJson: APPEND_AUDIO_TEMPLATE,
          },
          deferAudioUntilReady: true,
          logModel: model,
          onTextMessage: (text) => handleTextMessage(text),
          onClose: (code, reason) => handleSocketClose(code, reason),
          onError: (message) => handleSocketError(message),
        });
      } catch (error) {
        connecting = false;
        if (terminal || canceled) return;
        const mapped = mapStreamConnectError(error);
        emitErrorOnce(mapped.message, mapped.code);
        return;
      }
      connecting = false;
      if (terminal || canceled) {
        try {
          client.close(1000, "canceled");
        } catch (_) {
          // Session was canceled while the connection opened.
        }
        return;
      }
      ws = client;
      const update = {
        event_id: newEventId(),
        type: "session.update",
        session: buildRealtimeSessionConfig(ctx),
      };
      try {
        client.sendText(JSON.stringify(update));
      } catch (_) {
        emitErrorOnce("WebSocket connection failed", "WEBSOCKET_CONNECT_FAILED");
        closeClient(1000, "session_update_error");
      }
    },

    finish(): Promise<void> {
      if (terminal || canceled) return Promise.resolve();
      if (finishPromise) return finishPromise;
      finishing = true;
      finishPromise = new Promise<void>((resolve) => {
        finishResolver = resolve;
      });
      if (ready) {
        sendEndMessages();
      } else if (!connecting && !ws) {
        emitErrorOnce("WebSocket connection failed", "WEBSOCKET_CONNECT_FAILED");
      }
      return finishPromise;
    },

    cancel(): void {
      if (canceled) return;
      canceled = true;
      settleFinish();
      closeClient(1000, "cancel");
    },
  };
}

const MODEL_OPTIONS: SelectOption[] = [
  {
    value: QWEN_AUDIO_4_STREAMING_MODEL,
    label: localized(
      "Qwen-Audio-4-ASR-Streaming",
      "Qwen-Audio-4-ASR-Streaming（流式）",
      "Qwen-Audio-4-ASR-Streaming（串流）",
      "Qwen-Audio-4-ASR-Streaming（ストリーミング）",
      "Qwen-Audio-4-ASR-Streaming (بث)",
    ),
  },
  {
    value: QWEN_AUDIO_4_MODEL,
    label: localized(
      "Qwen-Audio-4-ASR (non-streaming)",
      "Qwen-Audio-4-ASR（非流式）",
      "Qwen-Audio-4-ASR（非串流）",
      "Qwen-Audio-4-ASR（非ストリーミング）",
      "Qwen-Audio-4-ASR (غير متدفق)",
    ),
  },
  {
    value: QWEN_AUDIO_31_MESSAGE_MODEL,
    label: localized(
      "Qwen-Audio-3.1-ASR-Flash-Message (streaming)",
      "Qwen-Audio-3.1-ASR-Flash-Message（流式）",
      "Qwen-Audio-3.1-ASR-Flash-Message（串流）",
      "Qwen-Audio-3.1-ASR-Flash-Message（ストリーミング）",
      "Qwen-Audio-3.1-ASR-Flash-Message (بث)",
    ),
  },
  {
    value: QWEN_AUDIO_31_STREAMING_MODEL,
    label: localized(
      "Qwen-Audio-3.1-ASR-Flash-Streaming",
      "Qwen-Audio-3.1-ASR-Flash-Streaming（流式）",
      "Qwen-Audio-3.1-ASR-Flash-Streaming（串流）",
      "Qwen-Audio-3.1-ASR-Flash-Streaming（ストリーミング）",
      "Qwen-Audio-3.1-ASR-Flash-Streaming (بث)",
    ),
  },
  {
    value: QWEN_AUDIO_31_FLASH_MODEL,
    label: localized(
      "Qwen-Audio-3.1-ASR-Flash (non-streaming)",
      "Qwen-Audio-3.1-ASR-Flash（非流式）",
      "Qwen-Audio-3.1-ASR-Flash（非串流）",
      "Qwen-Audio-3.1-ASR-Flash（非ストリーミング）",
      "Qwen-Audio-3.1-ASR-Flash (غير متدفق)",
    ),
  },
  {
    value: QWEN_AUDIO_30_STREAMING_MODEL,
    label: localized(
      "Qwen-Audio-3.0-ASR-Flash-Streaming",
      "Qwen-Audio-3.0-ASR-Flash-Streaming（流式）",
      "Qwen-Audio-3.0-ASR-Flash-Streaming（串流）",
      "Qwen-Audio-3.0-ASR-Flash-Streaming（ストリーミング）",
      "Qwen-Audio-3.0-ASR-Flash-Streaming (بث)",
    ),
  },
  {
    value: QWEN_AUDIO_30_FLASH_MODEL,
    label: localized(
      "Qwen-Audio-3.0-ASR-Flash (non-streaming)",
      "Qwen-Audio-3.0-ASR-Flash（非流式）",
      "Qwen-Audio-3.0-ASR-Flash（非串流）",
      "Qwen-Audio-3.0-ASR-Flash（非ストリーミング）",
      "Qwen-Audio-3.0-ASR-Flash (غير متدفق)",
    ),
  },
  {
    value: FUN_ASR_REALTIME_MODEL,
    label: localized(
      "Fun-ASR-Realtime (streaming)",
      "Fun-ASR-Realtime（流式）",
      "Fun-ASR-Realtime（串流）",
      "Fun-ASR-Realtime（ストリーミング）",
      "Fun-ASR-Realtime (بث)",
    ),
  },
  {
    value: FUN_ASR_FLASH_MODEL,
    label: localized(
      "Fun-ASR-Flash (non-streaming)",
      "Fun-ASR-Flash（非流式）",
      "Fun-ASR-Flash（非串流）",
      "Fun-ASR-Flash（非ストリーミング）",
      "Fun-ASR-Flash (غير متدفق)",
    ),
  },
  {
    value: QWEN3_REALTIME_MODEL,
    label: localized(
      "Qwen3-ASR-Flash-Realtime",
      "Qwen3-ASR-Flash-Realtime（流式）",
      "Qwen3-ASR-Flash-Realtime（串流）",
      "Qwen3-ASR-Flash-Realtime（ストリーミング）",
      "Qwen3-ASR-Flash-Realtime (بث)",
    ),
  },
  {
    value: QWEN3_FLASH_MODEL,
    label: localized(
      "Qwen3-ASR-Flash (non-streaming)",
      "Qwen3-ASR-Flash（非流式）",
      "Qwen3-ASR-Flash（非串流）",
      "Qwen3-ASR-Flash（非ストリーミング）",
      "Qwen3-ASR-Flash (غير متدفق)",
    ),
  },
  {
    value: QWEN38_OMNI_FLASH_MODEL,
    label: localized(
      "Qwen3.8-Omni-Flash (non-streaming)",
      "Qwen3.8-Omni-Flash（非流式）",
      "Qwen3.8-Omni-Flash（非串流）",
      "Qwen3.8-Omni-Flash（非ストリーミング）",
      "Qwen3.8-Omni-Flash (غير متدفق)",
    ),
  },
  {
    value: QWEN35_OMNI_FLASH_MODEL,
    label: localized(
      "Qwen3.5-Omni-Flash (non-streaming)",
      "Qwen3.5-Omni-Flash（非流式）",
      "Qwen3.5-Omni-Flash（非串流）",
      "Qwen3.5-Omni-Flash（非ストリーミング）",
      "Qwen3.5-Omni-Flash (غير متدفق)",
    ),
  },
  {
    value: QWEN35_OMNI_PLUS_MODEL,
    label: localized(
      "Qwen3.5-Omni-Plus (non-streaming)",
      "Qwen3.5-Omni-Plus（非流式）",
      "Qwen3.5-Omni-Plus（非串流）",
      "Qwen3.5-Omni-Plus（非ストリーミング）",
      "Qwen3.5-Omni-Plus (غير متدفق)",
    ),
  },
];

interface DashVocabularyEntry {
  text: string;
  weight: number;
}

interface DashApiFailure {
  ok: false;
  code: string;
  message: string;
  retryable: boolean;
  httpStatus?: number;
}

type DashApiResult =
  | {
      ok: true;
      response: HttpResponse;
      data: Record<string, unknown>;
      output: Record<string, unknown>;
    }
  | DashApiFailure;

function hotwordSyncError(code: string, message: string, retryable: boolean): HotwordSyncResult {
  return {
    status: "not_applicable",
    vocabId: null,
    error: {
      code: code.slice(0, 64) || "SYNC_FAILED",
      message: message.slice(0, 200),
      retryable,
    },
  };
}

function normalizeSyncErrorCode(value: unknown, fallback: string): string {
  const text = readDirectText(value).trim();
  return (text.length > 0 ? text : fallback).slice(0, 64);
}

function isRetryableSyncHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

function extractDashscopeErrorInfo(
  response: HttpResponse,
  secrets: string[],
): { code: string; message: string } {
  const fallback = `HTTP_${response.status}`;
  const trimmed = response.text.trim();
  if (trimmed.length > 0) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (isRecord(parsed)) {
        if (isRecord(parsed.error)) {
          const code = readDirectText(parsed.error.code).trim();
          const message = readDirectText(parsed.error.message).trim();
          return {
            code: normalizeSyncErrorCode(code, fallback),
            message: sanitizeSensitive(
              message.length > 0 ? message : trimmed.slice(0, 200),
              secrets,
            ),
          };
        }
        const code = readDirectText(parsed.code).trim();
        const message = readDirectText(parsed.message).trim();
        if (code.length > 0 || message.length > 0) {
          return {
            code: normalizeSyncErrorCode(code, fallback),
            message: sanitizeSensitive(
              message.length > 0 ? message : trimmed.slice(0, 200),
              secrets,
            ),
          };
        }
      }
    } catch (_) {
      // Fall back to the bounded body hint.
    }
  }
  const hint = extractErrorHint(response.text, secrets);
  return {
    code: fallback,
    message: hint.length > 0 ? hint : `HTTP ${response.status}`,
  };
}

function mapDashSyncHostFailure(error: unknown): DashApiFailure {
  const code = normalizeSyncErrorCode(readHostErrorCode(error), "HOST_ERROR");
  let message = "DashScope hotword sync request failed";
  if (code === "TIMEOUT") message = "DashScope hotword sync request timed out";
  else if (code === "NETWORK_ERROR") message = "DashScope hotword sync network request failed";
  else if (code === "DOMAIN_NOT_ALLOWED") message = "Request host is not allowed by plugin manifest";
  else if (code === "INVALID_URL") message = "Invalid HTTP(S) URL";
  else if (code === "CANCELED") message = "DashScope hotword sync request canceled";
  return {
    ok: false,
    code,
    message,
    retryable: code === "TIMEOUT" || code === "NETWORK_ERROR",
  };
}

function isFatalDashSyncFailure(failure: DashApiFailure): boolean {
  if (failure.retryable) return true;
  if (failure.httpStatus === 401 || failure.httpStatus === 403) return true;
  return /apikey|api_key|unauthor|forbidden|accessdenied|permission/i.test(failure.code);
}

function dashApiFailureResult(failure: DashApiFailure): HotwordSyncResult {
  return hotwordSyncError(failure.code, failure.message, failure.retryable);
}

function normalizeDashHotwordText(raw: unknown): string {
  return readDirectText(raw).replace(/[\r\n]/g, " ").trim().replace(/\s+/g, " ");
}

function isLikelyDashscopeValidHotword(text: string): boolean {
  if (text.length === 0 || text.length > 120) return false;
  for (let index = 0; index < text.length; index++) {
    if (text.charCodeAt(index) > 127) return text.length <= 15;
  }
  const wordCount = text.split(/\s+/).filter((part) => part.length > 0).length;
  return wordCount <= 7;
}

function normalizeDashHotwords(items: unknown): DashVocabularyEntry[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const seen = new Set<string>();
  const result: DashVocabularyEntry[] = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    const text = normalizeDashHotwordText(item.word);
    if (!isLikelyDashscopeValidHotword(text)) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    let weight = DEFAULT_DASH_HOTWORD_WEIGHT;
    const rawWeight = item.weight;
    if (typeof rawWeight === "number" && Number.isFinite(rawWeight)) {
      weight = Math.trunc(rawWeight);
    }
    weight = Math.min(
      MAX_DASH_HOTWORD_WEIGHT,
      Math.max(MIN_DASH_HOTWORD_WEIGHT, weight),
    );
    seen.add(key);
    result.push({ text, weight });
  }
  result.sort((left, right) => {
    const a = left.text.toLowerCase();
    const b = right.text.toLowerCase();
    return a < b ? -1 : a > b ? 1 : 0;
  });
  return result.slice(0, MAX_DASH_HOTWORDS);
}

function resolveDashVocabPrefix(raw: unknown): string {
  const trimmed = readDirectText(raw).trim();
  return trimmed.length > 0 ? trimmed : DEFAULT_VOCAB_PREFIX;
}

async function callDashVocabularyAction(
  ctx: HotwordSyncContext,
  bridge: HostBridge,
  apiKey: string,
  input: Record<string, unknown>,
): Promise<DashApiResult> {
  const origin = resolveHttpOriginFromConfig(ctx.config).trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(origin)) {
    return {
      ok: false,
      code: "INVALID_URL",
      message: "Invalid DashScope endpoint",
      retryable: false,
    };
  }
  const action = readDirectText(input.action).trim();
  let response: HttpResponse;
  try {
    response = await bridge.http.request({
      url: origin + CUSTOMIZATION_PATH,
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json; charset=utf-8",
      },
      jsonBody: {
        model: SPEECH_BIASING_MODEL,
        input,
      },
      timeoutMs: HOTWORD_SYNC_REQUEST_TIMEOUT_MS,
      logModel: SPEECH_BIASING_MODEL,
      logRequestStructure: `json model=speech-biasing; input.action=${action}; vocabulary omitted`,
    });
  } catch (error) {
    return mapDashSyncHostFailure(error);
  }
  const secrets = [apiKey];
  if (!response.ok) {
    const info = extractDashscopeErrorInfo(response, secrets);
    return {
      ok: false,
      code: info.code,
      message: `DashScope hotword sync failed: ${info.message}`,
      retryable: isRetryableSyncHttpStatus(response.status),
      httpStatus: response.status,
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(response.text);
  } catch (_) {
    return {
      ok: false,
      code: "INVALID_RESPONSE",
      message: "DashScope returned invalid JSON",
      retryable: true,
      httpStatus: response.status,
    };
  }
  if (!isRecord(parsed)) {
    return {
      ok: false,
      code: "INVALID_RESPONSE",
      message: "DashScope returned an invalid response",
      retryable: true,
      httpStatus: response.status,
    };
  }
  const businessError = detectBusinessError(parsed, secrets);
  if (businessError !== null) {
    try {
      bridge.http.markBusinessError(
        response.requestId,
        businessError.code,
        businessError.message,
      );
    } catch (_) {
      // API Log business-error marking is best effort.
    }
    return {
      ok: false,
      code: normalizeSyncErrorCode(businessError.code, "API_ERROR"),
      message: `DashScope hotword sync failed: ${businessError.message}`,
      retryable: false,
      httpStatus: response.status,
    };
  }
  const output = isRecord(parsed.output) ? parsed.output : {};
  return { ok: true, response, data: parsed, output };
}

function readDashOutputText(output: Record<string, unknown>, key: string): string {
  return readDirectText(output[key]).trim();
}

function isUndeployedDashStatus(status: string): boolean {
  return status.toUpperCase() === "UNDEPLOYED";
}

function isReadyDashStatus(status: string): boolean {
  return status.toUpperCase() === "OK";
}

async function queryDashVocabulary(
  ctx: HotwordSyncContext,
  bridge: HostBridge,
  apiKey: string,
  vocabularyId: string,
): Promise<DashApiResult> {
  return callDashVocabularyAction(ctx, bridge, apiKey, {
    action: "query_vocabulary",
    vocabulary_id: vocabularyId,
  });
}

async function findExistingDashVocabularyId(
  ctx: HotwordSyncContext,
  bridge: HostBridge,
  apiKey: string,
  prefix: string,
  targetModel: string,
): Promise<{ ok: true; id: string | null } | DashApiFailure> {
  const listed = await callDashVocabularyAction(ctx, bridge, apiKey, {
    action: "list_vocabulary",
    prefix,
    page_index: 0,
    page_size: VOCAB_LIST_PAGE_SIZE,
  });
  if (!listed.ok) return listed;
  const rawList = listed.output.vocabulary_list;
  if (!Array.isArray(rawList)) return { ok: true, id: null };
  let readyId: string | null = null;
  let fallbackId: string | null = null;
  for (const item of rawList) {
    if (!isRecord(item)) continue;
    const vocabularyId = readDirectText(item.vocabulary_id).trim();
    if (vocabularyId.length === 0) continue;
    let status = readDirectText(item.status).trim();
    if (isUndeployedDashStatus(status)) continue;
    let itemTarget = readDirectText(item.target_model).trim();
    if (itemTarget.length === 0) {
      const detail = await queryDashVocabulary(ctx, bridge, apiKey, vocabularyId);
      if (!detail.ok) {
        if (isFatalDashSyncFailure(detail)) return detail;
        continue;
      }
      itemTarget = readDashOutputText(detail.output, "target_model");
      const detailStatus = readDashOutputText(detail.output, "status");
      if (detailStatus.length > 0) status = detailStatus;
      if (isUndeployedDashStatus(status)) continue;
    }
    if (
      itemTarget.length > 0 &&
      itemTarget.toLowerCase() !== targetModel.toLowerCase()
    ) {
      continue;
    }
    if (isReadyDashStatus(status)) {
      if (readyId === null) readyId = vocabularyId;
    } else if (fallbackId === null) {
      fallbackId = vocabularyId;
    }
  }
  return { ok: true, id: readyId ?? fallbackId };
}

async function waitUntilDashVocabularyReady(
  ctx: HotwordSyncContext,
  bridge: HostBridge,
  apiKey: string,
  vocabularyId: string,
  targetModel: string,
): Promise<HotwordSyncResult> {
  for (let attempt = 0; attempt < VOCAB_STATUS_POLL_ATTEMPTS; attempt++) {
    const queried = await queryDashVocabulary(ctx, bridge, apiKey, vocabularyId);
    if (!queried.ok) return dashApiFailureResult(queried);
    const status = readDashOutputText(queried.output, "status");
    const returnedTarget = readDashOutputText(queried.output, "target_model");
    if (
      returnedTarget.length > 0 &&
      returnedTarget.toLowerCase() !== targetModel.toLowerCase()
    ) {
      return hotwordSyncError(
        "INVALID_RESPONSE",
        "DashScope vocabulary target model mismatch",
        false,
      );
    }
    if (isReadyDashStatus(status)) {
      return { status: "synced", vocabId: vocabularyId };
    }
    if (isUndeployedDashStatus(status)) {
      return hotwordSyncError(
        "VOCABULARY_UNDEPLOYED",
        "DashScope vocabulary is undeployed",
        true,
      );
    }
    if (attempt < VOCAB_STATUS_POLL_ATTEMPTS - 1) {
      await bridge.sleep(VOCAB_STATUS_POLL_INTERVAL_MS);
    }
  }
  return hotwordSyncError(
    "VOCABULARY_NOT_READY",
    "DashScope vocabulary did not become ready in time",
    true,
  );
}

async function syncDashscopeHotwords(
  ctx: HotwordSyncContext,
  bridge: HostBridge,
): Promise<HotwordSyncResult> {
  const apiKey = readDirectText(ctx.config.apiKey).trim();
  const model = resolveModelFromConfig(ctx.config);
  if (apiKey.length === 0 || !supportsPrecompiledHotwords(model)) {
    return { status: "not_applicable", vocabId: null };
  }
  try {
    const hotwords = normalizeDashHotwords(ctx.hotwords);
    const previousVocabId = readDirectText(ctx.previousVocabId).trim();
    if (hotwords.length === 0) {
      if (previousVocabId.length === 0) {
        return { status: "deleted", vocabId: null };
      }
      const deleted = await callDashVocabularyAction(ctx, bridge, apiKey, {
        action: "delete_vocabulary",
        vocabulary_id: previousVocabId,
      });
      if (!deleted.ok) {
        if (deleted.httpStatus === 404) return { status: "deleted", vocabId: null };
        return dashApiFailureResult(deleted);
      }
      return { status: "deleted", vocabId: null };
    }

    const vocabulary = hotwords.map((item) => ({
      text: item.text,
      weight: item.weight,
    }));
    const prefix = resolveDashVocabPrefix(ctx.vocabNamePrefix);

    if (previousVocabId.length > 0) {
      const current = await queryDashVocabulary(ctx, bridge, apiKey, previousVocabId);
      if (!current.ok) {
        if (isFatalDashSyncFailure(current)) return dashApiFailureResult(current);
      } else {
        const currentTarget = readDashOutputText(current.output, "target_model");
        const currentStatus = readDashOutputText(current.output, "status");
        const targetMatches =
          currentTarget.length === 0 ||
          currentTarget.toLowerCase() === model.toLowerCase();
        if (targetMatches && !isUndeployedDashStatus(currentStatus)) {
          const updated = await callDashVocabularyAction(ctx, bridge, apiKey, {
            action: "update_vocabulary",
            vocabulary_id: previousVocabId,
            vocabulary,
          });
          if (!updated.ok) return dashApiFailureResult(updated);
          return waitUntilDashVocabularyReady(
            ctx,
            bridge,
            apiKey,
            previousVocabId,
            model,
          );
        }
      }
    }

    const existing = await findExistingDashVocabularyId(
      ctx,
      bridge,
      apiKey,
      prefix,
      model,
    );
    if (!existing.ok) return dashApiFailureResult(existing);

    let vocabularyId = existing.id;
    if (vocabularyId !== null) {
      const updated = await callDashVocabularyAction(ctx, bridge, apiKey, {
        action: "update_vocabulary",
        vocabulary_id: vocabularyId,
        vocabulary,
      });
      if (!updated.ok) return dashApiFailureResult(updated);
    } else {
      const created = await callDashVocabularyAction(ctx, bridge, apiKey, {
        action: "create_vocabulary",
        target_model: model,
        prefix,
        vocabulary,
      });
      if (!created.ok) return dashApiFailureResult(created);
      vocabularyId = readDashOutputText(created.output, "vocabulary_id");
      if (vocabularyId.length === 0) {
        return hotwordSyncError(
          "INVALID_RESPONSE",
          "DashScope did not return a vocabulary_id",
          true,
        );
      }
    }
    return waitUntilDashVocabularyReady(ctx, bridge, apiKey, vocabularyId, model);
  } catch (error) {
    return dashApiFailureResult(mapDashSyncHostFailure(error));
  }
}

const POLISH_MODE_OPTIONS: SelectOption[] = [
  {
    value: "level_1",
    label: localized("Light", "轻度", "輕度", "軽度", "خفيف"),
  },
  {
    value: "level_2",
    label: localized("Basic", "基础", "基礎", "標準", "أساسي"),
  },
  {
    value: "level_3",
    label: localized("Smart", "智能", "智慧", "スマート", "ذكي"),
  },
  {
    value: "level_4",
    label: localized("Deep", "深度", "深度", "ディープ", "عميق"),
  },
  {
    value: "custom",
    label: localized("Custom Prompt", "自定义 Prompt", "自訂 Prompt", "カスタムプロンプト", "موجّه مخصص"),
  },
];

const LANGUAGE_OPTIONS: SelectOption[] = [
  {
    value: "zh",
    label: localized("Chinese (zh)", "中文 (zh)", "中文 (zh)", "中国語（zh）", "الصينية (zh)"),
  },
  {
    value: "yue",
    label: localized("Cantonese (yue)", "粤语 (yue)", "粵語 (yue)", "広東語 (yue)", "الكانتونية (yue)"),
  },
  {
    value: "en",
    label: localized("English (en)", "英语 (en)", "英語 (en)", "英語（en）", "الإنجليزية (en)"),
  },
  {
    value: "ja",
    label: localized("Japanese (ja)", "日语 (ja)", "日語 (ja)", "日本語（ja）", "اليابانية (ja)"),
  },
  {
    value: "de",
    label: localized("German (de)", "德语 (de)", "德語 (de)", "ドイツ語（de）", "الألمانية (de)"),
  },
  {
    value: "ko",
    label: localized("Korean (ko)", "韩语 (ko)", "韓語 (ko)", "韓国語（ko）", "الكورية (ko)"),
  },
  {
    value: "ru",
    label: localized("Russian (ru)", "俄语 (ru)", "俄語 (ru)", "ロシア語（ru）", "الروسية (ru)"),
  },
  {
    value: "fr",
    label: localized("French (fr)", "法语 (fr)", "法語 (fr)", "フランス語（fr）", "الفرنسية (fr)"),
  },
  {
    value: "pt",
    label: localized("Portuguese (pt)", "葡萄牙语 (pt)", "葡萄牙語 (pt)", "ポルトガル語（pt）", "البرتغالية (pt)"),
  },
  {
    value: "ar",
    label: localized("Arabic (ar)", "阿拉伯语 (ar)", "阿拉伯語 (ar)", "アラビア語（ar）", "العربية (ar)"),
  },
  {
    value: "it",
    label: localized("Italian (it)", "意大利语 (it)", "義大利語 (it)", "イタリア語（it）", "الإيطالية (it)"),
  },
  {
    value: "es",
    label: localized("Spanish (es)", "西班牙语 (es)", "西班牙語 (es)", "スペイン語（es）", "الإسبانية (es)"),
  },
];

const plugin: AsrPlugin = {
  manifest: {
    id: "dashscope",
    name: localized(
      "Alibaba Qianwen",
      "阿里千问",
      "阿里千問",
      "Alibaba Qianwen",
      "Alibaba Qianwen",
    ),
    description: localized(
      "Alibaba Qianwen (DashScope) speech recognition (Fun-ASR / Qwen-Audio file recognition and realtime WebSocket streaming).",
      "阿里千问（DashScope）语音识别（Fun-ASR / Qwen-Audio 文件识别与实时 WebSocket 流式）。",
      "阿里千問（DashScope）語音辨識（Fun-ASR / Qwen-Audio 檔案辨識與即時 WebSocket 串流）。",
      "Alibaba Qianwen（DashScope）音声認識（Fun-ASR / Qwen-Audio ファイル認識とリアルタイム WebSocket ストリーミング）。",
      "التعرّف على الكلام عبر Alibaba Qianwen (DashScope) (التعرّف على الملفات وبث WebSocket الفوري لنماذج Fun-ASR / Qwen-Audio).",
    ),
    version: "1.4.0",
    releaseNotes: localized(
      "Added Qwen-Audio-4-ASR streaming and non-streaming models with tiered/custom polish options, added streaming context support, and defaulted to near-field capture.",
      "新增 Qwen-Audio-4-ASR 流式与非流式模型，支持分级/自定义润色设置；补充流式上下文支持，并默认启用近场拾音。",
      "新增 Qwen-Audio-4-ASR 串流與非串流模型，支援分級/自訂潤色設定；補充串流上下文支援，並預設啟用近場收音。",
      "Qwen-Audio-4-ASR のストリーミング／非ストリーミングモデルと段階的・カスタム整形設定を追加。ストリーミング文脈入力と近距離収音の既定化にも対応しました。",
      "تمت إضافة نموذجي Qwen-Audio-4-ASR للبث وغير البث مع خيارات التنميق المتدرّجة والمخصّصة، ودعم السياق في البث مع تفعيل التقاط المجال القريب افتراضياً.",
    ),
    minApiVersion: 1,
    tags: ["online", "recommended", "streaming", "non_streaming", "chinese_dialect", "accurate"],
    capabilities: [
      "batch",
      "streaming",
      "backup_candidate",
      "hotwords",
      "precompiled_hotwords",
      "context_prompt",
    ],
    allowedDomains: ["maas.qianwenaiapi.com", "maas.qwencloudapi.com"],
    allowUserConfiguredEndpointHost: true,
    batchAudioFormat: "wav_16k_mono",
    streamSampleRate: 16000,
    streamFrameMs: 100,
    logRedaction: {
      sensitiveHeaders: ["authorization"],
    },
    recordedAudioReplay: {
      rules: [
        {
          when: { field: "model", equals: "qwen-audio-4-asr-streaming" },
          mode: "mapped_fallback",
          fallbackModel: "qwen-audio-4-asr",
          fallbackModelLabel: localized(
            "Qwen-Audio-4-ASR (non-streaming)",
            "Qwen-Audio-4-ASR（非流式）",
            "Qwen-Audio-4-ASR（非串流）",
            "Qwen-Audio-4-ASR（非ストリーミング）",
            "Qwen-Audio-4-ASR (غير متدفق)",
          ),
          notice: localized(
            "Recording re-recognition fallback: supported. Will use “Qwen-Audio-4-ASR (non-streaming)”",
            "录音重识别回退：支持，将使用“Qwen-Audio-4-ASR（非流式）”",
            "錄音重新辨識回退：支援，將使用「Qwen-Audio-4-ASR（非串流）」",
            "録音の再認識フォールバック：対応済み。「Qwen-Audio-4-ASR（非ストリーミング）」を使用します",
            "الرجوع لإعادة التعرّف من التسجيل: مدعوم، وسيُستخدم “Qwen-Audio-4-ASR (غير متدفق)”",
          ),
        },
        {
          when: { field: "model", equals: "fun-asr-realtime" },
          mode: "mapped_fallback",
          fallbackModel: "fun-asr-flash-2026-06-15",
          fallbackModelLabel: localized(
            "Fun-ASR-Flash (non-streaming)",
            "Fun-ASR-Flash（非流式）",
            "Fun-ASR-Flash（非串流）",
            "Fun-ASR-Flash（非ストリーミング）",
            "Fun-ASR-Flash (غير متدفق)",
          ),
          notice: localized(
            "Recording re-recognition fallback: supported. Will use “Fun-ASR-Flash (non-streaming)”",
            "录音重识别回退：支持，将使用“Fun-ASR-Flash（非流式）”",
            "錄音重新辨識回退：支援，將使用「Fun-ASR-Flash（非串流）」",
            "録音の再認識フォールバック：対応済み。「Fun-ASR-Flash（非ストリーミング）」を使用します",
            "الرجوع لإعادة التعرّف من التسجيل: مدعوم، وسيُستخدم “Fun-ASR-Flash (غير متدفق)”",
          ),
        },
        {
          when: {
            field: "model",
            in: ["qwen-audio-3.1-asr-flash-message", "qwen-audio-3.1-asr-flash-streaming"],
          },
          mode: "mapped_fallback",
          fallbackModel: "qwen-audio-3.1-asr-flash",
          fallbackModelLabel: localized(
            "Qwen-Audio-3.1-ASR-Flash (non-streaming)",
            "Qwen-Audio-3.1-ASR-Flash（非流式）",
            "Qwen-Audio-3.1-ASR-Flash（非串流）",
            "Qwen-Audio-3.1-ASR-Flash（非ストリーミング）",
            "Qwen-Audio-3.1-ASR-Flash (غير متدفق)",
          ),
          notice: localized(
            "Recording re-recognition fallback: supported. Will use “Qwen-Audio-3.1-ASR-Flash (non-streaming)”",
            "录音重识别回退：支持，将使用“Qwen-Audio-3.1-ASR-Flash（非流式）”",
            "錄音重新辨識回退：支援，將使用「Qwen-Audio-3.1-ASR-Flash（非串流）」",
            "録音の再認識フォールバック：対応済み。「Qwen-Audio-3.1-ASR-Flash（非ストリーミング）」を使用します",
            "الرجوع لإعادة التعرّف من التسجيل: مدعوم، وسيُستخدم “Qwen-Audio-3.1-ASR-Flash (غير متدفق)”",
          ),
        },
        {
          when: { field: "model", equals: "qwen-audio-3.0-asr-flash-streaming" },
          mode: "mapped_fallback",
          fallbackModel: "qwen-audio-3.0-asr-flash",
          fallbackModelLabel: localized(
            "Qwen-Audio-3.0-ASR-Flash (non-streaming)",
            "Qwen-Audio-3.0-ASR-Flash（非流式）",
            "Qwen-Audio-3.0-ASR-Flash（非串流）",
            "Qwen-Audio-3.0-ASR-Flash（非ストリーミング）",
            "Qwen-Audio-3.0-ASR-Flash (غير متدفق)",
          ),
          notice: localized(
            "Recording re-recognition fallback: supported. Will use “Qwen-Audio-3.0-ASR-Flash (non-streaming)”",
            "录音重识别回退：支持，将使用“Qwen-Audio-3.0-ASR-Flash（非流式）”",
            "錄音重新辨識回退：支援，將使用「Qwen-Audio-3.0-ASR-Flash（非串流）」",
            "録音の再認識フォールバック：対応済み。「Qwen-Audio-3.0-ASR-Flash（非ストリーミング）」を使用します",
            "الرجوع لإعادة التعرّف من التسجيل: مدعوم، وسيُستخدم “Qwen-Audio-3.0-ASR-Flash (غير متدفق)”",
          ),
        },
        {
          when: {
            field: "model",
            in: ["qwen3-asr-flash-realtime", "qwen3-asr-flash-realtime-2026-02-10"],
          },
          mode: "mapped_fallback",
          fallbackModel: "qwen3-asr-flash",
          fallbackModelLabel: localized(
            "Qwen3-ASR-Flash (non-streaming)",
            "Qwen3-ASR-Flash（非流式）",
            "Qwen3-ASR-Flash（非串流）",
            "Qwen3-ASR-Flash（非ストリーミング）",
            "Qwen3-ASR-Flash (غير متدفق)",
          ),
          notice: localized(
            "Recording re-recognition fallback: supported. Will use “Qwen3-ASR-Flash (non-streaming)”",
            "录音重识别回退：支持，将使用“Qwen3-ASR-Flash（非流式）”",
            "錄音重新辨識回退：支援，將使用「Qwen3-ASR-Flash（非串流）」",
            "録音の再認識フォールバック：対応済み。「Qwen3-ASR-Flash（非ストリーミング）」を使用します",
            "الرجوع لإعادة التعرّف من التسجيل: مدعوم، وسيُستخدم “Qwen3-ASR-Flash (غير متدفق)”",
          ),
        },
        {
          when: {
            field: "model",
            in: [
              "",
              "qwen-audio-4-asr",
              "qwen-audio-3.0-asr-flash",
              "fun-asr-flash-2026-06-15",
              "qwen-audio-3.1-asr-flash",
              "qwen3-asr-flash",
              "qwen3.5-omni-flash",
              "qwen3.8-omni-flash",
              "qwen3.5-omni-plus",
            ],
          },
          mode: "direct_file",
        },
      ],
      defaultMode: "unsupported",
    },
    hotwordSync: {
      scopeConfigKeys: ["apiKey", "region", "customEndpoint", "model"],
      maxWords: 2000,
    },
    configSchema: [
      {
        key: "apiKey",
        type: "secret",
        role: "credential",
        required: true,
        defaultValue: "",
        label: localized(
          "DashScope API Key (Bearer)",
          "DashScope API Key（Bearer）",
          "DashScope API Key（Bearer）",
          "DashScope APIキー（Bearer）",
          "مفتاح DashScope API (Bearer)",
        ),
      },
      {
        key: "model",
        type: "select",
        role: "model",
        required: true,
        defaultValue: DEFAULT_MODEL,
        options: MODEL_OPTIONS,
        label: localized(
          "Recognition model",
          "识别模型",
          "辨識模型",
          "認識モデル",
          "نموذج التعرّف",
        ),
      },
      {
        key: "language",
        type: "multi_select",
        role: "language",
        defaultValue: [],
        maxSelection: 1,
        maxSelectionWhen: { when: { field: "model", in: [...QWEN_AUDIO_MODELS] }, count: MAX_LANGUAGE_HINTS },
        placeholder: localized("Auto detect", "自动识别", "自動辨識", "自動検出", "الاكتشاف التلقائي"),
        options: LANGUAGE_OPTIONS,
        visibleWhen: { field: "model", in: LANGUAGE_MODELS },
        label: localized(
          "Recognition language",
          "识别语言",
          "辨識語言",
          "認識言語",
          "لغة التعرّف",
        ),
      },
      {
        key: "keepDialect",
        type: "switch",
        role: "runtime_option",
        defaultValue: false,
        visibleWhen: { field: "model", in: KEEP_DIALECT_MODELS },
        label: localized(
          "Keep dialect expressions",
          "保留方言表达",
          "保留方言表達",
          "方言表現を残す",
          "الإبقاء على تعبيرات اللهجة",
        ),
        explainer: {
          offDesc: localized(
            "Transcribes dialect speech as standard Mandarin.",
            "将方言转写为普通话。",
            "將方言轉寫為普通話。",
            "方言を標準中国語に書き起こします。",
            "يحوّل الكلام باللهجة إلى الصينية المعيارية.",
          ),
          onDesc: localized(
            "Preserves dialect expressions in the transcript.",
            "在转写结果中保留方言表达。",
            "在轉寫結果中保留方言表達。",
            "書き起こし結果に方言表現を残します。",
            "يبقي تعبيرات اللهجة في نص التعرّف.",
          ),
        },
      },
      {
        key: "autoPolish",
        type: "switch",
        role: "runtime_option",
        defaultValue: true,
        visibleWhen: { field: "model", in: AUTO_POLISH_MODELS },
        label: localized(
          "Auto polish",
          "自动润色",
          "自動潤色",
          "自動整形",
          "تنميق تلقائي",
        ),
        explainer: {
          offDesc: localized(
            "Keeps the raw spoken transcript, including filler words and disfluencies.",
            "保留原始口语转写，包括语气词与口吃重复。",
            "保留原始口語轉寫，包括語氣詞與口吃重複。",
            "フィラーや言い淀みを含む、そのままの口語書き起こしを残します。",
            "يبقي النص المنطوق كما هو، بما في ذلك كلمات الحشو والتلعثم.",
          ),
          onDesc: localized(
            "Filters filler words and stuttered repetitions, and polishes colloquial speech.",
            "过滤语气词、口吃重复，并润色口语表达。",
            "過濾語氣詞、口吃重複，並潤色口語表達。",
            "フィラーや言い淀みの繰り返しを除き、口語表現を整えます。",
            "يزيل كلمات الحشو وتكرار التلعثم وينمّق التعبير الشفهي.",
          ),
        },
      },
      {
        key: "polishMode",
        type: "select",
        role: "runtime_option",
        defaultValue: DEFAULT_POLISH_MODE,
        options: POLISH_MODE_OPTIONS,
        visibleWhen: [
          { field: "model", in: DETAILED_POLISH_MODELS },
          { field: "autoPolish", equals: true },
        ],
        label: localized(
          "Polish level",
          "润色强度",
          "潤色強度",
          "整形レベル",
          "مستوى التنميق",
        ),
      },
      {
        key: "smoothPrompt",
        type: "text",
        role: "prompt",
        multiline: true,
        defaultValue: "",
        visibleWhen: [
          { field: "model", in: DETAILED_POLISH_MODELS },
          { field: "autoPolish", equals: true },
          { field: "polishMode", equals: "custom" },
        ],
        label: localized(
          "Polish Prompt",
          "润色 Prompt",
          "潤色 Prompt",
          "整形プロンプト",
          "موجّه التنميق",
        ),
        placeholder: localized(
          "Describe the desired rewrite in one sentence, e.g. remove repetitions and keep times and numbers.",
          "用一句话描述改写要求，例如：去除重复表达，保留原话中的时间和数字",
          "用一句話描述改寫要求，例如：去除重複表達，保留原話中的時間和數字",
          "希望する整形方針を一文で入力してください（例：重複を除き、時間や数字はそのまま残す）",
          "صف التعديل المطلوب في جملة واحدة، مثل: إزالة التكرار والإبقاء على الأوقات والأرقام.",
        ),
      },
      {
        key: "region",
        type: "select",
        role: "runtime_option",
        defaultValue: "cn",
        options: [
          {
            value: "cn",
            label: localized(
              "Mainland China (maas.qianwenaiapi.com)",
              "中国大陆（maas.qianwenaiapi.com）",
              "中國大陸（maas.qianwenaiapi.com）",
              "中国本土（maas.qianwenaiapi.com）",
              "الصين القارية (maas.qianwenaiapi.com)",
            ),
          },
          {
            value: "intl",
            label: localized(
              "International (maas.qwencloudapi.com)",
              "国际（maas.qwencloudapi.com）",
              "國際（maas.qwencloudapi.com）",
              "国際（maas.qwencloudapi.com）",
              "دولي (maas.qwencloudapi.com)",
            ),
          },
          {
            value: "custom",
            label: localized("Custom", "自定义", "自訂", "カスタム", "مخصص"),
          },
        ],
        label: localized(
          "Request endpoint",
          "请求端点",
          "請求端點",
          "エンドポイント",
          "نقطة النهاية",
        ),
      },
      {
        key: "customEndpoint",
        type: "text",
        role: "endpoint",
        defaultValue: "",
        visibleWhen: { field: "region", equals: "custom" },
        label: localized(
          "Custom endpoint",
          "自定义端点",
          "自訂端點",
          "カスタムエンドポイント",
          "نقطة نهاية مخصصة",
        ),
        description: localized(
          "Origin only; path, query and fragment are ignored.",
          "仅填写协议与主机；路径、查询参数与片段会被忽略。",
          "僅填寫協定與主機；路徑、查詢參數與片段會被忽略。",
          "プロトコルとホストのみを入力してください。パス・クエリ・フラグメントは無視されます。",
          "المضيف والبروتوكول فقط؛ يتم تجاهل المسار والاستعلام والجزء.",
        ),
      },
      {
        key: "prompt",
        type: "text",
        role: "prompt",
        multiline: true,
        defaultValue: "",
        visibleWhen: { field: "model", in: PROMPT_MODELS },
        label: localized(
          "Custom prompt / context (optional)",
          "自定义提示词/识别上下文（可选）",
          "自定義提示詞/識別上下文（可選）",
          "カスタムプロンプト/コンテキスト（オプション）",
          "موجّه / سياق مخصص (اختياري)",
        ),
      },
      {
        key: "dash_get_key_guide",
        type: "action_link",
        url: {
          default: "https://bibi.brycewg.com/docs/en/getting-started/asr-providers#alibaba-qwen",
          "zh-CN": "https://bibi.brycewg.com/docs/getting-started/asr-providers#alibaba-qwen",
          "zh-TW": "https://bibi.brycewg.com/docs/getting-started/asr-providers#alibaba-qwen",
          zh: "https://bibi.brycewg.com/docs/getting-started/asr-providers#alibaba-qwen",
        },
        label: {
          default: "View Configuration Guide",
          "zh-CN": "去查看配置教程",
          "zh-TW": "去查看配置教學",
          ja: "設定ガイドを表示",
          ar: "عرض دليل الإعداد",
        },
      },
    ],
  },

  resolveMode(ctx: AsrSessionContext): "batch" | "streaming" {
    return isStreamingModel(resolveModel(ctx)) ? "streaming" : "batch";
  },

  resolveAudioSpec(ctx: AsrSessionContext): AudioSpecOverride {
    const model = resolveModel(ctx);
    return {
      batchFormat: "wav_16k_mono",
      compressedBatchFormat: isOmniModel(model) ? "aac_adts_16k" : "m4a_aac_16k",
      streamSampleRate: SAMPLE_RATE,
    };
  },

  async recognize(audio: AudioHandle, ctx: AsrSessionContext): Promise<BatchRecognizeResult> {
    const apiKey = resolveApiKey(ctx);
    if (apiKey.length === 0) return missingKeyResult();
    const model = resolveModel(ctx);
    if (!isBatchModel(model)) return unsupportedBatchModelResult(model);

    const upload = resolveUploadFormat(audio);
    let base64Audio: string;
    try {
      base64Audio = host.crypto.base64Encode(audio);
    } catch (error) {
      return mapBatchHostError(error);
    }

    const isOmni = isOmniModel(model);
    const prompt = readRawString(configOf(ctx).prompt);
    const languages = resolveLanguages(ctx);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json; charset=utf-8",
    };

    let url: string;
    let body: Record<string, unknown>;
    let requestStructure: string;
    if (isOmni) {
      url = resolveChatCompletionsEndpoint(ctx);
      body = buildOmniRequestBody(
        model,
        base64Audio,
        upload,
        appendContextPrompt(resolveOmniPrompt(ctx), ctx),
      );
      requestStructure = "json object keys=model,stream,modalities,messages; messages=system,user(input_audio)";
    } else if (isQwen3FlashModel(model)) {
      url = resolveGenerationEndpoint(ctx);
      headers["X-DashScope-SSE"] = "disable";
      body = buildQwen3FlashRequestBody(model, base64Audio, upload, prompt, languages, ctx);
      requestStructure = "json object keys=model,input,parameters; messages=system?,user(audio); parameters=asr_options";
    } else {
      const config = configOf(ctx);
      url = resolveGenerationEndpoint(ctx);
      headers["X-DashScope-SSE"] = "disable";
      body = buildGenerationRequestBody(
        ctx,
        model,
        base64Audio,
        upload,
        languages,
        readBool(config.keepDialect, false),
        readBool(config.autoPolish, true),
        resolvePolishMode(config),
        readRawString(config.smoothPrompt),
        getPrecompiledDashVocabularyId(ctx, model),
        buildInlineVocabulary(ctx, model),
      );
      requestStructure = "json object keys=model,input,parameters; messages=input_text?,input_audio; parameters=format,sample_rate,acoustic_scene?,language_hints?,vocabulary_id?,vocabulary?,keep_dialect?,disfluency_removal_enabled?";
    }

    let response: HttpResponse;
    try {
      response = await host.http.request({
        url,
        method: "POST",
        headers,
        jsonBody: body,
        logModel: model,
        logRequestStructure: requestStructure,
      });
    } catch (error) {
      return mapBatchHostError(error);
    }
    const secrets = [apiKey];
    if (!response.ok) return httpFailure(response, secrets);

    if (isOmni) {
      if (!looksLikeSse(response)) {
        try {
          const parsed: unknown = JSON.parse(response.text);
          const businessError = detectBusinessError(parsed, secrets);
          if (businessError !== null) {
            markBusinessError(response, businessError);
            return {
              error: {
                code: businessError.code,
                message: businessError.message,
                retryable: false,
              },
            };
          }
        } catch (_) {
          // Non-JSON Omni responses are treated as empty results, matching the old parser.
        }
        return { text: parseOmniChatText(response.text) };
      }
      const sse = parseOmniSseText(response.text, secrets);
      if (sse.businessError !== null) {
        markBusinessError(response, sse.businessError);
        return {
          error: {
            code: sse.businessError.code,
            message: sse.businessError.message,
            retryable: false,
          },
        };
      }
      return { text: sse.text };
    }

    try {
      const parsed: unknown = JSON.parse(response.text);
      const businessError = detectBusinessError(parsed, secrets);
      if (businessError !== null) {
        markBusinessError(response, businessError);
        return {
          error: {
            code: businessError.code,
            message: businessError.message,
            retryable: false,
          },
        };
      }
    } catch (_) {
      // Invalid JSON falls through to the empty text result, matching the old parser.
    }
    return { text: parseGenerationText(response.text) };
  },

  createStreamSession(ctx: AsrSessionContext, emitter: StreamEmitter): StreamSession {
    const model = resolveModel(ctx);
    if (isRecognitionStreamingModel(model)) {
      return createRecognitionStreamSession(ctx, emitter, model);
    }
    if (isQwen3RealtimeModel(model)) {
      return createQwen3RealtimeStreamSession(ctx, emitter, model);
    }
    return createUnsupportedStreamSession(ctx, emitter, model);
  },

  syncHotwords(ctx: HotwordSyncContext, bridge: HostBridge): Promise<HotwordSyncResult> {
    return syncDashscopeHotwords(ctx, bridge);
  },
};

export default plugin;
