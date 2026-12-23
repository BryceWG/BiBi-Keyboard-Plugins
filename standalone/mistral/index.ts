import type {
  AsrPlugin,
  AsrSessionContext,
  AudioHandle,
  BatchRecognizeResult,
} from "../../sdk/plugin";

const MODEL = "voxtral-mini-transcribe-3-1";

const plugin: AsrPlugin = {
  manifest: {
    id: "mistral",
    name: "Mistral",
    description: {
      default: "File transcription with Voxtral Mini Transcribe 3.1.",
      "zh-CN": "使用 Voxtral Mini Transcribe 3.1 转写录音。",
      "zh-TW": "使用 Voxtral Mini Transcribe 3.1 轉寫錄音。",
      ja: "Voxtral Mini Transcribe 3.1 で録音を文字起こしします。",
      ar: "نسخ التسجيلات باستخدام Voxtral Mini Transcribe 3.1.",
    },
    icon: "https://brycewg.github.io/BiBi-Keyboard-Plugins/icons/mistral.webp",
    updateUrl: "https://brycewg.github.io/BiBi-Keyboard-Plugins/plugins/mistral.bibi-asr.js",
    version: "1.0.0",
    minApiVersion: 1,
    tags: ["online", "non_streaming"],
    capabilities: ["batch", "backup_candidate"],
    allowedDomains: ["api.mistral.ai"],
    batchAudioFormat: "wav_16k_mono",
    logRedaction: {
      sensitiveHeaders: ["authorization"],
      redactErrorBody: true,
    },
    configSchema: [
      {
        key: "apiKey",
        type: "secret",
        role: "credential",
        required: true,
        label: {
          default: "Mistral API Key",
          "zh-CN": "Mistral API 密钥",
          "zh-TW": "Mistral API 金鑰",
          ja: "Mistral API キー",
          ar: "مفتاح Mistral API",
        },
      },
      {
        key: "model",
        type: "select",
        role: "model",
        required: true,
        defaultValue: MODEL,
        options: [{ value: MODEL, label: MODEL }],
        label: {
          default: "Model",
          "zh-CN": "模型",
          "zh-TW": "模型",
          ja: "モデル",
          ar: "النموذج",
        },
      },
    ],
  },

  async recognize(audio: AudioHandle, ctx: AsrSessionContext): Promise<BatchRecognizeResult> {
    const apiKey = String(ctx.config.apiKey ?? "").trim();
    if (!apiKey) {
      return { error: { code: "MISSING_API_KEY", message: "Configure your Mistral API key." } };
    }

    const response = await host.http.request({
      url: "https://api.mistral.ai/v1/audio/transcriptions",
      method: "POST",
      headers: { Authorization: "Bearer " + apiKey },
      multipart: [
        { name: "model", value: MODEL },
        { name: "file", audioHandle: audio },
      ],
    });
    if (!response.ok) {
      return { error: { code: response.status, message: "HTTP " + response.status } };
    }

    let result: { text?: unknown } | null;
    try {
      result = response.json<{ text?: unknown }>();
    } catch {
      const message = "Mistral returned invalid JSON.";
      host.http.markBusinessError(response.requestId, "INVALID_JSON", message);
      return { error: { code: "INVALID_JSON", message } };
    }

    const text = result?.text;
    if (typeof text !== "string") {
      const message = "Mistral's response is missing transcription text.";
      host.http.markBusinessError(response.requestId, "INVALID_RESPONSE", message);
      return { error: { code: "INVALID_RESPONSE", message } };
    }
    return { text: text.trim() };
  },
};

export default plugin;
