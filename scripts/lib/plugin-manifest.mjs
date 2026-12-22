// Strict manifest validation mirroring the host ASR plugin manifest reader (API v1).

export const PLUGIN_API_VERSION = 1;
export const PLUGIN_SOURCE_MAX_BYTES = 2 * 1024 * 1024;

export const PLUGIN_ID_REGEX = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const SEMVER_REGEX =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

const NATIVE_RESERVED_IDS = new Set([
  "sensevoice",
  "funasr_nano",
  "qwen3_asr",
  "parakeet",
  "giga_am",
  "firered_asr",
  "x_asr",
  "siliconflow_free",
]);

const DISPLAY_TAGS = new Set([
  "online",
  "recommended",
  "streaming",
  "non_streaming",
  "custom",
  "chinese_dialect",
  "russian",
  "accurate",
]);

const CAPABILITIES = new Set([
  "batch",
  "streaming",
  "backup_candidate",
  "hotwords",
  "context_prompt",
  "language_hint",
  "voice_edit_native",
  "multi_profile",
]);

const AUDIO_FORMATS = new Set([
  "pcm_16k_mono",
  "pcm_24k_mono",
  "wav_16k_mono",
  "ogg_opus_16k",
  "mp3_16k",
  "aac_adts_16k",
  "m4a_aac_16k",
]);

const FIELD_TYPES = new Set([
  "text",
  "secret",
  "secret_list",
  "select",
  "multi_select",
  "switch",
  "int",
  "slider",
  "action_link",
]);

const FIELD_ROLES = new Set([
  "credential",
  "endpoint",
  "model",
  "language",
  "prompt",
  "streaming_toggle",
  "runtime_option",
]);

