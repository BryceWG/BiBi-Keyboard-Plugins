import type {
  AsrPlugin,
  AsrSessionContext,
  AudioHandle,
  AudioSpecOverride,
  BatchRecognizeResult,
  HttpResponse,
  LocalizedText,
  SelectOption,
  StreamEmitter,
  StreamSession,
  WsClient,
} from "../../sdk/plugin";

const TENCENT_HOST = "asr.cloud.tencent.com";
const FLASH_PATH_PREFIX = "/asr/flash/v1/";
const LIVE_PATH_PREFIX = "/asr/v2/";
const CONTENT_TYPE_OCTET_STREAM = "application/octet-stream";
const LIVE_END_MESSAGE = '{"type": "end"}';
const DEFAULT_CATEGORY_ID = "standard_stream";
const DEFAULT_MODEL_ID = "16k_zh";
const VAD_CATEGORY_IDS = ["large_stream_2_0", "large_stream_1_0", "standard_stream"];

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

function readDirectText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function toInt(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^-?\d+$/.test(trimmed)) {
      const parsed = Number(trimmed);
      if (Number.isSafeInteger(parsed)) return parsed;
    }
  }
  return fallback;
}

// Labels mirror the existing five-language Tencent resources so migrated profiles keep the
// same wording in the generic plugin settings UI.
const LABEL_APP_ID = localized("AppId", "AppId", "AppId", "AppId", "AppId");
const LABEL_SECRET_ID = localized("SecretId", "SecretId", "SecretId", "SecretId", "SecretId");
const LABEL_SECRET_KEY = localized("SecretKey", "SecretKey", "SecretKey", "SecretKey", "SecretKey");
const LABEL_ENGINE_CATEGORY = localized(
  "Recognition engine",
  "识别引擎",
  "辨識引擎",
  "認識エンジン",
  "محرك التعرف",
);
const LABEL_ENGINE_LANGUAGE = localized(
  "Language",
  "识别语言",
  "辨識語言",
  "認識言語",
  "اللغة",
);
const LABEL_VAD_ENABLED = localized(
  "Auto sentence break",
  "自动断句",
  "自動斷句",
  "自動文分割",
  "تقسيم الجمل تلقائيًا",
);

const LABEL_CATEGORY_HY_STREAM = localized(
  "Hy ASR (Streaming)",
  "混元 Hy ASR（流式）",
  "混元 Hy ASR（串流）",
  "Hy ASR（ストリーミング）",
  "Hy ASR (بث مباشر)",
);
const LABEL_CATEGORY_LARGE_STREAM_2_0 = localized(
  "Large model streaming ASR 2.0",
  "大模型流式语音识别 2.0",
  "大模型串流語音辨識 2.0",
  "大規模モデル ストリーミング音声認識 2.0",
  "التعرف الصوتي المتدفق بالنموذج الكبير 2.0",
);
const LABEL_CATEGORY_LARGE_STREAM_1_0 = localized(
  "Large model streaming ASR 1.0",
  "大模型流式语音识别 1.0",
  "大模型串流語音辨識 1.0",
  "大規模モデル ストリーミング音声認識 1.0",
  "التعرف الصوتي المتدفق بالنموذج الكبير 1.0",
);
const LABEL_CATEGORY_STANDARD_STREAM = localized(
  "Standard streaming ASR",
  "普通流式语音识别",
  "一般串流語音辨識",
  "標準ストリーミング音声認識",
  "التعرف الصوتي المتدفق القياسي",
);
const LABEL_CATEGORY_LARGE_FILE = localized(
  "Large model file ASR (Flash)",
  "大模型录音文件识别极速版",
  "大模型錄音檔辨識極速版",
  "大規模モデル 音声ファイル認識（高速版）",
  "التعرف على ملفات الصوت بالنموذج الكبير (سريع)",
);
const LABEL_CATEGORY_STANDARD_FILE = localized(
  "Standard file ASR (Flash)",
  "普通录音文件识别极速版",
  "一般錄音檔辨識極速版",
  "標準音声ファイル認識（高速版）",
  "التعرف القياسي على ملفات الصوت (سريع)",
);

