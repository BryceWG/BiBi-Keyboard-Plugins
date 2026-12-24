// BiBi-Keyboard ASR Plugin SDK v1
// Authoritative type source for plugin authors and the host bridge contract.
// This file is types-only; it emits no runtime code.

export type LocalizedText = string | { default: string; [langTag: string]: string };

export type ProviderCapability =
  | "batch"
  | "streaming"
  | "pseudo_streaming"
  | "local"
  | "backup_candidate"
  | "hotwords"
  | "precompiled_hotwords"
  | "context_prompt"
  | "language_hint"
  | "voice_edit_native"
  | "multi_profile";

export type DisplayTag =
  | "online"
  | "local"
  | "recommended"
  | "streaming"
  | "non_streaming"
  | "pseudo_streaming"
  | "custom"
  | "chinese_dialect"
  | "russian"
  | "accurate";

export type AudioFormat =
  | "pcm_16k_mono"
  | "pcm_24k_mono"
  | "wav_16k_mono"
  | "ogg_opus_16k"
  | "mp3_16k"
  | "aac_adts_16k"
  | "m4a_aac_16k";

export type PluginType = "asr";

export type PluginIconSpec = string | { light: string; dark?: string };

export type PluginRuntime = "js" | "local_sherpa";

export type SherpaFamilyId =
  | "offline_sense_voice"
  | "offline_funasr_nano"
  | "offline_qwen3_asr"
  | "offline_transducer"
  | "offline_nemo_enc_dec_ctc"
  | "offline_fire_red_asr"
  | "offline_fire_red_asr_ctc"
  | "offline_whisper"
  | "offline_paraformer"
  | "offline_moonshine"
  | "offline_dolphin"
  | "offline_canary"
  | (string & {});

export type FieldRole =
  | "credential"
  | "endpoint"
  | "model"
  | "language"
  | "prompt"
  | "streaming_toggle"
  | "runtime_option";

export interface VisibilityCondition {
  field: string;
  equals?: string | number | boolean;
  notEquals?: string | number | boolean;
  in?: Array<string | number | boolean>;
  /** 当前值是否为 select 的自定义选项。 */
  custom?: boolean;
}

export interface SelectOption {
  value: string;
  label: LocalizedText;
  description?: LocalizedText;
}

export interface SwitchExplainer {
  title?: LocalizedText;
  offDesc: LocalizedText;
  onDesc: LocalizedText;
}

export interface ConfigFieldSpec {
  key: string;
  type:
    | "text"
    | "secret"
    | "secret_list"
    | "select"
    | "multi_select"
    | "switch"
    | "int"
    | "slider"
    | "action_link";
  label: LocalizedText;
  description?: LocalizedText;
  placeholder?: LocalizedText;
  role?: FieldRole;
  required?: boolean;
  defaultValue?: string | number | boolean | string[];

  // text / secret 专用。secret_list 启用 multiline 时在一个输入框中每行填写一项。
  multiline?: boolean;
  regex?: string;

  // select / multi_select 专用
  options?: SelectOption[];
  /** 为 true 时在下拉列表末尾提供“自定义…”入口，允许输入选项列表之外的值 */
  allowCustom?: boolean;
  customPlaceholder?: LocalizedText;
  maxSelection?: number;
  /** multi_select 条件命中时，覆盖 maxSelection。 */
  maxSelectionWhen?: { when: VisibilityCondition; count: number };

  // int / slider 专用。slider 需要 min、max、step 与范围内的数字 defaultValue。
  min?: number;
  max?: number;
  step?: number;

  // switch 专用
  explainer?: SwitchExplainer;

  // action_link 专用；可以是字符串或按语言区分的链接
  url?: LocalizedText;

  // 条件显隐。数组中的条件须全部满足。
  visibleWhen?: VisibilityCondition | VisibilityCondition[];
}

export interface LogRedactionSpec {
  redactPath?: boolean;
  redactErrorBody?: boolean;
  /** 除常见 Authorization / x-api-key 外需要脱敏的额外 Header 名（小写） */
  sensitiveHeaders?: string[];
}

