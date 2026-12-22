import type {
  AsrPlugin,
  AsrSessionContext,
  AudioHandle,
  BatchRecognizeResult,
} from "../../sdk/plugin";

const ENDPOINT = "https://api.example.com/v1/audio/transcriptions";
const MODEL = "example-asr-1";

const plugin: AsrPlugin = {
  manifest: {
    id: "example_plugin",
    name: {
      default: "Example Batch ASR",
      "zh-CN": "示例批处理识别",
    },
    description: {
      default: "Template for a single-file batch ASR plugin.",
      "zh-CN": "单文件批处理 ASR 插件模板。",
    },
    version: "1.0.0",
    minApiVersion: 1,
    tags: ["online", "non_streaming"],
    capabilities: ["batch", "backup_candidate"],
    allowedDomains: ["api.example.com"],
    batchAudioFormat: "wav_16k_mono",
    logRedaction: {
      sensitiveHeaders: ["authorization"],
    },
    configSchema: [
      {
        key: "apiKey",
        type: "secret",
        role: "credential",
        required: true,
        label: { default: "API Key", "zh-CN": "API Key" },
      },
      {
        key: "model",
        type: "select",
        role: "model",
        required: true,
        defaultValue: MODEL,
        options: [{ value: MODEL, label: MODEL }],
        label: { default: "Model", "zh-CN": "模型" },
      },
    ],
  },

  async recognize(audio: AudioHandle, ctx: AsrSessionContext): Promise<BatchRecognizeResult> {
    const apiKey = String(ctx.config.apiKey ?? "").trim();
    if (!apiKey) {
      return {
        error: {
          code: "MISSING_API_KEY",
          message: "Please configure the API Key first",
          retryable: false,
        },
      };
    }

    const response = await host.http.request({
      url: ENDPOINT,
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      multipart: [
        { name: "model", value: MODEL },
        {
          name: "file",
          audioHandle: audio,
          fileName: "audio.wav",
          contentType: "audio/wav",
        },
      ],
      logModel: MODEL,
      logRequestStructure: "multipart fields=model, file",
    });

    if (!response.ok) {
      return {
        error: {
          code: response.status,
          message: `HTTP ${response.status}`,
          retryable: response.status === 429 || response.status >= 500,
        },
      };
    }

    const data = response.json<{ text?: string }>();
    return { text: String(data?.text ?? "").trim() };
  },
};

export default plugin;