const LABEL_LANG_ZH_EN = localized(
  "Chinese & English",
  "中英语言",
  "中英語言",
  "中国語・英語",
  "الصينية والإنجليزية",
);
const LABEL_LANG_MULTI_LANG = localized(
  "Multilingual",
  "多语言",
  "多語言",
  "多言語",
  "متعدد اللغات",
);
const LABEL_LANG_ZH = localized(
  "Chinese (general)",
  "中文通用",
  "中文通用",
  "中国語（標準）",
  "الصينية (عامة)",
);
const LABEL_LANG_ZH_TW = localized(
  "Chinese (traditional)",
  "中文繁体",
  "中文繁體",
  "中国語（繁体字）",
  "الصينية (التقليدية)",
);
const LABEL_LANG_ZH_EDU = localized(
  "Chinese (education)",
  "中文教育",
  "中文教育",
  "中国語（教育）",
  "الصينية (تعليمية)",
);
const LABEL_LANG_ZH_MEDICAL = localized(
  "Chinese (medical)",
  "中文医疗",
  "中文醫療",
  "中国語（医療）",
  "الصينية (طبية)",
);
const LABEL_LANG_ZH_COURT = localized(
  "Chinese (court)",
  "中文法庭",
  "中文法庭",
  "中国語（法廷）",
  "الصينية (محاكم)",
);
const LABEL_LANG_ZH_PY = localized(
  "Chinese-English-Cantonese",
  "中英粤混合",
  "中英粵混合",
  "中英粤混在",
  "مختلط صيني-إنجليزي-كانتوني",
);
const LABEL_LANG_YUE = localized("Cantonese", "粤语", "粵語", "広東語", "الكانتونية");
const LABEL_LANG_EN = localized(
  "English (general)",
  "英语通用",
  "英文通用",
  "英語（標準）",
  "الإنجليزية (عامة)",
);
const LABEL_LANG_EN_GAME = localized(
  "English (gaming)",
  "英语游戏",
  "英文遊戲",
  "英語（ゲーム）",
  "الإنجليزية (ألعاب)",
);
const LABEL_LANG_EN_EDU = localized(
  "English (education)",
  "英语教育",
  "英文教育",
  "英語（教育）",
  "الإنجليزية (تعليمية)",
);
const LABEL_LANG_KO = localized("Korean", "韩语", "韓語", "韓国語", "الكورية");
const LABEL_LANG_JA = localized("Japanese", "日语", "日語", "日本語", "اليابانية");
const LABEL_LANG_TH = localized("Thai", "泰语", "泰語", "タイ語", "التايلاندية");
const LABEL_LANG_ID = localized("Indonesian", "印尼语", "印尼語", "インドネシア語", "الإندونيسية");
const LABEL_LANG_VI = localized("Vietnamese", "越南语", "越南語", "ベトナム語", "الفيتنامية");
const LABEL_LANG_MS = localized("Malay", "马来语", "馬來語", "マレー語", "الماليزية");
const LABEL_LANG_FIL = localized("Filipino", "菲律宾语", "菲律賓語", "フィリピン語", "الفلبينية");
const LABEL_LANG_PT = localized("Portuguese", "葡萄牙语", "葡萄牙語", "ポルトガル語", "البرتغالية");
const LABEL_LANG_TR = localized("Turkish", "土耳其语", "土耳其語", "トルコ語", "التركية");
const LABEL_LANG_AR = localized("Arabic", "阿拉伯语", "阿拉伯語", "アラビア語", "العربية");
const LABEL_LANG_ES = localized("Spanish", "西班牙语", "西班牙語", "スペイン語", "الإسبانية");
const LABEL_LANG_HI = localized("Hindi", "印地语", "印地語", "ヒンディー語", "الهندية");
const LABEL_LANG_FR = localized("French", "法语", "法語", "フランス語", "الفرنسية");
const LABEL_LANG_DE = localized("German", "德语", "德語", "ドイツ語", "الألمانية");

interface CatalogModel {
  id: string;
  label: LocalizedText;
}

interface CatalogCategory {
  id: string;
  label: LocalizedText;
  streaming: boolean;
  supportsServerVad: boolean;
  models: CatalogModel[];
}

