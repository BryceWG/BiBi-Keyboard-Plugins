// BiBi-Keyboard ASR Plugin SDK v1
// Authoritative type source for plugin authors and the host bridge contract.
// This file is types-only; it emits no runtime code.

export type LocalizedText = string | { default: string; [langTag: string]: string };

export type ProviderCapability =
  | "batch"
  | "streaming"
  | "backup_candidate"
  | "hotwords"
  | "context_prompt"
  | "language_hint"
  | "voice_edit_native"
  | "multi_profile";

export type DisplayTag =
  | "online"
  | "recommended"
  | "streaming"
  | "non_streaming"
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

  // action_link 专用
  url?: string;

  // 条件显隐。数组中的条件须全部满足。
  visibleWhen?: VisibilityCondition | VisibilityCondition[];
}

export interface LogRedactionSpec {
  redactPath?: boolean;
  redactErrorBody?: boolean;
  /** 除常见 Authorization / x-api-key 外需要脱敏的额外 Header 名（小写） */
  sensitiveHeaders?: string[];
}

export interface PluginManifest {
  /** 唯一标识，正则 ^[a-z0-9][a-z0-9._-]{1,63}$ */
  id: string;
  /** 插件类型，默认 "asr"，为未来 "llm" / "translation" 扩展预留 */
  pluginType?: PluginType;
  /** 兼容的历史 ID（仅官方迁移插件使用） */
  legacyIds?: string[];
  name: LocalizedText;
  description?: LocalizedText;
  author?: string;
  homepage?: string;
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

export interface AsrSessionContext {
  readonly sessionId: string;
  readonly providerId: string;
  readonly config: Record<string, unknown>;
  readonly isBackup: boolean;
  readonly language?: string;
  readonly hotwords: HotwordItem[];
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

declare global {
  const host: HostApi;
}
