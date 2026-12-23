import type { LocalSherpaPlugin, LocalizedText } from "../../sdk/plugin";

function l(
  en: string,
  zhCN: string,
  zhTW: string,
  ja: string,
  ar: string,
): LocalizedText {
  return { default: en, "zh-CN": zhCN, "zh-TW": zhTW, ja, ar };
}

const KEEP_ALIVE_OPTIONS = [
  {
    value: "0",
    label: l(
      "No keep-alive (unload after recognition)",
      "不保留（识别后立即卸载）",
      "不保留（識別後立即卸載）",
      "保持しない（認識後にアンロード）",
      "بدون إبقاء (إلغاء التحميل بعد التعرّف)",
    ),
  },
  {
    value: "5",
    label: l("5 minutes", "5 分钟", "5 分鐘", "5 分", "5 دقائق"),
  },
  {
    value: "15",
    label: l("15 minutes", "15 分钟", "15 分鐘", "15 分", "15 دقيقة"),
  },
  {
    value: "30",
    label: l("30 minutes", "30 分钟", "30 分鐘", "30 分", "30 دقيقة"),
  },
  {
    value: "-1",
    label: l(
      "Always keep (until parameters change)",
      "始终保持（直到参数变更）",
      "始終保持（直到參數變更）",
      "常に保持（パラメータ変更まで）",
      "إبقاء دائماً (حتى تتغيّر المعلمات)",
    ),
  },
];

const LANGUAGE_OPTIONS = [
  {
    value: "auto",
    label: l(
      "Auto detect",
      "自动检测",
      "自動偵測",
      "自動検出",
      "كشف تلقائي",
    ),
  },
  {
    value: "zh",
    label: l("Chinese", "中文", "中文", "中国語", "الصينية"),
  },
  {
    value: "en",
    label: l("English", "英语", "英語", "英語", "الإنجليزية"),
  },
  {
    value: "ar",
    label: l("Arabic", "阿拉伯语", "阿拉伯語", "アラビア語", "العربية"),
  },
  {
    value: "ja",
    label: l("Japanese", "日语", "日語", "日本語", "اليابانية"),
  },
  {
    value: "ko",
    label: l("Korean", "韩语", "韓語", "韓国語", "الكورية"),
  },
  {
    value: "de",
    label: l("German", "德语", "德語", "ドイツ語", "الألمانية"),
  },
  {
    value: "fr",
    label: l("French", "法语", "法語", "フランス語", "الفرنسية"),
  },
  {
    value: "it",
    label: l("Italian", "意大利语", "義大利語", "イタリア語", "الإيطالية"),
  },
  {
    value: "es",
    label: l("Spanish", "西班牙语", "西班牙語", "スペイン語", "الإسبانية"),
  },
  {
    value: "pt",
    label: l("Portuguese", "葡萄牙语", "葡萄牙語", "ポルトガル語", "البرتغالية"),
  },
  {
    value: "el",
    label: l("Greek", "希腊语", "希臘語", "ギリシャ語", "اليونانية"),
  },
  {
    value: "nl",
    label: l("Dutch", "荷兰语", "荷蘭語", "オランダ語", "الهولندية"),
  },
  {
    value: "pl",
    label: l("Polish", "波兰语", "波蘭語", "ポーランド語", "البولندية"),
  },
  {
    value: "vi",
    label: l("Vietnamese", "越南语", "越南語", "ベトナム語", "الفيتنامية"),
  },
];