const DOMAIN_CHARS_REGEX = /^[a-z0-9.-]+$/;
const DOMAIN_LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const HEADER_NAME_REGEX = /^[a-z0-9!#$%&'*+\-.^_`|~]+$/;

export function isPlainObject(value) {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function validatePluginId(value, path) {
  if (typeof value !== "string") fail(path, "must be a string");
  if (!PLUGIN_ID_REGEX.test(value)) fail(path, "must match the provider id format");
  return value;
}

export function validateManifest(manifest, label = "manifest") {
  const root = label;
  if (!isPlainObject(manifest)) fail(root, "must be a plain JSON object");

  const id = validatePluginId(required(manifest, "id", `${root}.id`), `${root}.id`);
  if (NATIVE_RESERVED_IDS.has(id)) {
    fail(`${root}.id`, `'${id}' is reserved by a native built-in provider`);
  }

  if ("pluginType" in manifest) {
    const value = manifest.pluginType;
    if (value !== "asr") fail(`${root}.pluginType`, 'must be "asr"');
  }

  if ("legacyIds" in manifest) {
    const legacyIds = expectArray(manifest.legacyIds, `${root}.legacyIds`);
    const seen = new Set();
    legacyIds.forEach((item, index) => {
      const itemPath = `${root}.legacyIds[${index}]`;
      const legacyId = validatePluginId(item, itemPath);
      if (legacyId === id) fail(itemPath, "cannot repeat the canonical id");
      if (seen.has(legacyId)) fail(itemPath, "must be unique");
      seen.add(legacyId);
    });
  }

  validateLocalized(required(manifest, "name", `${root}.name`), `${root}.name`, true);
  if ("description" in manifest) {
    validateLocalized(manifest.description, `${root}.description`, false);
  }
  if ("author" in manifest && typeof manifest.author !== "string") {
    fail(`${root}.author`, "must be a string");
  }
  if ("homepage" in manifest && typeof manifest.homepage !== "string") {
    fail(`${root}.homepage`, "must be a string");
  }

  const version = expectString(required(manifest, "version", `${root}.version`), `${root}.version`);
  if (!SEMVER_REGEX.test(version)) fail(`${root}.version`, "must be a valid SemVer version");

  const minApiVersion = expectInt(required(manifest, "minApiVersion", `${root}.minApiVersion`), `${root}.minApiVersion`);
  if (minApiVersion !== PLUGIN_API_VERSION) {
    fail(`${root}.minApiVersion`, `must equal the supported plugin API version ${PLUGIN_API_VERSION}`);
  }

  if ("tags" in manifest) {
    const tags = expectArray(manifest.tags, `${root}.tags`);
    tags.forEach((tag, index) => {
      const tagPath = `${root}.tags[${index}]`;
      if (typeof tag !== "string" || !DISPLAY_TAGS.has(tag)) {
        fail(tagPath, "is not a supported display tag");
      }
    });
  }

  const capabilities = expectArray(
    required(manifest, "capabilities", `${root}.capabilities`),
    `${root}.capabilities`,
  );
  const capabilitySet = new Set();
  capabilities.forEach((capability, index) => {
    const path = `${root}.capabilities[${index}]`;
    if (typeof capability !== "string" || !CAPABILITIES.has(capability)) {
      fail(path, "is not a supported capability");
    }
    capabilitySet.add(capability);
  });

  const allowedDomains = expectArray(
    required(manifest, "allowedDomains", `${root}.allowedDomains`),
    `${root}.allowedDomains`,
  );
  allowedDomains.forEach((domain, index) => {
    const path = `${root}.allowedDomains[${index}]`;
    const message = allowedDomainError(domain);
    if (message) fail(path, message);
  });

  if ("allowUserConfiguredEndpointHost" in manifest && typeof manifest.allowUserConfiguredEndpointHost !== "boolean") {
    fail(`${root}.allowUserConfiguredEndpointHost`, "must be a boolean");
  }

  if ("batchAudioFormat" in manifest) {
    const value = manifest.batchAudioFormat;
    if (typeof value !== "string" || !AUDIO_FORMATS.has(value)) {
      fail(`${root}.batchAudioFormat`, "is not a supported audio format");
    }
  }
  if ("streamSampleRate" in manifest) {
    const rate = expectInt(manifest.streamSampleRate, `${root}.streamSampleRate`);
    if (rate !== 16000 && rate !== 24000) fail(`${root}.streamSampleRate`, "must be 16000 or 24000");
  }
  if ("streamFrameMs" in manifest) {
    const frameMs = expectInt(manifest.streamFrameMs, `${root}.streamFrameMs`);
    if (frameMs < 40 || frameMs > 500) fail(`${root}.streamFrameMs`, "must be between 40 and 500");
  }
  if ("logRedaction" in manifest) {
    validateLogRedaction(manifest.logRedaction, `${root}.logRedaction`);
  }

  const schema = expectArray(
    required(manifest, "configSchema", `${root}.configSchema`),
    `${root}.configSchema`,
  );
  const rawFields = schema.map((field, index) => {
    const path = `${root}.configSchema[${index}]`;
    if (!isPlainObject(field)) fail(path, "must be a JSON object");
    const key = expectNonBlankString(required(field, "key", `${path}.key`), `${path}.key`);
    return { field, key, path };
  });
  const keys = new Set();
  rawFields.forEach(({ key, path }) => {
    if (keys.has(key)) fail(`${path}.key`, "must be unique within configSchema");
    keys.add(key);
  });
  rawFields.forEach(({ field, path }) => validateConfigField(field, path, keys));

  return {
    id,
    version,
    capabilities: capabilitySet,
  };
}

function validateLogRedaction(value, path) {
  if (!isPlainObject(value)) fail(path, "must be a JSON object");
  if ("redactPath" in value && typeof value.redactPath !== "boolean") {
    fail(`${path}.redactPath`, "must be a boolean");
  }
  if ("redactErrorBody" in value && typeof value.redactErrorBody !== "boolean") {
    fail(`${path}.redactErrorBody`, "must be a boolean");
  }
  if ("sensitiveHeaders" in value) {
    const headers = expectArray(value.sensitiveHeaders, `${path}.sensitiveHeaders`);
    headers.forEach((header, index) => {
      const headerPath = `${path}.sensitiveHeaders[${index}]`;
      const normalized = expectString(header, headerPath).toLowerCase();
      if (!HEADER_NAME_REGEX.test(normalized)) {
        fail(headerPath, "must be a valid HTTP header name");
      }
    });
  }
}

function validateConfigField(field, path, allKeys) {
  const type = expectString(required(field, "type", `${path}.type`), `${path}.type`);
  if (!FIELD_TYPES.has(type)) fail(`${path}.type`, "is not a supported config field type");

  validateLocalized(required(field, "label", `${path}.label`), `${path}.label`, true);
  if ("description" in field) validateLocalized(field.description, `${path}.description`, false);
  if ("placeholder" in field) validateLocalized(field.placeholder, `${path}.placeholder`, false);

  if ("role" in field) {
    const role = field.role;
    if (typeof role !== "string" || !FIELD_ROLES.has(role)) {
      fail(`${path}.role`, "is not a supported config field role");
    }
  }
  if ("required" in field && typeof field.required !== "boolean") {
    fail(`${path}.required`, "must be a boolean");
  }
  if ("defaultValue" in field) {
    validateDefaultValue(type, field.defaultValue, `${path}.defaultValue`);
  }
  if ("multiline" in field && typeof field.multiline !== "boolean") {
    fail(`${path}.multiline`, "must be a boolean");
  }
  if ("regex" in field) {
    const pattern = expectString(field.regex, `${path}.regex`, true);
    try {
      // Host validates with Kotlin Regex; reject malformed patterns early too.
      new RegExp(pattern);
    } catch (_) {
      fail(`${path}.regex`, "must be a valid regular expression");
    }
  }

  if ("options" in field) {
    const options = expectArray(field.options, `${path}.options`);
    const seen = new Set();
    options.forEach((option, index) => {
      const optionPath = `${path}.options[${index}]`;
      if (!isPlainObject(option)) fail(optionPath, "must be a JSON object");
      const value = expectNonBlankString(required(option, "value", `${optionPath}.value`), `${optionPath}.value`);
      if (seen.has(value)) fail(`${optionPath}.value`, "must be unique within options");
      seen.add(value);
      validateLocalized(required(option, "label", `${optionPath}.label`), `${optionPath}.label`, true);
      if ("description" in option) {
        validateLocalized(option.description, `${optionPath}.description`, false);
      }
    });
  }
  if ("allowCustom" in field && typeof field.allowCustom !== "boolean") {
    fail(`${path}.allowCustom`, "must be a boolean");
  }
  if ("customPlaceholder" in field) {
    validateLocalized(field.customPlaceholder, `${path}.customPlaceholder`, false);
  }
  if ("maxSelection" in field) {
    if (expectInt(field.maxSelection, `${path}.maxSelection`) <= 0) {
      fail(`${path}.maxSelection`, "must be greater than 0");
    }
  }
  if (type === "slider") {
    const { min, max, step, defaultValue } = field;
    if (![min, max, step, defaultValue].every(Number.isFinite)) {
      fail(path, "slider requires numeric min, max, step, and defaultValue");
    }
    const intervals = (max - min) / step;
    const count = Math.round(intervals);
    if (step <= 0 || count < 1 || count > 10_000 || Math.abs(intervals - count) > 1e-8) {
      fail(path, "slider range must have 1 to 10000 whole steps");
    }
    if (defaultValue < min || defaultValue > max) fail(`${path}.defaultValue`, "must be in the slider range");
  } else {
    const min = "min" in field ? expectInt(field.min, `${path}.min`) : null;
    const max = "max" in field ? expectInt(field.max, `${path}.max`) : null;
    if (min !== null && max !== null && min > max) {
      fail(`${path}.min`, "must be less than or equal to max");
    }
    if ("step" in field && expectInt(field.step, `${path}.step`) <= 0) {
      fail(`${path}.step`, "must be greater than 0");
    }
  }

  if ("explainer" in field) {
    const explainer = field.explainer;
    const explainerPath = `${path}.explainer`;
    if (!isPlainObject(explainer)) fail(explainerPath, "must be a JSON object");
    if ("title" in explainer) {
      validateLocalized(explainer.title, `${explainerPath}.title`, true);
    }
    validateLocalized(required(explainer, "offDesc", `${explainerPath}.offDesc`), `${explainerPath}.offDesc`, true);
    validateLocalized(required(explainer, "onDesc", `${explainerPath}.onDesc`), `${explainerPath}.onDesc`, true);
  }
  if ("url" in field) expectString(field.url, `${path}.url`, true);

  if ("visibleWhen" in field) {
    const branches = field.visibleWhen;
    const conditionPath = `${path}.visibleWhen`;
    if (Array.isArray(branches)) {
      branches.forEach((condition, index) => validateCondition(condition, `${conditionPath}[${index}]`, allKeys));
    } else {
      validateCondition(branches, conditionPath, allKeys);
    }
  }
  if ("maxSelectionWhen" in field) {
    const limit = field.maxSelectionWhen;
    const limitPath = `${path}.maxSelectionWhen`;
    if (type !== "multi_select") fail(limitPath, "requires a multi_select field");
    if (!isPlainObject(limit)) fail(limitPath, "must be a JSON object");
    const countPath = `${limitPath}.count`;
    if (expectInt(required(limit, "count", countPath), countPath) <= 0) {
      fail(countPath, "must be greater than 0");
    }
    const whenPath = `${limitPath}.when`;
    validateCondition(required(limit, "when", whenPath), whenPath, allKeys);
  }
}

function validateCondition(condition, conditionPath, allKeys) {
  if (!isPlainObject(condition)) fail(conditionPath, "must be a JSON object");
  const fieldKey = expectNonBlankString(
    required(condition, "field", `${conditionPath}.field`),
    `${conditionPath}.field`,
  );
  if (!allKeys.has(fieldKey)) {
    fail(`${conditionPath}.field`, "must reference a key declared in configSchema");
  }
  if ("equals" in condition) validatePrimitive(condition.equals, `${conditionPath}.equals`);
  if ("notEquals" in condition) validatePrimitive(condition.notEquals, `${conditionPath}.notEquals`);
  if ("in" in condition) {
    const values = expectArray(condition.in, `${conditionPath}.in`);
    values.forEach((item, index) => validatePrimitive(item, `${conditionPath}.in[${index}]`));
  }
  if ("custom" in condition && typeof condition.custom !== "boolean") {
    fail(`${conditionPath}.custom`, "must be a boolean");
  }
}

function validateDefaultValue(type, value, path) {
  switch (type) {
    case "text":
    case "secret":
    case "select":
    case "action_link":
      if (typeof value !== "string") fail(path, `does not match the field type '${type}'`);
      return;
    case "secret_list":
    case "multi_select":
      if (!Array.isArray(value)) fail(path, `does not match the field type '${type}'`);
      value.forEach((item, index) => expectString(item, `${path}[${index}]`, true));
      return;
    case "switch":
      if (typeof value !== "boolean") fail(path, "does not match the field type 'switch'");
      return;
    case "int":
    case "slider":
      if (typeof value !== "number" || !Number.isFinite(value)) {
        fail(path, `does not match the field type '${type}'`);
      }
      return;
    default:
      fail(path, "contains an unsupported value");
  }
}

function validatePrimitive(value, path) {
  if (typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number" && Number.isFinite(value)) return;
  fail(path, "must be a string, number, or boolean");
}

function validateLocalized(value, path, requireVisible) {
  if (typeof value === "string") {
    if (requireVisible && value.trim().length === 0) fail(path, "must not be blank");
    return;
  }
  if (!isPlainObject(value)) fail(path, "must be a string or localized text object");
  const defaultValue = required(value, "default", `${path}.default`);
  if (typeof defaultValue !== "string") fail(`${path}.default`, "must be a string");
  if (requireVisible && defaultValue.trim().length === 0) fail(`${path}.default`, "must not be blank");
  for (const [key, item] of Object.entries(value)) {
    if (key === "default") continue;
    if (key.trim().length === 0) fail(path, "localized text language key must not be blank");
    if (typeof item !== "string") fail(`${path}.translations`, "must be a string");
  }
}

function allowedDomainError(raw) {
  if (typeof raw !== "string") return "must be a string";
  if (raw.length === 0 || raw !== raw.trim()) return "must be a domain without surrounding whitespace";
  const lower = raw.toLowerCase();
  const wildcard = lower.startsWith("*.");
  const host = wildcard ? lower.slice(2) : lower;
  if (host.length === 0 || host.length > 253 || !DOMAIN_CHARS_REGEX.test(host)) {
    return "must be a valid domain or wildcard domain";
  }
  if (host.startsWith(".") || host.endsWith(".") || host.includes("..")) {
    return "must be a valid domain or wildcard domain";
  }
  const labels = host.split(".");
  if (wildcard && labels.length < 2) return "wildcard domains must contain at least two labels";
  if (labels.some((label) => label.length > 63 || !DOMAIN_LABEL_REGEX.test(label))) {
    return "must be a valid domain or wildcard domain";
  }
  return null;
}

function required(obj, key, path) {
  if (!Object.prototype.hasOwnProperty.call(obj, key)) fail(path, "is required");
  return obj[key];
}

function expectArray(value, path) {
  if (!Array.isArray(value)) fail(path, "must be a JSON array");
  return value;
}

function expectString(value, path, allowBlank = false) {
  if (typeof value !== "string") fail(path, "must be a string");
  if (!allowBlank && value.trim().length === 0) fail(path, "must not be blank");
  return value;
}

function expectNonBlankString(value, path) {
  return expectString(value, path, false);
}

function expectInt(value, path) {
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
    fail(path, "must be an integer");
  }
  if (value < -2147483648 || value > 2147483647) fail(path, "must be a 32-bit integer");
  return value;
}

function fail(path, message) {
  throw new Error(`${path}: ${message}`);
}