export interface NativeVoiceEditSpec {
  /** 仅在满足条件时启用原生语音编辑；条件字段必须存在于 configSchema */
  when?: VisibilityCondition | VisibilityCondition[];
  /** 允许提交的原文字节数上限；不设置时由宿主使用默认上限 */
  maxSourceBytes?: number;
}

export interface RecordedAudioReplayRule {
  /** 条件字段必须存在于 configSchema；数组中的条件须全部满足 */
  when?: VisibilityCondition | VisibilityCondition[];
  mode: "direct_file" | "replay_stream" | "mapped_fallback" | "unsupported";
  /** 仅 mode === "mapped_fallback" 时必填非空字符串 */
  fallbackModel?: string;
  fallbackModelLabel?: LocalizedText;
  notice?: LocalizedText;
}

export interface RecordedAudioReplaySpec {
  /** 按顺序匹配的录音重识别规则 */
  rules?: RecordedAudioReplayRule[];
  /** 未命中任何规则时的默认模式；不能设为 mapped_fallback */
  defaultMode?: "direct_file" | "replay_stream" | "unsupported";
  defaultNotice?: LocalizedText;
}

export interface HotwordSyncSpec {
  /** 仅在满足条件时执行后台热词同步；条件字段必须存在于 configSchema */
  when?: VisibilityCondition | VisibilityCondition[];
  /** 参与 scopeKey 计算的配置字段；必须为非空唯一字符串数组且均存在于 configSchema */
  scopeConfigKeys: string[];
  /** 单次同步允许的最大热词数；设置时必须为正整数 */
  maxWords?: number;
}

export interface LocalModelFileRule {
  /** 逻辑槽位名，用于字段绑定，例如 "model" | "tokens" | "encoder" | "decoder" | "joiner" | "tokenizer" */
  slot: string;
  /** 期望文件名（用于完整性校验与路径查找） */
  fileName: string;
  /** 可选备选文件名（用于兼容 int8 / fp32 或历史打包目录） */
  altFileNames?: string[];
  /** 精确字节数；外部社区插件如不锁死字节数，可仅填 minBytes */
  sizeBytes?: number;
  /** 最小字节数兜底（未提供 sizeBytes/sha256 时使用） */
  minBytes?: number;
  /** 文件 SHA-256（小写十六进制）；官方内置/市场插件强烈建议提供 */
  sha256?: string;
}

export interface LocalModelVariantSpec {
  /** 变体 ID，存入 config[variantConfigKey]，需与历史 Prefs 保持一致 */
  id: string;
  label: LocalizedText;
  /** 解压后的相对子目录名，默认等于 id；如存放在根目录下可设 "." */
  subDir?: string;
  /** 兼容历史旧目录（相对 storageRoot，仅只读查找与清除时附带清理，不作为新下载落盘目录） */
  legacySubDirs?: string[];
  /** 模型包下载直链（宿主会自动套用 DownloadSourceConfig 镜像策略） */
  downloadUrl: string;
  /** 预估解压后体积（MB），用于 UI 展示与磁盘空间提示 */
  estimatedSizeMb?: number;
  /** 该变体必需的模型文件与校验规则 */
  files: LocalModelFileRule[];
  /** 该变体覆盖或补充的 sherpa 配置常量（bindings 之后写入 OfflineModelConfig） */
  extraSherpaFields?: Record<string, string | number | boolean>;
}

