/**
 * Volcano Engine / Doubao ASR plugin.
 *
 * Preserves the former native protocols:
 * - Streaming WebSocket (`bigmodel_async`) with gzip-compressed binary frames and 2-pass/VAD options
 * - Standard file recognition (submit/query polling)
 * - Turbo flash file recognition (`recognize/flash`)
 * - Classic App Key / Access Key and newer X-Api-Key authentication modes
 */

import type {
  AsrPlugin,
  AsrSessionContext,
  AudioHandle,
  AudioSpecOverride,
  AudioTransportMode,
  BatchRecognizeResult,
  ConfigFieldSpec,
  HttpResponse,
  LocalizedText,
  SelectOption,
  StreamEmitter,
  StreamSession,
  WsClient,
} from "../../sdk/plugin";

const WS_URL = "wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async";
const FLASH_URL = "https://openspeech.bytedance.com/api/v3/auc/bigmodel/recognize/flash";
const STANDARD_SUBMIT_URL = "https://openspeech.bytedance.com/api/v3/auc/bigmodel/submit";
const STANDARD_QUERY_URL = "https://openspeech.bytedance.com/api/v3/auc/bigmodel/query";
const SAMPLE_RATE = 16000;
const POLL_INTERVAL_MS = 1000;

const MSG_TYPE_FULL_SERVER_RESP = 0x9;
const MSG_TYPE_ERROR_SERVER = 0xf;
const SERIALIZE_JSON = 0x1;
const COMPRESS_GZIP = 0x1;
const SERVER_FINAL_MASK = 0x3;

const FULL_CLIENT_HEADER = [0x11, 0x10, 0x11, 0x00];
const LAST_AUDIO_HEADER = [0x11, 0x22, 0x01, 0x00];

const DEFAULT_MODEL_ID = "doubao_streaming_v2";
const STREAMING_MODEL_IDS = ["doubao_streaming_v2", "doubao_streaming_v1"];
const AUTO_LANGUAGE = "auto";

interface VolcModelSpec {
  id: string;
  protocol: "stream" | "standard_file" | "turbo_file";
  streaming: boolean;
  resourceId: string;
  fileFallbackId: string | null;
}

const MODELS: Record<string, VolcModelSpec> = {
  doubao_streaming_v2: {
    id: "doubao_streaming_v2",
    protocol: "stream",
    streaming: true,
    resourceId: "volc.seedasr.sauc.duration",
    fileFallbackId: "doubao_file_v2",
  },
  doubao_streaming_v1: {
    id: "doubao_streaming_v1",
    protocol: "stream",
    streaming: true,
    resourceId: "volc.bigasr.sauc.duration",
    fileFallbackId: "doubao_file_turbo_v1",
  },
  doubao_file_v2: {
    id: "doubao_file_v2",
    protocol: "standard_file",
    streaming: false,
    resourceId: "volc.seedasr.auc",
    fileFallbackId: null,
  },
  doubao_file_v1: {
    id: "doubao_file_v1",
    protocol: "standard_file",
    streaming: false,
    resourceId: "volc.bigasr.auc",
    fileFallbackId: null,
  },
  doubao_file_turbo_v1: {
    id: "doubao_file_turbo_v1",
    protocol: "turbo_file",
    streaming: false,
    resourceId: "volc.bigasr.auc_turbo",
    fileFallbackId: null,
  },
};

interface VolcCredentials {
  useNewAuth: boolean;
  apiKey: string;
  appKey: string;
  accessKey: string;
}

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

function configOf(ctx: AsrSessionContext): Record<string, unknown> {
  return isRecord(ctx.config) ? ctx.config : {};
}

function readString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function readDirectText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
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

function resolveModel(ctx: AsrSessionContext): VolcModelSpec {
  const raw = readString(configOf(ctx).model).trim();
  return MODELS[raw] ?? MODELS[DEFAULT_MODEL_ID];
}

function readCredentials(ctx: AsrSessionContext): VolcCredentials {
  const config = configOf(ctx);
  return {
    useNewAuth: readBool(config.useNewAuth, false),
    apiKey: readString(config.apiKey).trim(),
    appKey: readString(config.appKey).trim(),
    accessKey: readString(config.accessKey).trim(),
  };
}

function credentialSecrets(creds: VolcCredentials): string[] {
  const secrets: string[] = [];
  if (creds.apiKey.length > 0) secrets.push(creds.apiKey);
  if (creds.appKey.length > 0) secrets.push(creds.appKey);
  if (creds.accessKey.length > 0) secrets.push(creds.accessKey);
  return secrets;
}

function missingCredentialMessage(creds: VolcCredentials): string | null {
  if (creds.useNewAuth) {
    return creds.apiKey.length === 0 ? "Volcano Engine X-Api-Key not set" : null;
  }
  if (creds.appKey.length === 0 || creds.accessKey.length === 0) {
    return "Volcano Engine X-Api-App-Key or X-Api-Access-Key not set";
  }
  return null;
}

function missingCredentialCode(creds: VolcCredentials): string {
  return creds.useNewAuth ? "MISSING_API_KEY" : "MISSING_CREDENTIALS";
}

function missingCredentialResult(creds: VolcCredentials): BatchRecognizeResult {
  const message = missingCredentialMessage(creds) ?? "Volcano Engine credentials not set";
  return {
    error: {
      code: missingCredentialCode(creds),
      message,
      retryable: false,
    },
  };
}