const CATEGORIES: CatalogCategory[] = [
  {
    id: "hy_stream",
    label: LABEL_CATEGORY_HY_STREAM,
    streaming: true,
    supportsServerVad: false,
    models: [{ id: "Hy-ASR", label: LABEL_CATEGORY_HY_STREAM }],
  },
  {
    id: "large_stream_2_0",
    label: LABEL_CATEGORY_LARGE_STREAM_2_0,
    streaming: true,
    supportsServerVad: true,
    models: [{ id: "16k_zh_en_2.0", label: LABEL_LANG_ZH_EN }],
  },
  {
    id: "large_stream_1_0",
    label: LABEL_CATEGORY_LARGE_STREAM_1_0,
    streaming: true,
    supportsServerVad: true,
    models: [
      { id: "16k_zh_en", label: LABEL_LANG_ZH_EN },
      { id: "16k_multi_lang", label: LABEL_LANG_MULTI_LANG },
      { id: "16k_en_large", label: LABEL_LANG_EN },
    ],
  },
  {
    id: "standard_stream",
    label: LABEL_CATEGORY_STANDARD_STREAM,
    streaming: true,
    supportsServerVad: true,
    models: [
      { id: "16k_zh", label: LABEL_LANG_ZH },
      { id: "16k_zh-TW", label: LABEL_LANG_ZH_TW },
      { id: "16k_zh_edu", label: LABEL_LANG_ZH_EDU },
      { id: "16k_zh_medical", label: LABEL_LANG_ZH_MEDICAL },
      { id: "16k_zh_court", label: LABEL_LANG_ZH_COURT },
      { id: "16k_yue", label: LABEL_LANG_YUE },
      { id: "16k_en", label: LABEL_LANG_EN },
      { id: "16k_en_game", label: LABEL_LANG_EN_GAME },
      { id: "16k_en_edu", label: LABEL_LANG_EN_EDU },
      { id: "16k_ko", label: LABEL_LANG_KO },
      { id: "16k_ja", label: LABEL_LANG_JA },
      { id: "16k_th", label: LABEL_LANG_TH },
      { id: "16k_id", label: LABEL_LANG_ID },
      { id: "16k_vi", label: LABEL_LANG_VI },
      { id: "16k_ms", label: LABEL_LANG_MS },
      { id: "16k_fil", label: LABEL_LANG_FIL },
      { id: "16k_pt", label: LABEL_LANG_PT },
      { id: "16k_tr", label: LABEL_LANG_TR },
      { id: "16k_ar", label: LABEL_LANG_AR },
      { id: "16k_es", label: LABEL_LANG_ES },
      { id: "16k_hi", label: LABEL_LANG_HI },
      { id: "16k_fr", label: LABEL_LANG_FR },
      { id: "16k_de", label: LABEL_LANG_DE },
    ],
  },
  {
    id: "large_file",
    label: LABEL_CATEGORY_LARGE_FILE,
    streaming: false,
    supportsServerVad: false,
    models: [
      { id: "16k_zh_en", label: LABEL_LANG_ZH_EN },
      { id: "16k_multi_lang", label: LABEL_LANG_MULTI_LANG },
    ],
  },
  {
    id: "standard_file",
    label: LABEL_CATEGORY_STANDARD_FILE,
    streaming: false,
    supportsServerVad: false,
    models: [
      { id: "16k_zh", label: LABEL_LANG_ZH },
      { id: "16k_zh-PY", label: LABEL_LANG_ZH_PY },
      { id: "16k_yue", label: LABEL_LANG_YUE },
      { id: "16k_en", label: LABEL_LANG_EN },
      { id: "16k_ja", label: LABEL_LANG_JA },
      { id: "16k_ko", label: LABEL_LANG_KO },
      { id: "16k_vi", label: LABEL_LANG_VI },
      { id: "16k_ms", label: LABEL_LANG_MS },
      { id: "16k_id", label: LABEL_LANG_ID },
      { id: "16k_fil", label: LABEL_LANG_FIL },
      { id: "16k_th", label: LABEL_LANG_TH },
      { id: "16k_pt", label: LABEL_LANG_PT },
      { id: "16k_tr", label: LABEL_LANG_TR },
      { id: "16k_ar", label: LABEL_LANG_AR },
      { id: "16k_es", label: LABEL_LANG_ES },
      { id: "16k_hi", label: LABEL_LANG_HI },
      { id: "16k_fr", label: LABEL_LANG_FR },
      { id: "16k_de", label: LABEL_LANG_DE },
    ],
  },
];