export interface SherpaFieldBinding {
  /**
   * 写入目标：
   * - "family"      -> 写入具体模型族 Config（如 OfflineSenseVoiceModelConfig）
   * - "model"       -> 写入 OfflineModelConfig（如 tokens, numThreads, provider, modelType, debug）
   * - "recognizer"  -> 写入 OfflineRecognizerConfig（如 decodingMethod 等）
   */
  target: "family" | "model" | "recognizer";
  /** 候选字段名列表（按顺序尝试，兼容 camelCase / snake_case 及 sherpa-onnx 版本重命名） */
  fields: string[];
  /** 数据来源 */
  source:
    | { kind: "file"; slot: string }
    | {
        kind: "dir";
        /** 可选：以该 slot 对应文件所在父目录为基准（无 slot 时为 variant 解析根目录） */
        slot?: string;
        /** 可选：在基准目录（slot 父目录或解析根目录）下继续拼接的相对路径 */
        relativePath?: string;
      }
    | { kind: "config"; key: string }
    | { kind: "const"; value: string | number | boolean }
    /** 会话热词（来自 ProviderSessionContext.hotwords，由宿主按旧 Pro 规则归一化并以换行连接） */
    | { kind: "hotwords" };
  /** 可选类型转换，默认按 source 自动推导 */
  cast?: "string" | "int" | "float" | "boolean";
  /** 当 source 值为空字符串时是否跳过写入 */
  omitIfBlank?: boolean;
}

export interface LocalSherpaRuntimeConfigKeys {
  numThreads?: string;
  keepAliveMinutes?: string;
  preloadEnabled?: string;
  pseudoStream?: string;
}

export interface LocalSherpaFinalizeText {
  /** 配置值为 true 时对最终文本应用宿主 ChineseItn.normalize */
  chineseItnConfigKey?: string;
  /** 最终文本使用宿主共享离线标点模型（伪流式预览不做离线标点） */
  offlinePunctuation?: boolean;
}

export type LocalSherpaEngine = "offline_sherpa" | "x_asr_streaming";

export interface LocalSherpaSpec {
  /** 本地运行时引擎，缺省 "offline_sherpa"；"x_asr_streaming" 走 X-ASR 实时流式引擎 */
  engine?: LocalSherpaEngine;
  /** 逻辑模型族标识（用于展示与检索） */
  family: SherpaFamilyId;
  /** 宿主探测所需的精确类全名；仅 engine="offline_sherpa" 必填 */
  familyConfigClass?: string;
  /** 在 OfflineModelConfig 上挂载该模型族配置的字段名候选；仅 engine="offline_sherpa" 必填 */
  modelConfigProperty?: string[];
  /** 模型存储根目录名（位于 externalFilesDir/<storageRoot>，须与历史目录一致以零重下） */
  storageRoot: string;
  /** 可选：历史清除时需要顺带清理的遗留相对路径（相对 baseDir） */
  legacyCleanupPaths?: string[];
  /** 变体在 configSchema 中对应的 key，默认 "variant" */
  variantConfigKey?: string;
  /** 常用运行参数在 configSchema 中对应的 key 映射（均有默认值） */
  runtimeConfigKeys?: LocalSherpaRuntimeConfigKeys;
  /** 变体别名映射（兼容旧版本配置值） */
  variantAliases?: Record<string, string>;
  /** 是否支持伪流式（需配合 manifest.capabilities 包含 "pseudo_streaming"） */
  supportsPseudoStreaming?: boolean;
  /** 是否支持外置 ZIP 导入，默认 true */
  supportsZipImport?: boolean;
  /** 最终文本后处理阶段（在插件 postProcessText 之后执行） */
  finalizeText?: LocalSherpaFinalizeText;
  /** 声明式字段绑定规则；仅 engine="offline_sherpa" 必填（x_asr_streaming 可省略） */
  bindings?: SherpaFieldBinding[];
  /** 变体列表（至少 1 个） */
  variants: LocalModelVariantSpec[];
  /** 未下载模型时的提示文案 */
  missingModelMessage?: LocalizedText;
}