function authHeaders(creds: VolcCredentials): Record<string, string> {
  if (creds.useNewAuth) {
    return { "X-Api-Key": creds.apiKey };
  }
  return {
    "X-Api-App-Key": creds.appKey,
    "X-Api-Access-Key": creds.accessKey,
  };
}

function buildFileHeaders(
  creds: VolcCredentials,
  resourceId: string,
  requestId: string,
): Record<string, string> {
  return {
    ...authHeaders(creds),
    "X-Api-Resource-Id": resourceId,
    "X-Api-Request-Id": requestId,
    "X-Api-Sequence": "-1",
    "Content-Type": "application/json; charset=utf-8",
  };
}

function buildWsHeaders(
  creds: VolcCredentials,
  resourceId: string,
  connectId: string,
): Record<string, string> {
  return {
    ...authHeaders(creds),
    "X-Api-Resource-Id": resourceId,
    "X-Api-Connect-Id": connectId,
  };
}

function normalizeLanguage(raw: unknown): string {
  const value = readString(raw).trim();
  if (value.length === 0 || value.toLowerCase() === AUTO_LANGUAGE) return "";
  return value;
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
  out = out.replace(
    /\b(x-api-key|x-api-access-key|x-api-app-key)\b\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi,
    "$1=***",
  );
  return out.length > 200 ? out.slice(0, 200) : out;
}

function headerValue(response: HttpResponse, name: string): string {
  const direct = response.headers[name];
  if (typeof direct === "string") return direct.trim();
  const lower = name.toLowerCase();
  for (const key of Object.keys(response.headers)) {
    if (key.toLowerCase() === lower) {
      const value = response.headers[key];
      if (typeof value === "string") return value.trim();
    }
  }
  return "";
}