const plugin: LocalSherpaPlugin = {
  manifest: {
    id: "cohere_nano",
    runtime: "local_sherpa",
    name: l(
      "Cohere Transcribe 2.0 Nano",
      "Cohere Transcribe 2.0 Nano",
      "Cohere Transcribe 2.0 Nano",
      "Cohere Transcribe 2.0 Nano",
      "Cohere Transcribe 2.0 Nano",
    ),
    description: l(
      "Offline multilingual transcription powered by Cohere Transcribe 2.0 Nano (14 languages with auto detection).",
      "基于 Cohere Transcribe 2.0 Nano 的离线多语种语音转写，支持 14 种语言与自动语言检测。",
      "基於 Cohere Transcribe 2.0 Nano 的離線多語種語音轉寫，支援 14 種語言與自動語言偵測。",
      "Cohere Transcribe 2.0 Nano によるオフライン多言語音声認識（14 言語対応・自動言語検出）。",
      "نسخ متعدد اللغات دون اتصال عبر Cohere Transcribe 2.0 Nano (14 لغة مع كشف تلقائي للغة).",
    ),
    author: "BiBi-Keyboard",
    icon: "https://cdn.jsdelivr.net/npm/@lobehub/icons-static-webp@2.11.0/light/cohere-color.webp",
    updateUrl: "https://brycewg.github.io/BiBi-Keyboard-Plugins/plugins/cohere_nano.bibi-asr.js",
    version: "1.0.0",
    minApiVersion: 1,
    tags: ["local"],
    capabilities: ["batch", "local", "backup_candidate"],
    allowedDomains: [],
    localSherpa: {
      family: "offline_cohere_transcribe",
      familyConfigClass: "com.k2fsa.sherpa.onnx.OfflineCohereTranscribeModelConfig",
      modelConfigProperty: ["cohereTranscribe", "cohere_transcribe"],
      storageRoot: "cohere_nano",
      variantConfigKey: "variant",
      supportsPseudoStreaming: false,
      supportsZipImport: true,
      runtimeConfigKeys: {
        numThreads: "numThreads",
        keepAliveMinutes: "keepAliveMinutes",
        preloadEnabled: "preloadEnabled",
      },
      bindings: [
        {
          target: "family",
          fields: ["encoder"],
          source: { kind: "file", slot: "encoder" },
        },
        {
          target: "family",
          fields: ["decoder"],
          source: { kind: "file", slot: "decoder" },
        },
        {
          target: "family",
          fields: ["language"],
          source: { kind: "config", key: "language" },
        },
        {
          target: "model",
          fields: ["tokens"],
          source: { kind: "file", slot: "tokens" },
        },
        {
          target: "model",
          fields: ["numThreads", "num_threads"],
          source: { kind: "config", key: "numThreads" },
          cast: "int",
        },
        {
          target: "model",
          fields: ["provider"],
          source: { kind: "const", value: "cpu" },
        },
        {
          target: "model",
          fields: ["debug"],
          source: { kind: "const", value: false },
        },
      ],
      variants: [
        {
          id: "nano-int8",
          label: l(
            "Nano (INT8) · ~911 MB",
            "Nano 量化版（INT8，约 911 MB）",
            "Nano 量化版（INT8，約 911 MB）",
            "Nano（INT8・約 911 MB）",
            "Nano (INT8، حوالي 911 MB)",
          ),
          subDir: "nano-int8",
          downloadUrl:
            "https://github.com/BryceWG/BiBi-Keyboard/releases/download/models/sherpa-onnx-cohere-transcribe-2.0-nano-int8.zip",
          estimatedSizeMb: 911,
          files: [
            {
              slot: "tokens",
              fileName: "tokens.txt",
              sizeBytes: 207432,
              sha256: "21ab6cd6f8e45f78021764f2e904e66434ff3a82508463a7f0a218eada320899",
            },
            {
              slot: "encoder",
              fileName: "cohere-encoder.int8.onnx",
              sizeBytes: 754558826,
              sha256: "7625f9d004119645e2060e4838ac89eeece62b7908d69b210a4d33af56723104",
            },
            {
              slot: "decoder",
              fileName: "cohere-decoder.int8.onnx",
              sizeBytes: 199935724,
              sha256: "2cf352c3c11f894d5bee528a5adbaa66751dd541655996085e3fb0d7a52ed706",
            },
          ],
        },
        {
          id: "nano-full",
          label: l(
            "Nano (FP32) · ~1.75 GB",
            "Nano 完整版（FP32，约 1.75 GB）",
            "Nano 完整版（FP32，約 1.75 GB）",
            "Nano（FP32・約 1.75 GB）",
            "Nano (FP32، حوالي 1.75 GB)",
          ),
          subDir: "nano-full",
          downloadUrl:
            "https://github.com/BryceWG/BiBi-Keyboard/releases/download/models/sherpa-onnx-cohere-transcribe-2.0-nano.zip",
          estimatedSizeMb: 1753,
          files: [
            {
              slot: "tokens",
              fileName: "tokens.txt",
              sizeBytes: 207432,
              sha256: "21ab6cd6f8e45f78021764f2e904e66434ff3a82508463a7f0a218eada320899",
            },
            {
              slot: "encoder",
              fileName: "cohere-encoder.onnx",
              sizeBytes: 1468803211,
              sha256: "502ab942478e833bffc3fdc688dc9adb5c214fd949f9e0b1b1ce1f4e2aa49f00",
            },
            {
              slot: "decoder",
              fileName: "cohere-decoder.onnx",
              sizeBytes: 369390840,
              sha256: "0424fe863d9051ed4c9d6e64f1aead350c2950bc870fe09d518da2eb9f18c8d1",
            },
          ],
        },
      ],
      missingModelMessage: l(
        "Cohere Transcribe 2.0 Nano model files are missing. Download or import them in settings.",
        "缺少 Cohere Transcribe 2.0 Nano 模型文件，请稍后在设置中配置或下载。",
        "缺少 Cohere Transcribe 2.0 Nano 模型檔案，請稍後在設定中設定或下載。",
        "Cohere Transcribe 2.0 Nano モデルファイルが見つかりません。設定でダウンロードまたはインポートしてください。",
        "ملفات نموذج Cohere Transcribe 2.0 Nano مفقودة. نزّلها أو استوردها من الإعدادات.",
      ),
    },
    configSchema: [
      {
        key: "language",
        type: "select",
        role: "language",
        required: true,
        defaultValue: "zh",
        options: LANGUAGE_OPTIONS,
        label: l(
          "Recognition language",
          "识别语言",
          "辨識語言",
          "認識言語",
          "لغة التعرّف",
        ),
      },
      {
        key: "numThreads",
        type: "slider",
        role: "runtime_option",
        defaultValue: 2,
        min: 1,
        max: 8,
        step: 1,
        label: l(
          "Threads (1-8)",
          "线程数（1-8）",
          "執行緒數（1-8）",
          "スレッド数（1-8）",
          "عدد الخيوط (1-8)",
        ),
      },
      {
        key: "preloadEnabled",
        type: "switch",
        role: "runtime_option",
        defaultValue: true,
        label: l(
          "Aggressive model loading",
          "积极加载模型",
          "積極載入模型",
          "モデルを積極的に読み込む",
          "تحميل النموذج بقوة",
        ),
      },
      {
        key: "keepAliveMinutes",
        type: "select",
        role: "runtime_option",
        defaultValue: "-1",
        options: KEEP_ALIVE_OPTIONS,
        label: l(
          "Model unload policy",
          "模型卸载策略",
          "模型卸載策略",
          "モデルのアンロード方針",
          "سياسة إلغاء تحميل النموذج",
        ),
      },
    ],
  },
};

export default plugin;