export interface PluginManifest {
  /** 唯一标识，正则 ^[a-z0-9][a-z0-9._-]{1,63}$ */
  id: string;
  /** 插件类型，默认 "asr"，为未来 "llm" / "translation" 扩展预留 */
  pluginType?: PluginType;
  /** 运行形态，缺省为 "js"（在线 QuickJS 插件） */
  runtime?: PluginRuntime;
  /** 兼容的历史 ID（仅官方迁移插件使用） */
  legacyIds?: string[];
  name: LocalizedText;
  description?: LocalizedText;
  /** 可选：当前版本的简明更新说明（非全量历史日志） */
  releaseNotes?: LocalizedText;
  author?: string;
  homepage?: string;
  /** 可选：稳定的 HTTPS `.bibi-asr.js` 下载直链；更新检查要求同插件 ID 且 SemVer 严格更新 */
  updateUrl?: string;
  /** 可选：远程图标 HTTPS URL，或分别指定亮色/暗色图标 URL */
  icon?: PluginIconSpec;
  /** SemVer 版本号 */
  version: string;
  /** 所需最低宿主插件 API 版本，当前为 1 */
  minApiVersion: number;
  tags?: DisplayTag[];
  capabilities: ProviderCapability[];
  /** 允许访问的域名白名单（支持通配符如 *.aliyuncs.com） */
  allowedDomains: string[];
  /** 若为 true，宿主自动放行用户在 role="endpoint" 字段中亲手填写的域名 */
  allowUserConfiguredEndpointHost?: boolean;
  /** 批处理默认期望格式（可被 resolveAudioSpec 按模型动态覆盖），默认 wav_16k_mono */
  batchAudioFormat?: AudioFormat;
  /** 流式默认采样率（16000 或 24000，可被 resolveAudioSpec 按端点动态覆盖），默认 16000 */
  streamSampleRate?: 16000 | 24000;
  /** 流式推帧步长建议（毫秒），范围 40..500，默认 200 */
  streamFrameMs?: number;
  logRedaction?: LogRedactionSpec;
  /** 原生语音编辑声明；声明时 capabilities 必须包含 "voice_edit_native" */
  nativeVoiceEdit?: NativeVoiceEditSpec;
  /** 历史录音重识别路由声明；未声明时由宿主按通用 JS 规则处理 */
  recordedAudioReplay?: RecordedAudioReplaySpec;
  /** 后台热词同步声明；仅 runtime === "js" 可用，声明时 capabilities 必须包含 "precompiled_hotwords" 且导出 syncHotwords */
  hotwordSync?: HotwordSyncSpec;
  /** runtime === "local_sherpa" 时的声明式本地模型配置 */
  localSherpa?: LocalSherpaSpec;
  configSchema: ConfigFieldSpec[];
}

export interface AudioSpecOverride {
  /** 批处理格式覆盖；仅当用户开启全局上传压缩时优先使用 compressedBatchFormat */
  batchFormat?: AudioFormat;
  compressedBatchFormat?: AudioFormat;
  /** 流式采样率覆盖（如 OpenAI 官方端点 24000，中转站 16000） */
  streamSampleRate?: 16000 | 24000;
}

export interface HotwordItem {
  word: string;
  weight?: number;
}

export interface HotwordSyncContext {
  readonly config: Record<string, unknown>;
  readonly hotwords: HotwordItem[];
  readonly previousVocabId?: string | null;
  readonly vocabNamePrefix: string;
  readonly scopeKey: string;
  readonly appLocale: string;
}

export interface HotwordSyncResult {
  status: "synced" | "deleted" | "not_applicable";
  /** status === "synced" 时必填非空词表 ID；deleted/not_applicable 与错误结果必须显式返回 null */
  vocabId?: string | null;
  error?: {
    code: string;
    message: string;
    retryable: boolean;
  };
}

export interface AsrSessionContext {
  readonly sessionId: string;
  readonly providerId: string;
  readonly config: Record<string, unknown>;
  readonly isBackup: boolean;
  readonly language?: string;
  readonly hotwords: HotwordItem[];
  /** 宿主后台同步并校验后提供的预编译词表 ID；不存在时不下发，插件只读不触发远端同步 */
  readonly precompiledHotwordId?: string;
  readonly contextPrompt?: string;
  readonly voiceEditSourceText?: string;
  readonly appLocale: string;
}

/** 宿主托管的音频数据引用句柄，避免大字节数组进入 JS 堆 */
export interface AudioHandle {
  readonly handleId: number;
  readonly byteLength: number;
  readonly durationMs: number;
  readonly format: AudioFormat;
  readonly mimeType: string;
  readonly fileName: string;
}

export interface BatchRecognizeResult {
  text?: string;
  error?: {
    code?: string | number;
    message: string;
    retryable?: boolean;
  };
  /** 可选：写入 API Log 的额外无隐私摘要 */
  logNote?: string;
}