const CATEGORY_OPTIONS: SelectOption[] = CATEGORIES.map((category) => ({
  value: category.id,
  label: category.label,
}));

function buildModelOptions(): SelectOption[] {
  const options: SelectOption[] = [];
  const seen = new Set<string>();
  for (const category of CATEGORIES) {
    for (const model of category.models) {
      if (seen.has(model.id)) continue;
      seen.add(model.id);
      options.push({ value: model.id, label: model.label });
    }
  }
  return options;
}

const MODEL_OPTIONS: SelectOption[] = buildModelOptions();

function findCategory(categoryId: string): CatalogCategory | null {
  return CATEGORIES.find((category) => category.id === categoryId) ?? null;
}

function defaultCategory(): CatalogCategory {
  const category = findCategory(DEFAULT_CATEGORY_ID) ?? CATEGORIES[0];
  if (!category) throw new Error("Tencent ASR category catalog is empty");
  return category;
}

function defaultModelFor(category: CatalogCategory): CatalogModel {
  const preferred = category.models.find((model) => model.id === DEFAULT_MODEL_ID);
  if (preferred) return preferred;
  const first = category.models[0];
  if (!first) throw new Error("Tencent ASR model catalog is empty");
  return first;
}

interface Selection {
  category: CatalogCategory;
  model: CatalogModel;
}

function resolveSelection(config: Record<string, unknown>): Selection {
  const categoryId = readDirectText(config.engineCategory);
  const wantedModel = readDirectText(config.engineType).trim();
  if (wantedModel === "Hy-ASR-3.0-preview") {
    const hy = findCategory("hy_stream") ?? defaultCategory();
    return { category: hy, model: defaultModelFor(hy) };
  }
  const category = findCategory(categoryId);
  if (category) {
    const model = category.models.find((candidate) => candidate.id === wantedModel) ?? defaultModelFor(category);
    return { category, model };
  }
  if (wantedModel.length > 0) {
    for (const candidate of CATEGORIES) {
      const found = candidate.models.find((model) => model.id === wantedModel);
      if (found) return { category: candidate, model: found };
    }
  }
  const fallbackCategory = defaultCategory();
  return { category: fallbackCategory, model: defaultModelFor(fallbackCategory) };
}

interface Credentials {
  appId: string;
  secretId: string;
  secretKey: string;
}

function resolveCredentials(config: Record<string, unknown>): Credentials | null {
  const appId = readDirectText(config.appId).trim();
  const secretId = readDirectText(config.secretId).trim();
  const secretKey = readDirectText(config.secretKey).trim();
  if (appId.length === 0 || secretId.length === 0 || secretKey.length === 0) return null;
  return { appId, secretId, secretKey };
}