function parseStatusCode(response: HttpResponse): number | null {
  const raw = headerValue(response, "x-api-status-code");
  if (!/^[+-]?\d+$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function formatHttpDetail(message: string, extra: string | null = null): string {
  const primary = message.trim();
  const extraPart = extra === null ? "" : extra.trim();
  let detail = "";
  if (primary.length > 0) detail += `: ${primary}`;
  if (extraPart.length > 0) detail += ` — ${extraPart}`;
  return detail;
}

function httpFailure(
  response: HttpResponse,
  secrets: string[],
  includeStatus: boolean,
): BatchRecognizeResult {
  const apiMessage = sanitizeSensitive(headerValue(response, "x-api-message"), secrets);
  const status = includeStatus ? parseStatusCode(response) : null;
  const detail = formatHttpDetail(
    apiMessage,
    includeStatus ? `status=${status === null ? "unknown" : String(status)}` : null,
  );
  return {
    error: {
      code: response.status,
      message: sanitizeSensitive(`Recognition request failed: HTTP ${response.status}${detail}`, secrets),
      retryable: response.status === 429 || response.status >= 500,
    },
  };
}

function statusFailure(
  response: HttpResponse,
  statusCode: number | null,
  secrets: string[],
): BatchRecognizeResult {
  const apiMessage = sanitizeSensitive(headerValue(response, "x-api-message"), secrets);
  const detail = formatHttpDetail(
    apiMessage,
    `status=${statusCode === null ? "unknown" : String(statusCode)}`,
  );
  return {
    error: {
      code: statusCode === null ? "API_ERROR" : statusCode,
      message: sanitizeSensitive(`Recognition request failed: HTTP ${response.status}${detail}`, secrets),
      retryable: false,
    },
  };
}

function markBusinessError(
  response: HttpResponse,
  statusCode: number | null,
  summary: string,
): void {
  try {
    host.http.markBusinessError(
      response.requestId,
      statusCode === null ? "API_ERROR" : statusCode,
      summary,
    );
  } catch (_) {
    // API Log business-error marking is best effort.
  }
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

function parseResultTextFromJson(json: string): string {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!isRecord(parsed)) return "";
    const result = parsed.result;
    if (!isRecord(result)) return "";
    return readDirectText(result.text);
  } catch (_) {
    return "";
  }
}

function parseResultText(body: string): string {
  return parseResultTextFromJson(body);
}

function parseResultTextFromBytes(payload: Uint8Array): string {
  try {
    return parseResultTextFromJson(host.codec.utf8Decode(payload));
  } catch (_) {
    return "";
  }
}

function audioFormatPayload(audio: AudioHandle): {
  format: string;
  rate: number;
  bits: number;
  channel: number;
  codec: string | null;
} {
  switch (audio.format) {
    case "ogg_opus_16k":
      return { format: "ogg", rate: SAMPLE_RATE, bits: 16, channel: 1, codec: "opus" };
    case "wav_16k_mono":
      return { format: "wav", rate: SAMPLE_RATE, bits: 16, channel: 1, codec: null };
    case "m4a_aac_16k":
      return { format: "m4a", rate: SAMPLE_RATE, bits: 16, channel: 1, codec: null };
    case "aac_adts_16k":
      return { format: "aac", rate: SAMPLE_RATE, bits: 16, channel: 1, codec: null };
    case "mp3_16k":
      return { format: "mp3", rate: SAMPLE_RATE, bits: 16, channel: 1, codec: null };
    case "pcm_16k_mono":
      return { format: "pcm", rate: SAMPLE_RATE, bits: 16, channel: 1, codec: null };
    case "pcm_24k_mono":
      return { format: "pcm", rate: 24000, bits: 16, channel: 1, codec: null };
    default:
      return { format: "wav", rate: SAMPLE_RATE, bits: 16, channel: 1, codec: null };
  }
}

function buildRequestOptions(
  ddcEnabled: boolean,
  ctx: AsrSessionContext,
  includeHotwords: boolean,
): Record<string, unknown> {
  const request: Record<string, unknown> = {
    model_name: "bigmodel",
    enable_itn: true,
    enable_punc: true,
    enable_ddc: ddcEnabled,
  };
  if (!includeHotwords) return request;
  const seen = new Set<string>();
  const words: string[] = [];
  for (const { word } of ctx.hotwords) {
    const term = word.trim();
    if (!term) continue;
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    words.push(term);
  }
  const contextText = (ctx.contextPrompt ?? "").trim();
  if (words.length > 0 || contextText.length > 0) {
    const payload: Record<string, unknown> = {};
    if (words.length > 0) {
      payload.hotwords = words.map((word) => ({ word }));
    }
    if (contextText.length > 0) {
      payload.context_type = "dialog_ctx";
      payload.context_data = [{ text: contextText }];
    }
    request.corpus = { context: JSON.stringify(payload) };
  }
  return request;
}

function buildFlashAudioPayload(base64Audio: string, audio: AudioHandle): Record<string, unknown> {
  const fmt = audioFormatPayload(audio);
  const audioBody: Record<string, unknown> = {
    data: base64Audio,
    format: fmt.format,
    rate: fmt.rate,
    bits: fmt.bits,
    channel: fmt.channel,
  };
  if (fmt.codec !== null) audioBody.codec = fmt.codec;
  return audioBody;
}

function buildStandardAudioPayload(
  base64Audio: string,
  audio: AudioHandle,
  language: string,
): Record<string, unknown> {
  const fmt = audioFormatPayload(audio);
  const audioBody: Record<string, unknown> = {
    data: base64Audio,
    format: fmt.format,
  };
  if (fmt.codec !== null) audioBody.codec = fmt.codec;
  audioBody.rate = fmt.rate;
  audioBody.bits = fmt.bits;
  audioBody.channel = fmt.channel;
  if (language.length > 0) audioBody.language = language;
  return audioBody;
}

async function recognizeTurboFile(
  audio: AudioHandle,
  ctx: AsrSessionContext,
  model: VolcModelSpec,
  creds: VolcCredentials,
): Promise<BatchRecognizeResult> {
  const base64Audio = host.crypto.base64Encode(audio);
  const ddcEnabled = readBool(configOf(ctx).ddcEnabled, true);
  const body = {
    user: { uid: creds.appKey },
    audio: buildFlashAudioPayload(base64Audio, audio),
    request: buildRequestOptions(ddcEnabled, ctx, true),
  };
  const requestId = host.crypto.uuid();
  const headers = buildFileHeaders(creds, model.resourceId, requestId);
  let response: HttpResponse;
  try {
    response = await host.http.request({
      url: FLASH_URL,
      method: "POST",
      headers,
      jsonBody: body,
    });
  } catch (error) {
    return mapBatchHostError(error);
  }
  const secrets = credentialSecrets(creds);
  if (!response.ok) return httpFailure(response, secrets, false);
  return { text: parseResultText(response.text) };
}

async function recognizeStandardFile(
  audio: AudioHandle,
  ctx: AsrSessionContext,
  model: VolcModelSpec,
  creds: VolcCredentials,
): Promise<BatchRecognizeResult> {
  const base64Audio = host.crypto.base64Encode(audio);
  const config = configOf(ctx);
  const ddcEnabled = readBool(config.ddcEnabled, true);
  const language = normalizeLanguage(config.language);
  const requestId = host.crypto.uuid();
  const secrets = credentialSecrets(creds);
  const submitBody = {
    user: { uid: creds.appKey },
    audio: buildStandardAudioPayload(base64Audio, audio, language),
    request: buildRequestOptions(ddcEnabled, ctx, false),
  };
  const submitHeaders = buildFileHeaders(creds, model.resourceId, requestId);
  let submitResponse: HttpResponse;
  try {
    submitResponse = await host.http.request({
      url: STANDARD_SUBMIT_URL,
      method: "POST",
      headers: submitHeaders,
      jsonBody: submitBody,
    });
  } catch (error) {
    return mapBatchHostError(error);
  }
  const submitStatus = parseStatusCode(submitResponse);
  if (!submitResponse.ok) return httpFailure(submitResponse, secrets, true);
  if (submitStatus !== 20000000) {
    markBusinessError(submitResponse, submitStatus, "Volcano Engine submit failed");
    return statusFailure(submitResponse, submitStatus, secrets);
  }

  while (true) {
    const queryHeaders = buildFileHeaders(creds, model.resourceId, requestId);
    let queryResponse: HttpResponse;
    try {
      queryResponse = await host.http.request({
        url: STANDARD_QUERY_URL,
        method: "POST",
        headers: queryHeaders,
        jsonBody: {},
      });
    } catch (error) {
      return mapBatchHostError(error);
    }
    const queryStatus = parseStatusCode(queryResponse);
    if (!queryResponse.ok) return httpFailure(queryResponse, secrets, true);
    if (queryStatus === 20000000) {
      return { text: parseResultText(queryResponse.text) };
    }
    if (queryStatus === 20000003) {
      return { text: "" };
    }
    if (queryStatus === 20000001 || queryStatus === 20000002) {
      await host.sleep(POLL_INTERVAL_MS);
      continue;
    }
    markBusinessError(queryResponse, queryStatus, "Volcano Engine query failed");
    return statusFailure(queryResponse, queryStatus, secrets);
  }
}

function buildFullClientRequestJson(
  creds: VolcCredentials,
  ddcEnabled: boolean,
  nonstreamEnabled: boolean,
  vadEnabled: boolean,
  language: string,
  ctx: AsrSessionContext,
): string {
  const audio: Record<string, unknown> = {
    format: "pcm",
    rate: SAMPLE_RATE,
    bits: 16,
    channel: 1,
  };
  if (language.length > 0) {
    audio.language = language;
  }
  const request = buildRequestOptions(ddcEnabled, ctx, true);
  if (nonstreamEnabled) {
    request.enable_nonstream = true;
  }
  if (vadEnabled) {
    request.show_utterances = true;
    request.end_window_size = 800;
    request.force_to_speech_time = 1000;
  }
  return JSON.stringify({
    user: { uid: creds.appKey },
    audio,
    request,
  });
}

function buildClientFrame(header: number[], payload: Uint8Array): Uint8Array {
  const frame = new Uint8Array(8 + payload.length);
  frame[0] = header[0];
  frame[1] = header[1];
  frame[2] = header[2];
  frame[3] = header[3];
  const length = payload.length;
  frame[4] = (length >>> 24) & 0xff;
  frame[5] = (length >>> 16) & 0xff;
  frame[6] = (length >>> 8) & 0xff;
  frame[7] = length & 0xff;
  frame.set(payload, 8);
  return frame;
}

function encodeFullClientFrame(fullJson: string): Uint8Array {
  const compressed = host.codec.gzipCompress(host.codec.utf8Encode(fullJson));
  return buildClientFrame(FULL_CLIENT_HEADER, compressed);
}

function encodeLastAudioFrame(): Uint8Array {
  const compressed = host.codec.gzipCompress(new Uint8Array(0));
  return buildClientFrame(LAST_AUDIO_HEADER, compressed);
}

function readUInt32BE(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset] * 0x1000000 +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function tryGunzip(bytes: Uint8Array): Uint8Array {
  try {
    return host.codec.gzipDecompress(bytes);
  } catch (_) {
    return bytes;
  }
}

function createStreamSession(ctx: AsrSessionContext, emitter: StreamEmitter): StreamSession {
  const model = resolveModel(ctx);
  const creds = readCredentials(ctx);
  const config = configOf(ctx);
  const ddcEnabled = readBool(config.ddcEnabled, true);
  const nonstreamEnabled = readBool(config.nonstreamEnabled, true);
  const vadEnabled = readBool(config.vadEnabled, false);
  const language = normalizeLanguage(config.language);
  const secrets = credentialSecrets(creds);

  let ws: WsClient | null = null;
  let connecting = false;
  let ready = false;
  let finishing = false;
  let terminal = false;
  let canceled = false;
  let lastFrameSent = false;
  let finishResolver: (() => void) | null = null;
  let finishPromise: Promise<void> | null = null;

  function settleFinish(): void {
    const resolve = finishResolver;
    finishResolver = null;
    if (resolve) resolve();
  }

  function emitPartial(text: string): void {
    if (terminal || canceled) return;
    try {
      emitter.emitPartial(text);
    } catch (_) {
      // Partial delivery is best effort; the terminal result still settles the session.
    }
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

  function closeClient(code: number, reason: string): void {
    const current = ws;
    ws = null;
    ready = false;
    if (!current) return;
    try {
      current.close(code, reason.slice(0, 120));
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

  function finishSuccess(text: string): void {
    if (terminal || canceled) return;
    noteResponse(ws, "server.final");
    emitFinalOnce(text);
    closeClient(1000, "final");
  }

  function finishFailure(message: string, code: string | number, closeReason: string): void {
    if (terminal || canceled) return;
    const safeMessage = sanitizeSensitive(message, secrets);
    noteResponse(ws, "server.error");
    emitErrorOnce(safeMessage, code);
    closeClient(1000, closeReason);
  }

  function handleServerBinary(bytes: Uint8Array): void {
    if (terminal || canceled) return;
    if (bytes.length < 8) return;
    const headerSizeBytes = (bytes[0] & 0x0f) * 4;
    const msgType = (bytes[1] >> 4) & 0x0f;
    const flags = bytes[1] & 0x0f;
    const serialization = (bytes[2] >> 4) & 0x0f;
    const compression = bytes[2] & 0x0f;
    let offset = headerSizeBytes;

    if (msgType === MSG_TYPE_FULL_SERVER_RESP) {
      if (bytes.length < offset + 4) return;
      offset += 4;
      if (bytes.length < offset + 4) return;
      const payloadSize = readUInt32BE(bytes, offset);
      offset += 4;
      if (bytes.length < offset + payloadSize) return;
      let payload: Uint8Array = bytes.slice(offset, offset + payloadSize);
      if (compression === COMPRESS_GZIP) {
        payload = tryGunzip(payload);
      }
      if (serialization !== SERIALIZE_JSON) return;
      const text = parseResultTextFromBytes(payload);
      const isFinal = (flags & SERVER_FINAL_MASK) === SERVER_FINAL_MASK;
      if (finishing && !isFinal) return;
      if (isFinal) {
        finishSuccess(text);
      } else if (text.trim().length > 0) {
        emitPartial(text);
      }
      return;
    }

    if (msgType === MSG_TYPE_ERROR_SERVER) {
      if (bytes.length < offset + 8) return;
      const code = readUInt32BE(bytes, offset);
      const size = readUInt32BE(bytes, offset + 4);
      const start = offset + 8;
      const end = Math.min(start + size, bytes.length);
      let rawMessage = "";
      try {
        rawMessage = host.codec.utf8Decode(bytes.slice(start, end));
      } catch (_) {
        rawMessage = "";
      }
      const lowerMessage = rawMessage.toLowerCase();
      if (
        code === 45000000 &&
        (lowerMessage.includes("decode ws request failed") || lowerMessage.includes("unable to decode"))
      ) {
        return;
      }
      const safeMessage = sanitizeSensitive(rawMessage, secrets);
      finishFailure(`ASR Error ${code}: ${safeMessage}`, code, "server_error");
    }
  }

  function sendLastFrameOnce(): void {
    if (lastFrameSent || terminal || canceled) return;
    const client = ws;
    if (!client) return;
    lastFrameSent = true;
    try {
      client.sendBinary(encodeLastAudioFrame());
    } catch (_) {
      finishFailure("WebSocket connection failed", "WEBSOCKET_CONNECT_FAILED", "finish_error");
    }
  }

  function handleSocketError(message: string): void {
    if (terminal || canceled) return;
    const client = ws;
    ws = null;
    ready = false;
    noteResponse(client, "socket.error");
    const detail = sanitizeSensitive(message.trim(), secrets);
    emitErrorOnce(
      detail.length > 0 ? detail : "WebSocket connection failed",
      "WEBSOCKET_CONNECT_FAILED",
    );
  }

  function handleSocketClose(_code: number, reason: string): void {
    const client = ws;
    ws = null;
    ready = false;
    if (terminal || canceled) return;
    noteResponse(client, "socket.closed_without_final");
    const detail = sanitizeSensitive(reason.trim(), secrets);
    emitErrorOnce(
      detail.length > 0 ? `WebSocket closed before final result: ${detail}` : "WebSocket closed before final result",
      "closed_without_final",
    );
  }

  const transport: AudioTransportMode = {
    type: "binary_gzip_frame",
    header: [0x11, 0x20, 0x01, 0x00],
  };

  return {
    async start(): Promise<void> {
      if (terminal || canceled) return;
      const missing = missingCredentialMessage(creds);
      if (missing !== null) {
        emitErrorOnce(missing, missingCredentialCode(creds));
        return;
      }
      const fullJson = buildFullClientRequestJson(
        creds,
        ddcEnabled,
        nonstreamEnabled,
        vadEnabled,
        language,
        ctx,
      );
      const connectId = host.crypto.uuid();
      connecting = true;
      let client: WsClient;
      try {
        client = await host.ws.connect({
          url: WS_URL,
          headers: buildWsHeaders(creds, model.resourceId, connectId),
          audioTransport: transport,
          deferAudioUntilReady: true,
          onBinaryMessage: (bytes) => handleServerBinary(bytes),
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
      try {
        client.sendBinary(encodeFullClientFrame(fullJson));
        client.setAudioReady(true);
        ready = true;
      } catch (_) {
        finishFailure("WebSocket connection failed", "WEBSOCKET_CONNECT_FAILED", "config_error");
        return;
      }
      if (finishing) {
        sendLastFrameOnce();
      }
    },

    finish(): Promise<void> {
      if (terminal || canceled) return Promise.resolve();
      if (finishPromise) return finishPromise;
      finishing = true;
      finishPromise = new Promise<void>((resolve) => {
        finishResolver = resolve;
      });
      if (ws !== null && ready) {
        sendLastFrameOnce();
      } else if (!connecting && ws === null) {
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
    value: "doubao_streaming_v2",
    label: localized(
      "Doubao streaming speech recognition 2.0",
      "豆包流式语音识别 2.0",
      "豆包串流語音辨識 2.0",
      "Doubaoストリーミング音声認識 2.0",
      "التعرّف الصوتي المتدفق من Doubao 2.0",
    ),
  },
  {
    value: "doubao_streaming_v1",
    label: localized(
      "Doubao streaming speech recognition 1.0",
      "豆包流式语音识别 1.0",
      "豆包串流語音辨識 1.0",
      "Doubaoストリーミング音声認識 1.0",
      "التعرّف الصوتي المتدفق من Doubao 1.0",
    ),
  },
  {
    value: "doubao_file_v2",
    label: localized(
      "Doubao standard file recognition 2.0",
      "豆包普通文件识别 2.0",
      "豆包普通檔案辨識 2.0",
      "Doubao標準ファイル認識 2.0",
      "تعرّف ملفات Doubao القياسي 2.0",
    ),
  },
  {
    value: "doubao_file_v1",
    label: localized(
      "Doubao standard file recognition 1.0",
      "豆包普通文件识别 1.0",
      "豆包普通檔案辨識 1.0",
      "Doubao標準ファイル認識 1.0",
      "تعرّف ملفات Doubao القياسي 1.0",
    ),
  },
  {
    value: "doubao_file_turbo_v1",
    label: localized(
      "Doubao turbo file recognition 1.0",
      "豆包极速文件识别 1.0",
      "豆包極速檔案辨識 1.0",
      "Doubao高速ファイル認識 1.0",
      "تعرّف ملفات Doubao السريع 1.0",
    ),
  },
];

const LANGUAGE_OPTIONS: SelectOption[] = [
  {
    value: AUTO_LANGUAGE,
    label: localized(
      "Auto (Chinese/English + dialects)",
      "自动（中英文与方言）",
      "自動（中英文與方言）",
      "自動（中国語/英語+方言）",
      "تلقائي (صيني/إنجليزي + لهجات)",
    ),
  },
  {
    value: "yue-CN",
    label: localized(
      "Cantonese (yue-CN)",
      "粤语 (yue-CN)",
      "粵語 (yue-CN)",
      "広東語 (yue-CN)",
      "الكانتونية (yue-CN)",
    ),
  },
  {
    value: "en-US",
    label: localized(
      "English (en-US)",
      "英语 (en-US)",
      "英語 (en-US)",
      "英語 (en-US)",
      "الإنجليزية (en-US)",
    ),
  },
  {
    value: "ja-JP",
    label: localized(
      "Japanese (ja-JP)",
      "日语 (ja-JP)",
      "日語 (ja-JP)",
      "日本語 (ja-JP)",
      "اليابانية (ja-JP)",
    ),
  },
  {
    value: "id-ID",
    label: localized(
      "Indonesian (id-ID)",
      "印尼语 (id-ID)",
      "印尼語 (id-ID)",
      "インドネシア語 (id-ID)",
      "الإندونيسية (id-ID)",
    ),
  },
  {
    value: "es-MX",
    label: localized(
      "Spanish (es-MX)",
      "西班牙语 (es-MX)",
      "西班牙語 (es-MX)",
      "スペイン語 (es-MX)",
      "الإسبانية (es-MX)",
    ),
  },
  {
    value: "pt-BR",
    label: localized(
      "Portuguese (pt-BR)",
      "葡萄牙语 (pt-BR)",
      "葡萄牙語 (pt-BR)",
      "ポルトガル語 (pt-BR)",
      "البرتغالية (pt-BR)",
    ),
  },
  {
    value: "de-DE",
    label: localized(
      "German (de-DE)",
      "德语 (de-DE)",
      "德語 (de-DE)",
      "ドイツ語 (de-DE)",
      "الألمانية (de-DE)",
    ),
  },
  {
    value: "fr-FR",
    label: localized(
      "French (fr-FR)",
      "法语 (fr-FR)",
      "法語 (fr-FR)",
      "フランス語 (fr-FR)",
      "الفرنسية (fr-FR)",
    ),
  },
  {
    value: "ko-KR",
    label: localized(
      "Korean (ko-KR)",
      "韩语 (ko-KR)",
      "韓語 (ko-KR)",
      "韓国語 (ko-KR)",
      "الكورية (ko-KR)",
    ),
  },
  {
    value: "fil-PH",
    label: localized(
      "Filipino (fil-PH)",
      "菲律宾语 (fil-PH)",
      "菲律賓語 (fil-PH)",
      "フィリピン語 (fil-PH)",
      "الفلبينية (fil-PH)",
    ),
  },
  {
    value: "ms-MY",
    label: localized(
      "Malay (ms-MY)",
      "马来语 (ms-MY)",
      "馬來語 (ms-MY)",
      "マレー語 (ms-MY)",
      "الماليزية (ms-MY)",
    ),
  },
  {
    value: "th-TH",
    label: localized(
      "Thai (th-TH)",
      "泰语 (th-TH)",
      "泰語 (th-TH)",
      "タイ語 (th-TH)",
      "التايلاندية (th-TH)",
    ),
  },
  {
    value: "ar-SA",
    label: localized(
      "Arabic (ar-SA)",
      "阿拉伯语 (ar-SA)",
      "阿拉伯語 (ar-SA)",
      "アラビア語 (ar-SA)",
      "العربية (ar-SA)",
    ),
  },
];

const configSchema: ConfigFieldSpec[] = [
  {
    key: "useNewAuth",
    type: "switch",
    role: "runtime_option",
    defaultValue: false,
    label: localized(
      "Use new authentication method",
      "使用新版鉴权方式",
      "使用新版鑑權方式",
      "新しい認証方式を使用",
      "استخدام طريقة المصادقة الجديدة",
    ),
    explainer: {
      offDesc: localized(
        "Uses the classic App Key / Access Key authentication.",
        "使用经典的 App Key / Access Key 鉴权方式。",
        "使用經典的 App Key / Access Key 鑑權方式。",
        "従来の App Key / Access Key 認証を使用します。",
        "يستخدم مصادقة App Key / Access Key التقليدية.",
      ),
      onDesc: localized(
        "Uses the newer X-Api-Key authentication. Choose the method that matches your Volcano Engine console credentials.",
        "使用较新的 X-Api-Key 鉴权方式。请选择与火山引擎控制台凭证一致的方式。",
        "使用較新的 X-Api-Key 鑑權方式。請選擇與火山引擎控制台憑證一致的方式。",
        "新しい X-Api-Key 認証を使用します。Volcano Engine コンソールの認証情報に合う方式を選んでください。",
        "يستخدم مصادقة X-Api-Key الأحدث. اختر الطريقة التي تطابق بيانات اعتماد وحدة تحكم Volcano Engine.",
      ),
    },
  },
  {
    key: "apiKey",
    type: "secret",
    role: "credential",
    required: true,
    defaultValue: "",
    visibleWhen: { field: "useNewAuth", equals: true },
    label: localized("X-Api-Key", "X-Api-Key", "X-Api-Key", "X-Api-Key", "X-Api-Key"),
  },
  {
    key: "appKey",
    type: "text",
    role: "credential",
    required: true,
    defaultValue: "",
    visibleWhen: { field: "useNewAuth", equals: false },
    label: localized(
      "X-Api-App-Key",
      "X-Api-App-Key",
      "X-Api-App-Key",
      "X-Api-App-Key",
      "X-Api-App-Key",
    ),
  },
  {
    key: "accessKey",
    type: "secret",
    role: "credential",
    required: true,
    defaultValue: "",
    visibleWhen: { field: "useNewAuth", equals: false },
    label: localized(
      "X-Api-Access-Key",
      "X-Api-Access-Key",
      "X-Api-Access-Key",
      "X-Api-Access-Key",
      "X-Api-Access-Key",
    ),
  },
  {
    key: "model",
    type: "select",
    role: "model",
    required: true,
    defaultValue: DEFAULT_MODEL_ID,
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
    key: "ddcEnabled",
    type: "switch",
    role: "runtime_option",
    defaultValue: true,
    label: localized(
      "Enable semantic smoothing (experimental)",
      "启用语义顺滑（实验性）",
      "啟用語義順滑（實驗性）",
      "セマンティックスムージングを有効化（実験的）",
      "تفعيل التنعيم الدلالي (تجريبي)",
    ),
    explainer: {
      offDesc: localized(
        "Outputs raw recognition results without additional processing.",
        "输出原始识别结果，不做额外处理。",
        "輸出原始識別結果，不做額外處理。",
        "追加処理なしで生の認識結果を出力します。",
        "يُخرج نتائج التعرّف الخام دون معالجة إضافية.",
      ),
      onDesc: localized(
        "Enables semantic smoothing to automatically optimize expression and formatting of recognition results. Experimental feature.",
        "启用语义顺滑，自动优化识别结果的表达和格式。实验性功能。",
        "啟用語義順滑，自動最佳化識別結果的表達和格式。實驗性功能。",
        "意味スムージングを有効にして、認識結果の表現と書式設定を自動的に最適化します。実験的機能です。",
        "يفعّل التنعيم الدلالي لتحسين التعبير والتنسيق تلقائياً. ميزة تجريبية.",
      ),
    },
  },
  {
    key: "nonstreamEnabled",
    type: "switch",
    role: "runtime_option",
    defaultValue: true,
    visibleWhen: { field: "model", in: STREAMING_MODEL_IDS },
    label: localized(
      "Enable two-pass recognition (experimental)",
      "启用二遍识别（实验性）",
      "啟用二遍識別（實驗性）",
      "2パス認識を有効化（実験的）",
      "تفعيل التعرّف بمرورتين (تجريبي)",
    ),
    explainer: {
      offDesc: localized(
        "Uses only the first-pass streaming result. Text returns directly, without a second correction pass.",
        "只使用流式识别的第一遍结果，文字返回更直接，但不会再进行二次修正。",
        "只使用串流辨識的第一遍結果，文字回傳較直接，但不會再進行第二次修正。",
        "ストリーミング認識の1回目の結果のみを使用し、2回目の修正は行いません。",
        "يستخدم نتيجة البث الأولى فقط. يُعاد النص مباشرة دون مرور تصحيح ثانٍ.",
      ),
      onDesc: localized(
        "The provider performs a second correction pass on the streaming result. Final text may improve, but interim text may change.",
        "服务端会对流式识别结果再进行一次修正，最终文字可能更准确，但中间结果可能发生变化。",
        "服務端會對串流辨識結果再進行一次修正，最終文字可能更準確，但中間結果可能發生變化。",
        "サービス側がストリーミング結果をもう一度修正します。最終結果が改善する場合がありますが、途中の文字は変わることがあります。",
        "ينفّذ المزود مرور تصحيح ثانٍ على نتيجة البث. قد يتحسّن النص النهائي، وقد يتغيّر النص المؤقت.",
      ),
    },
  },
  {
    key: "vadEnabled",
    type: "switch",
    role: "runtime_option",
    defaultValue: false,
    visibleWhen: { field: "model", in: STREAMING_MODEL_IDS },
    label: localized(
      "Enable VAD segmentation (experimental)",
      "启用 VAD 分句（实验性）",
      "啟用 VAD 分句（實驗性）",
      "VADセグメンテーションを有効化（実験的）",
      "تفعيل تقسيم VAD (تجريبي)",
    ),
    explainer: {
      offDesc: localized(
        "The recording is recognized continuously without automatic segmentation based on speech and pauses.",
        "整段录音会连续识别，不根据说话和停顿自动分段。",
        "整段錄音會連續辨識，不根據說話與停頓自動分段。",
        "録音全体を連続して認識し、発話と間に基づく自動分割は行いません。",
        "يُتعرّف على التسجيل بشكل مستمر دون تقسيم تلقائي حسب الكلام والتوقفات.",
      ),
      onDesc: localized(
        "The recording is automatically segmented based on speech and pauses, which may make long results easier to read. Results depend on the audio and provider.",
        "会根据说话和停顿自动分段，长录音可能更容易阅读；实际效果取决于音频和服务端。",
        "會根據說話與停頓自動分段，長錄音可能更容易閱讀；實際效果取決於音訊與服務端。",
        "発話と間に基づいて自動分割します。長い結果が読みやすくなる場合がありますが、効果は音声とサービス側によって異なります。",
        "يُقسَّم التسجيل تلقائياً حسب الكلام والتوقفات، مما قد يسهّل قراءة النتائج الطويلة. النتيجة تعتمد على الصوت والمزود.",
      ),
    },
  },
  {
    key: "language",
    type: "select",
    role: "language",
    required: true,
    defaultValue: AUTO_LANGUAGE,
    visibleWhen: { field: "model", in: STREAMING_MODEL_IDS },
    options: LANGUAGE_OPTIONS,
    label: localized(
      "Recognition language",
      "识别语言",
      "辨識語言",
      "認識言語",
      "لغة التعرّف",
    ),
  },
  {
    key: "volc_get_key_guide",
    type: "action_link",
    url: {
      default: "https://bibi.brycewg.com/docs/en/getting-started/asr-providers#volcengine",
      "zh-CN": "https://bibi.brycewg.com/docs/getting-started/asr-providers#火山引擎-volcengine",
      "zh-TW": "https://bibi.brycewg.com/docs/getting-started/asr-providers#火山引擎-volcengine",
      zh: "https://bibi.brycewg.com/docs/getting-started/asr-providers#火山引擎-volcengine",
    },
    label: {
      default: "View Configuration Guide",
      "zh-CN": "去查看配置教程",
      "zh-TW": "去查看配置教學",
      ja: "設定ガイドを表示",
      ar: "عرض دليل الإعداد",
    },
  },
];

const plugin: AsrPlugin = {
  manifest: {
    id: "volc",
    name: localized("Volcano Engine", "豆包语音", "豆包語音", "Volcano Engine", "Volcano Engine"),
    description: localized(
      "Volcano Engine / Doubao speech recognition (streaming WebSocket, standard file submit/query, and turbo flash file recognition).",
      "火山引擎 / 豆包语音识别（流式 WebSocket、普通文件提交/查询与极速文件识别）。",
      "火山引擎 / 豆包語音辨識（串流 WebSocket、普通檔案提交/查詢與極速檔案辨識）。",
      "Volcano Engine / Doubao 音声認識（ストリーミング WebSocket、標準ファイルの送信/照会、高速ファイル認識）。",
      "التعرّف على الكلام عبر Volcano Engine / Doubao (بث WebSocket، وإرسال/استعلام الملفات القياسي، وتعرّف الملفات السريع).",
    ),
    version: "1.1.0",
    minApiVersion: 1,
    tags: ["online", "recommended", "streaming", "non_streaming", "chinese_dialect", "accurate"],
    capabilities: ["batch", "streaming", "backup_candidate", "hotwords", "context_prompt"],
    allowedDomains: ["openspeech.bytedance.com"],
    batchAudioFormat: "wav_16k_mono",
    streamSampleRate: SAMPLE_RATE,
    streamFrameMs: 200,
    logRedaction: {
      sensitiveHeaders: ["x-api-key", "x-api-access-key", "x-api-app-key"],
    },
    recordedAudioReplay: {
      rules: [
        {
          when: { field: "model", in: ["", "doubao_streaming_v2"] },
          mode: "mapped_fallback",
          fallbackModel: "doubao_file_v2",
          fallbackModelLabel: localized(
            "Doubao standard file recognition 2.0",
            "豆包普通文件识别 2.0",
            "豆包普通檔案辨識 2.0",
            "Doubao標準ファイル認識 2.0",
            "تعرّف ملفات Doubao القياسي 2.0",
          ),
          notice: localized(
            "Recording re-recognition fallback: supported. Will use “Doubao standard file recognition 2.0”",
            "录音重识别回退：支持，将使用“豆包普通文件识别 2.0”",
            "錄音重新辨識回退：支援，將使用「豆包普通檔案辨識 2.0」",
            "録音の再認識フォールバック：対応済み。「Doubao標準ファイル認識 2.0」を使用します",
            "الرجوع لإعادة التعرّف من التسجيل: مدعوم، وسيُستخدم “تعرّف ملفات Doubao القياسي 2.0”",
          ),
        },
        {
          when: { field: "model", equals: "doubao_streaming_v1" },
          mode: "mapped_fallback",
          fallbackModel: "doubao_file_turbo_v1",
          fallbackModelLabel: localized(
            "Doubao turbo file recognition 1.0",
            "豆包极速文件识别 1.0",
            "豆包極速檔案辨識 1.0",
            "Doubao高速ファイル認識 1.0",
            "تعرّف ملفات Doubao السريع 1.0",
          ),
          notice: localized(
            "Recording re-recognition fallback: supported. Will use “Doubao turbo file recognition 1.0”",
            "录音重识别回退：支持，将使用“豆包极速文件识别 1.0”",
            "錄音重新辨識回退：支援，將使用「豆包極速檔案辨識 1.0」",
            "録音の再認識フォールバック：対応済み。「Doubao高速ファイル認識 1.0」を使用します",
            "الرجوع لإعادة التعرّف من التسجيل: مدعوم، وسيُستخدم “تعرّف ملفات Doubao السريع 1.0”",
          ),
        },
        {
          when: { field: "model", in: ["doubao_file_v2", "doubao_file_v1", "doubao_file_turbo_v1"] },
          mode: "direct_file",
        },
      ],
      defaultMode: "unsupported",
    },
    configSchema,
  },

  resolveMode(ctx: AsrSessionContext): "batch" | "streaming" {
    return resolveModel(ctx).streaming ? "streaming" : "batch";
  },

  resolveAudioSpec(_ctx: AsrSessionContext): AudioSpecOverride {
    return {
      batchFormat: "wav_16k_mono",
      compressedBatchFormat: "ogg_opus_16k",
      streamSampleRate: SAMPLE_RATE,
    };
  },

  async recognize(audio: AudioHandle, ctx: AsrSessionContext): Promise<BatchRecognizeResult> {
    const creds = readCredentials(ctx);
    if (missingCredentialMessage(creds) !== null) {
      return missingCredentialResult(creds);
    }
    const model = resolveModel(ctx);
    if (model.protocol === "standard_file") {
      return recognizeStandardFile(audio, ctx, model, creds);
    }
    return recognizeTurboFile(audio, ctx, model, creds);
  },

  createStreamSession(ctx: AsrSessionContext, emitter: StreamEmitter): StreamSession {
    return createStreamSession(ctx, emitter);
  },
};

export default plugin;