export interface StreamEmitter {
  emitPartial(text: string): void;
  emitFinal(text: string): void;
  emitError(message: string, code?: string | number): void;
}

export interface StreamSession {
  /** 建立连接并完成握手 */
  start(): Promise<void>;
  /**
   * 仅当 ws.connect 的 audioTransport 为 "custom" 时触发；
   * 若设为 "raw_binary" 或 "json_base64"，宿主直通发送，不触发此回调。
   */
  onAudioFrame?(audio: AudioHandle, seq: number, isLast: boolean): void | Promise<void>;
  /** 录音结束，发送尾包并等待最终结果 */
  finish(): Promise<void>;
  /** 用户取消或主备切换中止，释放资源 */
  cancel(): void | Promise<void>;
}

export interface AsrPlugin {
  readonly manifest: PluginManifest;
  /** 双模供应商按当前模型/开关/语音编辑上下文动态决定走 batch 还是 streaming */
  resolveMode?(ctx: AsrSessionContext): "batch" | "streaming";
  /** 按当前模型/端点动态覆盖音频编码格式与流式采样率 */
  resolveAudioSpec?(ctx: AsrSessionContext): AudioSpecOverride;
  prepare?(ctx: AsrSessionContext): Promise<void>;
  recognize?(audio: AudioHandle, ctx: AsrSessionContext): Promise<BatchRecognizeResult>;
  createStreamSession?(ctx: AsrSessionContext, emitter: StreamEmitter): StreamSession;
  /** 后台热词同步钩子；仅在宿主同步调度中调用，绝不在识别/录音路径调用 */
  syncHotwords?(ctx: HotwordSyncContext, host: HostBridge): Promise<HotwordSyncResult>;
}

export interface LocalSherpaBuildConfigContext {
  readonly variantId: string;
  readonly modelDir: string;
  readonly files: Record<string, string>;
  readonly config: Record<string, unknown>;
}

export interface LocalSherpaBuildConfigResult {
  family?: Record<string, string | number | boolean>;
  model?: Record<string, string | number | boolean>;
  recognizer?: Record<string, string | number | boolean>;
}

export interface LocalSherpaPostProcessContext {
  readonly variantId: string;
  readonly config: Record<string, unknown>;
}

/**
 * 本地 Sherpa 声明式插件。计算与音频热路径全部留在 Kotlin/JNI，
 * 可选 JS 钩子仅在模型加载与最终文本整理时调用，不接收 PCM。
 */
export interface LocalSherpaPlugin {
  readonly manifest: PluginManifest & {
    runtime: "local_sherpa";
    localSherpa: LocalSherpaSpec;
  };
  /** 可选钩子（仅在模型加载时调用一次，不在音频识别热路径） */
  buildSherpaConfig?(ctx: LocalSherpaBuildConfigContext): LocalSherpaBuildConfigResult;
  /** 可选钩子（仅在拿到识别文本后调用一次） */
  postProcessText?(text: string, ctx: LocalSherpaPostProcessContext): string;
}

// ==================== 宿主全局桥接对象 host ====================

export interface MultipartPart {
  name: string;
  value?: string;
  /** 直接引用宿主音频句柄，零拷贝上传 */
  audioHandle?: AudioHandle;
  fileName?: string;
  contentType?: string;
}

export interface HttpRequestOptions {
  url: string;
  method?: "GET" | "POST" | "PUT" | "DELETE";
  headers?: Record<string, string>;
  timeoutMs?: number;
  /** 以下 body 形态四选一 */
  jsonBody?: unknown;
  textBody?: string;
  /** 支持将 audioHandle 直接作为原始二进制嵌入 */
  rawAudioHandle?: AudioHandle;
  multipart?: MultipartPart[];
  /** 覆盖写入 API Log 的模型名与请求结构摘要 */
  logModel?: string;
  logRequestStructure?: string;
}

export interface HttpResponse {
  /** 用于事后通过 markBusinessError 回写 API Log */
  readonly requestId: string;
  readonly status: number;
  readonly ok: boolean;
  readonly headers: Record<string, string>;
  readonly text: string;
  json<T = unknown>(): T;
}