function urlEncode(value: string): string {
  const bytes = host.codec.utf8Encode(value);
  let out = "";
  for (const byte of bytes) {
    if (
      (byte >= 0x30 && byte <= 0x39) ||
      (byte >= 0x41 && byte <= 0x5a) ||
      (byte >= 0x61 && byte <= 0x7a) ||
      byte === 0x2d ||
      byte === 0x2e ||
      byte === 0x5f ||
      byte === 0x2a
    ) {
      out += String.fromCharCode(byte);
    } else if (byte === 0x20) {
      out += "+";
    } else {
      out += `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
    }
  }
  return out;
}

function buildSortedQuery(params: Record<string, string>): string {
  return Object.keys(params)
    .sort()
    .map((key) => `${key}=${urlEncode(params[key] ?? "")}`)
    .join("&");
}

function hmacSha1Base64(secretKey: string, plainText: string): string {
  return host.crypto.base64Encode(host.crypto.hmacSha1(secretKey, plainText));
}

function sanitizeText(raw: string, values: string[]): string {
  let out = raw;
  for (const value of values) {
    if (value.length === 0) continue;
    out = out.split(value).join("***");
  }
  out = out.replace(
    /\b(authorization)\b\s*[:=]\s*(?:(?:bearer|basic)\s+)?(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi,
    "$1=***",
  );
  out = out.replace(
    /\b(appid|signature|secretid|secret_key|secretkey)\b\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;&}]+)/gi,
    "$1=***",
  );
  return out.slice(0, 200);
}

function buildFlashRequest(
  creds: Credentials,
  engineType: string,
  timestampSeconds: number,
): { url: string; authorization: string } {
  const query = buildSortedQuery({
    engine_type: engineType,
    secretid: creds.secretId,
    timestamp: String(timestampSeconds),
    voice_format: "wav",
  });
  const path = `${FLASH_PATH_PREFIX}${creds.appId}`;
  const signaturePlain = `POST${TENCENT_HOST}${path}?${query}`;
  const authorization = hmacSha1Base64(creds.secretKey, signaturePlain);
  return {
    url: `https://${TENCENT_HOST}${path}?${query}`,
    authorization,
  };
}

function buildLiveWsUrl(
  selection: Selection,
  creds: Credentials,
  vadEnabled: boolean,
  nowMs: number,
): string {
  const timestamp = Math.floor(nowMs / 1000);
  const expired = timestamp + 86400;
  const nonce = 1000000 + Math.floor(Math.random() * 9000000);
  const voiceId = host.crypto.uuid().replace(/-/g, "").toLowerCase();
  const needvad = selection.category.supportsServerVad && vadEnabled ? 1 : 0;
  const query = buildSortedQuery({
    engine_model_type: selection.model.id,
    expired: String(expired),
    needvad: String(needvad),
    nonce: String(nonce),
    secretid: creds.secretId,
    timestamp: String(timestamp),
    voice_format: "1",
    voice_id: voiceId,
  });
  const path = `${LIVE_PATH_PREFIX}${creds.appId}`;
  const signaturePlain = `${TENCENT_HOST}${path}?${query}`;
  const signature = hmacSha1Base64(creds.secretKey, signaturePlain);
  return `wss://${TENCENT_HOST}${path}?${query}&signature=${urlEncode(signature)}`;
}

interface ApiErrorInfo {
  code: string | number;
  message: string;
}

function extractApiError(body: string): ApiErrorInfo | null {
  if (body.trim().length === 0) return null;
  try {
    const parsed: unknown = JSON.parse(body);
    if (!isRecord(parsed)) return null;
    const code = toInt(parsed.code, 0);
    if (code === 0) {
      const response = isRecord(parsed.Response) ? parsed.Response : null;
      const error = response !== null && isRecord(response.Error) ? response.Error : null;
      if (error === null) return null;
      const errCode = readDirectText(error.Code).trim();
      const errMessage = readDirectText(error.Message).trim();
      const parts = [errCode, errMessage].filter((part) => part.length > 0);
      if (parts.length === 0) return null;
      return { code: errCode.length > 0 ? errCode : "business_error", message: parts.join(": ") };
    }
    const message = readDirectText(parsed.message).trim();
    const parts = [String(code), message].filter((part) => part.length > 0);
    return { code, message: parts.join(": ") };
  } catch (_) {
    return null;
  }
}

function parseFlashResult(body: string): string | null {
  try {
    const parsed: unknown = JSON.parse(body);
    if (!isRecord(parsed)) return null;
    const results = parsed.flash_result;
    if (!Array.isArray(results) || results.length === 0) return null;
    const first = results[0];
    if (!isRecord(first)) return null;
    const text = readDirectText(first.text).trim();
    return text.length > 0 ? text : null;
  } catch (_) {
    return null;
  }
}

const plugin: AsrPlugin = {
  manifest: {
    id: "tencent",
    name: localized("Tencent Cloud ASR", "腾讯云 ASR", "騰訊雲 ASR", "Tencent Cloud ASR", "Tencent Cloud ASR"),
    description: localized(
      "Tencent Cloud ASR (Flash file recognition and realtime WebSocket streaming).",
      "腾讯云 ASR（录音文件识别极速版与实时 WebSocket 流式）。",
      "騰訊雲 ASR（錄音檔辨識極速版與即時 WebSocket 串流）。",
      "Tencent Cloud ASR（音声ファイル認識高速版とリアルタイム WebSocket ストリーミング）。",
      "Tencent Cloud ASR (التعرف على الملفات الصوتية السريع وبث WebSocket الفوري).",
    ),
    version: "1.0.0",
    minApiVersion: 1,
    tags: ["online", "streaming", "non_streaming", "accurate"],
    capabilities: ["batch", "streaming", "backup_candidate"],
    allowedDomains: [TENCENT_HOST],
    batchAudioFormat: "wav_16k_mono",
    streamSampleRate: 16000,
    streamFrameMs: 200,
    logRedaction: {
      redactPath: true,
      sensitiveHeaders: ["authorization"],
    },
    configSchema: [
      {
        key: "appId",
        type: "text",
        role: "credential",
        required: true,
        defaultValue: "",
        label: LABEL_APP_ID,
      },
      {
        key: "secretId",
        type: "text",
        role: "credential",
        required: true,
        defaultValue: "",
        label: LABEL_SECRET_ID,
      },
      {
        key: "secretKey",
        type: "secret",
        role: "credential",
        required: true,
        defaultValue: "",
        label: LABEL_SECRET_KEY,
      },
      {
        key: "engineCategory",
        type: "select",
        role: "runtime_option",
        required: true,
        defaultValue: DEFAULT_CATEGORY_ID,
        options: CATEGORY_OPTIONS,
        label: LABEL_ENGINE_CATEGORY,
      },
      {
        key: "engineType",
        type: "select",
        role: "model",
        required: true,
        defaultValue: DEFAULT_MODEL_ID,
        options: MODEL_OPTIONS,
        label: LABEL_ENGINE_LANGUAGE,
      },
      {
        key: "vadEnabled",
        type: "switch",
        role: "runtime_option",
        defaultValue: false,
        visibleWhen: { field: "engineCategory", in: VAD_CATEGORY_IDS },
        label: LABEL_VAD_ENABLED,
        explainer: {
          offDesc: localized(
            "Server does not split on silence. Audio exceeding 60s is force-split.",
            "服务端不按静音断句，超过60秒会被强制切分。",
            "伺服器不依靜音斷句，超過60秒會被強制切分。",
            "サーバーは無音で分割しません。60秒を超える音声は強制的に分割されます。",
            "لا يقسّم الخادم عند الصمت. يتم تقسيم الصوت الأطول من 60 ثانية قسريًا.",
          ),
          onDesc: localized(
            "Server splits on silence. Each pause triggers a sentence break.",
            "服务端检测到静音时自动断句，一句话结束即切分。",
            "伺服器偵測到靜音時自動斷句，一句話結束即切分。",
            "サーバーが無音を検出すると自動で文を分割します。",
            "يقسّم الخادم عند اكتشاف الصمت، فتنتهي الجملة عند كل توقف.",
          ),
        },
      },
    ],
  },

  resolveMode(ctx: AsrSessionContext): "batch" | "streaming" {
    return resolveSelection(ctx.config).category.streaming ? "streaming" : "batch";
  },

  resolveAudioSpec(_ctx: AsrSessionContext): AudioSpecOverride {
    return {
      batchFormat: "wav_16k_mono",
      streamSampleRate: 16000,
    };
  },

  async recognize(audio: AudioHandle, ctx: AsrSessionContext): Promise<BatchRecognizeResult> {
    const creds = resolveCredentials(ctx.config);
    if (creds === null) {
      return {
        error: {
          code: "MISSING_CREDENTIALS",
          message: "Tencent Cloud AppId, SecretId, or SecretKey is not set",
          retryable: false,
        },
      };
    }
    const selection = resolveSelection(ctx.config);
    const engineType = selection.model.id;
    const timestampSeconds = Math.floor(Date.now() / 1000);
    let requestInfo: { url: string; authorization: string };
    try {
      requestInfo = buildFlashRequest(creds, engineType, timestampSeconds);
    } catch (_) {
      return {
        error: {
          code: "INVALID_REQUEST",
          message: "Failed to sign Tencent Cloud request",
          retryable: false,
        },
      };
    }
    let response: HttpResponse;
    try {
      response = await host.http.request({
        url: requestInfo.url,
        method: "POST",
        headers: {
          Authorization: requestInfo.authorization,
          "Content-Type": CONTENT_TYPE_OCTET_STREAM,
        },
        rawAudioHandle: audio,
        logModel: engineType,
        logRequestStructure: "POST asr/flash/v1 binary wav body, query=engine_type,voice_format,timestamp,secretid",
      });
    } catch (_) {
      return {
        error: {
          code: "NETWORK_ERROR",
          message: "Network request failed",
          retryable: true,
        },
      };
    }
    const secrets = [creds.appId, creds.secretId, creds.secretKey];
    if (!response.ok) {
      const apiError = extractApiError(response.text);
      const detail = apiError !== null
        ? sanitizeText(apiError.message, secrets)
        : sanitizeText(response.text, secrets).trim();
      const reason = detail.length > 0
        ? `HTTP ${response.status}: ${detail}`
        : `HTTP ${response.status}`;
      return {
        error: {
          code: response.status,
          message: `Request failed: ${reason}`,
          retryable: response.status === 429 || response.status >= 500,
        },
      };
    }
    const apiError = extractApiError(response.text);
    if (apiError !== null) {
      try {
        host.http.markBusinessError(response.requestId, apiError.code, "Tencent API error");
      } catch (_) {
        // API Log business-error marking is best effort.
      }
      return {
        error: {
          code: apiError.code,
          message: `Recognition failed: ${sanitizeText(apiError.message, secrets)}`,
          retryable: false,
        },
      };
    }
    const text = parseFlashResult(response.text);
    return { text: text ?? "" };
  },

  createStreamSession(ctx: AsrSessionContext, emitter: StreamEmitter): StreamSession {
    const creds = resolveCredentials(ctx.config);
    const selection = resolveSelection(ctx.config);
    const vadEnabled = ctx.config.vadEnabled === true;

    let ws: WsClient | null = null;
    let connecting = false;
    let terminal = false;
    let canceled = false;
    let finishing = false;
    let endSent = false;
    let finalDelivered = false;
    let finishResolver: (() => void) | null = null;
    let finishPromise: Promise<void> | null = null;
    let accumulatedText = "";
    let inboundFrames = 0;
    let inboundTextChars = 0;
    const inboundKeys = new Set<string>();
    const errorSecrets = creds === null ? [] : [creds.secretId, creds.secretKey, creds.appId];

    function settleFinish(): void {
      const resolve = finishResolver;
      finishResolver = null;
      if (resolve) resolve();
    }

    function emitFinalOnce(text: string): void {
      if (terminal || canceled) return;
      terminal = true;
      try {
        emitter.emitFinal(text);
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
      const current = ws;
      ws = null;
      if (!current) return;
      try {
        current.close(code, reason.slice(0, 120));
      } catch (_) {
        // The host may have already closed the socket; terminal state is settled separately.
      }
    }

    function finishSuccess(text: string): void {
      if (terminal || canceled) return;
      finalDelivered = true;
      emitFinalOnce(text);
      closeClient(1000, "client close");
    }

    function finishFailure(message: string, code: string | number, closeReason: string): void {
      if (terminal || canceled) return;
      emitErrorOnce(message, code);
      closeClient(1000, closeReason);
    }

    function buildInboundSummary(obj: Record<string, unknown>, code: number, isFinal: boolean): string {
      inboundFrames += 1;
      const result = isRecord(obj.result) ? obj.result : null;
      const sliceType = result !== null ? toInt(result.slice_type, -1) : -1;
      const voiceText = result !== null ? readDirectText(result.voice_text_str) : "";
      inboundTextChars += voiceText.length;
      for (const key of Object.keys(obj)) inboundKeys.add(key);
      let summary = `frames=${inboundFrames}; code=${code}; final=${isFinal ? 1 : 0}`;
      if (sliceType >= 0) summary += `; slice=${sliceType}`;
      summary += `; chars=${inboundTextChars}`;
      if (result !== null) {
        const resultKeys = Object.keys(result).sort().join(",");
        if (resultKeys.length > 0) summary += `; result_keys=${resultKeys}`;
      }
      summary += `; seen_keys=${Array.from(inboundKeys).sort().join(",")}`;
      return summary;
    }

    function handleSliceMessage(obj: Record<string, unknown>): void {
      const result = isRecord(obj.result) ? obj.result : null;
      if (result === null) return;
      const voiceText = readDirectText(result.voice_text_str);
      const sliceType = toInt(result.slice_type, -1);
      if (sliceType === 0) return;
      if (sliceType === 1) {
        if (voiceText.length > 0) emitPartial(accumulatedText + voiceText);
        return;
      }
      if (sliceType === 2 && voiceText.length > 0) {
        accumulatedText += voiceText;
        emitPartial(accumulatedText);
      }
    }

    function noteParseError(): void {
      const current = ws;
      if (current === null) return;
      try {
        current.noteResponse("parse_error");
      } catch (_) {
        // API Log summary is best effort.
      }
    }

    function handleTextMessage(text: string): void {
      if (terminal || canceled) return;
      let parsedValue: unknown;
      try {
        parsedValue = JSON.parse(text);
      } catch (_) {
        noteParseError();
        return;
      }
      if (!isRecord(parsedValue)) {
        noteParseError();
        return;
      }
      const parsed = parsedValue;
      const code = toInt(parsed.code, 0);
      const isFinal = toInt(parsed.final, 0) === 1;
      const current = ws;
      if (current !== null) {
        try {
          current.noteResponse(buildInboundSummary(parsed, code, isFinal));
        } catch (_) {
          // API Log summary is best effort.
        }
      }
      if (code !== 0) {
        const rawMessage = readDirectText(parsed.message);
        const safeMessage = sanitizeText(rawMessage.length > 0 ? rawMessage : "Unknown error", errorSecrets);
        finishFailure(`ASR Error: Tencent stream error ${code}: ${safeMessage}`, code, "server_error");
        return;
      }
      handleSliceMessage(parsed);
      if (isFinal) {
        const result = isRecord(parsed.result) ? parsed.result : null;
        const finalText = result !== null ? readDirectText(result.voice_text_str) : "";
        if (finalText.trim().length > 0) accumulatedText = finalText;
        if (!finalDelivered) {
          finishSuccess(accumulatedText);
        }
      }
    }

    function handleSocketError(_message: string): void {
      if (terminal || canceled) return;
      if (accumulatedText.length > 0) {
        finishSuccess(accumulatedText);
      } else {
        finishFailure("WebSocket connection failed", "WEBSOCKET_CONNECT_FAILED", "ws_error");
      }
    }

    function handleSocketClose(_code: number, _reason: string): void {
      if (terminal || canceled) return;
      ws = null;
      if (accumulatedText.length > 0) {
        finishSuccess(accumulatedText);
      } else {
        finishSuccess("");
      }
    }

    function sendEnd(): void {
      if (endSent || terminal || canceled) return;
      const current = ws;
      if (!current) {
        if (!connecting) finishSuccess(accumulatedText);
        return;
      }
      endSent = true;
      try {
        current.sendText(LIVE_END_MESSAGE);
      } catch (_) {
        finishFailure("WebSocket connection failed", "WEBSOCKET_CONNECT_FAILED", "send_failed");
      }
    }

    return {
      async start(): Promise<void> {
        if (terminal || canceled) return;
        if (creds === null) {
          emitErrorOnce("Tencent Cloud AppId, SecretId, or SecretKey is not set", "MISSING_CREDENTIALS");
          return;
        }
        let liveUrl: string;
        try {
          liveUrl = buildLiveWsUrl(selection, creds, vadEnabled, Date.now());
        } catch (_) {
          emitErrorOnce("Failed to sign Tencent Cloud WebSocket URL", "INVALID_URL");
          return;
        }
        let client: WsClient;
        connecting = true;
        try {
          client = await host.ws.connect({
            url: liveUrl,
            audioTransport: { type: "raw_binary" },
            deferAudioUntilReady: true,
            logModel: selection.model.id,
            onTextMessage: (text) => handleTextMessage(text),
            onClose: (code, reason) => handleSocketClose(code, reason),
            onError: (message) => handleSocketError(message),
          });
        } catch (_) {
          connecting = false;
          emitErrorOnce("WebSocket connection failed", "WEBSOCKET_CONNECT_FAILED");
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
        try {
          client.setAudioReady(true);
        } catch (_) {
          finishFailure("WebSocket connection failed", "WEBSOCKET_CONNECT_FAILED", "config_error");
          return;
        }
        if (finishing) sendEnd();
      },

      finish(): Promise<void> {
        if (terminal || canceled) return Promise.resolve();
        if (finishPromise) return finishPromise;
        finishing = true;
        finishPromise = new Promise<void>((resolve) => {
          finishResolver = resolve;
        });
        if (ws !== null) {
          sendEnd();
        } else if (!connecting) {
          finishSuccess(accumulatedText);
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
  },
};

export default plugin;