export type BinaryGzipFrameHeader = readonly [number, number, number, number];

export type AudioTransportMode =
  | { type: "raw_binary" }
  | {
      type: "json_base64";
      /**
       * 音频帧 JSON 模板；placeholder（默认 "{{base64}}"）替换为音频 Base64。
       * 若模板包含固定占位符 "{{eventId}}"，宿主为每一帧生成新的 UUID 并填入。
       */
      templateJson: string;
      placeholder?: string;
    }
  | {
      type: "binary_gzip_frame";
      /** 4 个 0–255 的整数字节；宿主发送 header4 + 大端压缩长度4 + gzip(PCM) */
      header: BinaryGzipFrameHeader;
    }
  | { type: "custom" };

export interface WsConnectOptions {
  url: string;
  headers?: Record<string, string>;
  audioTransport?: AudioTransportMode;
  /** 为 true 时宿主将音频帧暂存至 2s 预缓冲，直到插件调用 ws.setAudioReady(true) 后再冲刷发送 */
  deferAudioUntilReady?: boolean;
  logModel?: string;
  onOpen?: () => void;
  onTextMessage?: (text: string) => void;
  onBinaryMessage?: (bytes: Uint8Array) => void;
  onClose?: (code: number, reason: string) => void;
  onError?: (message: string) => void;
}

export interface BinaryPart {
  bytes?: Uint8Array;
  audioHandle?: AudioHandle;
  compress?: "none" | "gzip";
}

export interface WsClient {
  sendText(text: string): void;
  sendBinary(bytes: Uint8Array): void;
  /** 宿主侧零拷贝拼接协议头与音频句柄并发送 */
  sendBinaryParts(parts: BinaryPart[]): void;
  /** 通知宿主握手已完成，立即冲刷预缓冲并开始直通音频帧 */
  setAudioReady(ready: boolean): void;
  /** 向 API Log 补充不含识别原文的响应摘要 */
  noteResponse(summary: string): void;
  close(code?: number, reason?: string): void;
}

export interface HostApi {
  readonly apiVersion: number;
  sleep(ms: number): Promise<void>;
  readonly http: {
    request(options: HttpRequestOptions): Promise<HttpResponse>;
    /** 针对 HTTP 200 但业务失败的接口，将对应 API Log 标记为失败 */
    markBusinessError(requestId: string, code: string | number, summary: string): void;
  };
  readonly ws: {
    connect(options: WsConnectOptions): Promise<WsClient>;
  };
  readonly crypto: {
    hmacSha1(key: string | Uint8Array, data: string | Uint8Array): Uint8Array;
    hmacSha256(key: string | Uint8Array, data: string | Uint8Array): Uint8Array;
    sha256(data: string | Uint8Array): Uint8Array;
    md5(data: string | Uint8Array): Uint8Array;
    base64Encode(data: Uint8Array | AudioHandle): string;
    base64Decode(str: string): Uint8Array;
    hexEncode(data: Uint8Array): string;
    uuid(): string;
  };
  readonly codec: {
    gzipCompress(data: Uint8Array): Uint8Array;
    gzipDecompress(data: Uint8Array): Uint8Array;
    utf8Encode(str: string): Uint8Array;
    utf8Decode(data: Uint8Array): string;
  };
  readonly cache: {
    get(key: string): string | null;
    set(key: string, value: string, ttlSeconds?: number): void;
    remove(key: string): void;
  };
  readonly secrets: {
    /** 对 secret_list 字段按轮询策略取下一个可用 Key */
    nextKey(fieldKey: string): string;
    reportKeyFailed(fieldKey: string, key: string, cooldownSec?: number): void;
  };
  readonly log: {
    debug(msg: string): void;
    info(msg: string): void;
    warn(msg: string): void;
    error(msg: string): void;
  };
}

/** 宿主全局桥接对象类型别名（与全局 `host` 一致） */
export type HostBridge = HostApi;

declare global {
  const host: HostBridge;
}
