// Strict manifest validation mirroring the host ASR plugin manifest reader (API v1).

export const PLUGIN_API_VERSION = 1;
export const PLUGIN_SOURCE_MAX_BYTES = 2 * 1024 * 1024;

export const PLUGIN_ID_REGEX = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const SEMVER_REGEX =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

const NATIVE_RESERVED_IDS = new Set([
  "siliconflow_free",
]);

const DISPLAY_TAGS = new Set([
  "online",
  "local",
  "recommended",
  "streaming",
  "non_streaming",
  "pseudo_streaming",
  "custom",
  "chinese_dialect",
  "russian",
  "accurate",
]);

const CAPABILITIES = new Set([
  "batch",
  "streaming",
  "pseudo_streaming",
  "local",
  "backup_candidate",
  "hotwords",
  "precompiled_hotwords",
  "context_prompt",
  "language_hint",
  "voice_edit_native",
  "multi_profile",
]);

const PLUGIN_RUNTIMES = new Set(["js", "local_sherpa"]);
const LOCAL_SHERPA_ENGINES = new Set(["offline_sherpa", "x_asr_streaming"]);
const SHERPA_FIELD_TARGETS = new Set(["family", "model", "recognizer"]);
const SHERPA_SOURCE_KINDS = new Set(["file", "dir", "config", "const", "hotwords"]);
const SHERPA_CASTS = new Set(["string", "int", "float", "boolean"]);
const SHERPA_RUNTIME_CONFIG_KEYS = new Set([
  "numThreads",
  "keepAliveMinutes",
  "preloadEnabled",
  "pseudoStream",
]);
const SHA256_REGEX = /^[0-9a-f]{64}$/;
const VARIANT_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const CLASS_NAME_REGEX = /^[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)+$/;
const SAFE_SEGMENT_REGEX = /^[A-Za-z0-9._+-]+$/;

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

const RECORDED_AUDIO_REPLAY_MODES = new Set([
  "direct_file",
  "replay_stream",
  "mapped_fallback",
  "unsupported",
]);

const RECORDED_AUDIO_REPLAY_DEFAULT_MODES = new Set([
  "direct_file",
  "replay_stream",
  "unsupported",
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

  let runtime = "js";
  if ("runtime" in manifest) {
    runtime = expectString(manifest.runtime, `${root}.runtime`);
    if (!PLUGIN_RUNTIMES.has(runtime)) fail(`${root}.runtime`, 'must be "js" or "local_sherpa"');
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
  if ("releaseNotes" in manifest) {
    validateLocalizedReleaseNotes(manifest.releaseNotes, `${root}.releaseNotes`);
  }
  if ("author" in manifest && typeof manifest.author !== "string") {
    fail(`${root}.author`, "must be a string");
  }
  if ("homepage" in manifest && typeof manifest.homepage !== "string") {
    fail(`${root}.homepage`, "must be a string");
  }
  if ("updateUrl" in manifest) {
    const updateUrlPath = `${root}.updateUrl`;
    const updateUrl = expectNonBlankString(manifest.updateUrl, updateUrlPath);
    let parsedUpdateUrl;
    try {
      parsedUpdateUrl = new URL(updateUrl.trim());
    } catch (_) {
      fail(updateUrlPath, "must be a valid HTTPS plugin script URL without credentials or fragment");
    }
    if (parsedUpdateUrl.protocol !== "https:") {
      fail(updateUrlPath, "must be a valid HTTPS plugin script URL without credentials or fragment");
    }
    if (parsedUpdateUrl.username !== "" || parsedUpdateUrl.password !== "") {
      fail(updateUrlPath, "must be a valid HTTPS plugin script URL without credentials or fragment");
    }
    if (parsedUpdateUrl.hash !== "") {
      fail(updateUrlPath, "must be a valid HTTPS plugin script URL without credentials or fragment");
    }
  }
  if ("icon" in manifest) {
    validateIcon(manifest.icon, `${root}.icon`);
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

  if ("nativeVoiceEdit" in manifest) {
    validateNativeVoiceEdit(manifest.nativeVoiceEdit, `${root}.nativeVoiceEdit`, keys, capabilitySet);
  }
  if ("recordedAudioReplay" in manifest) {
    validateRecordedAudioReplay(
      manifest.recordedAudioReplay,
      `${root}.recordedAudioReplay`,
      keys,
      capabilitySet,
    );
  }
  if ("hotwordSync" in manifest) {
    validateHotwordSync(
      manifest.hotwordSync,
      `${root}.hotwordSync`,
      keys,
      capabilitySet,
      runtime,
    );
  }

  if ("localSherpa" in manifest) {
    if (runtime !== "local_sherpa") {
      fail(`${root}.localSherpa`, 'requires runtime "local_sherpa"');
    }
    validateLocalSherpa(manifest.localSherpa, `${root}.localSherpa`, keys);
  } else if (runtime === "local_sherpa") {
    fail(`${root}.localSherpa`, 'is required when runtime is "local_sherpa"');
  }

  return {
    id,
    version,
    runtime,
    capabilities: capabilitySet,
    hasHotwordSync: Object.prototype.hasOwnProperty.call(manifest, "hotwordSync"),
  };
}

function validateIcon(value, path) {
  if (typeof value === "string") {
    validateIconUrl(value, path);
    return;
  }
  if (!isPlainObject(value)) fail(path, "must be a string or an object with light/dark URLs");
  for (const key of Object.keys(value)) {
    if (key !== "light" && key !== "dark") {
      fail(`${path}.${key}`, "is not a supported icon field");
    }
  }
  validateIconUrl(required(value, "light", `${path}.light`), `${path}.light`);
  if ("dark" in value) validateIconUrl(value.dark, `${path}.dark`);
}

function validateIconUrl(value, path) {
  const message = "must be a valid HTTPS icon URL without credentials or fragment";
  if (typeof value !== "string") fail(path, message);
  if (value.length === 0) fail(path, message);
  if (value.length > 2048) fail(path, `${message} (maximum 2048 characters)`);
  if (value.trim() !== value || /\s/.test(value)) fail(path, message);
  let parsed;
  try {
    parsed = new URL(value);
  } catch (_) {
    fail(path, message);
  }
  if (parsed.protocol !== "https:") fail(path, message);
  if (!parsed.hostname) fail(path, message);
  if (parsed.username !== "" || parsed.password !== "") fail(path, message);
  if (parsed.hash !== "" || value.includes("#")) fail(path, message);
}

function validateLocalSherpa(value, path, configKeys) {
  if (!isPlainObject(value)) fail(path, "must be a JSON object");

  const enginePath = `${path}.engine`;
  let engine = "offline_sherpa";
  if ("engine" in value) {
    engine = expectString(value.engine, enginePath);
    if (!LOCAL_SHERPA_ENGINES.has(engine)) {
      fail(enginePath, 'must be "offline_sherpa" or "x_asr_streaming"');
    }
  }
  const requireOfflineFields = engine === "offline_sherpa";

  expectNonBlankString(required(value, "family", `${path}.family`), `${path}.family`);

  if (requireOfflineFields || "familyConfigClass" in value) {
    const classPath = `${path}.familyConfigClass`;
    const familyConfigClass = expectNonBlankString(
      required(value, "familyConfigClass", classPath),
      classPath,
    );
    if (!CLASS_NAME_REGEX.test(familyConfigClass)) {
      fail(classPath, "must be a fully qualified Java class name");
    }
  }

  if (requireOfflineFields || "modelConfigProperty" in value) {
    const propsPath = `${path}.modelConfigProperty`;
    const properties = expectArray(required(value, "modelConfigProperty", propsPath), propsPath);
    if (properties.length === 0) fail(propsPath, "must contain at least one property name");
    validateUniqueNonBlankStrings(properties, propsPath, "property name");
  }

  const storageRootPath = `${path}.storageRoot`;
  const storageRoot = expectNonBlankString(required(value, "storageRoot", storageRootPath), storageRootPath);
  if (storageRoot === "." || storageRoot === ".." || /[\\/:]/.test(storageRoot)) {
    fail(storageRootPath, "must be a single safe directory name");
  }
  validateSafePath(storageRoot, storageRootPath, false);

  if ("variantConfigKey" in value) {
    expectNonBlankString(value.variantConfigKey, `${path}.variantConfigKey`);
  }
  if ("supportsPseudoStreaming" in value && typeof value.supportsPseudoStreaming !== "boolean") {
    fail(`${path}.supportsPseudoStreaming`, "must be a boolean");
  }
  if ("supportsZipImport" in value && typeof value.supportsZipImport !== "boolean") {
    fail(`${path}.supportsZipImport`, "must be a boolean");
  }
  if ("missingModelMessage" in value) {
    validateLocalized(value.missingModelMessage, `${path}.missingModelMessage`, true);
  }

  if ("legacyCleanupPaths" in value) {
    const cleanupPath = `${path}.legacyCleanupPaths`;
    const paths = expectArray(value.legacyCleanupPaths, cleanupPath);
    const seen = new Set();
    paths.forEach((item, index) => {
      const itemPath = `${cleanupPath}[${index}]`;
      validateSafePath(item, itemPath, false);
      if (seen.has(item)) fail(itemPath, "must be unique");
      seen.add(item);
    });
  }

  if ("runtimeConfigKeys" in value) {
    const runtimeKeysPath = `${path}.runtimeConfigKeys`;
    const runtimeKeys = value.runtimeConfigKeys;
    if (!isPlainObject(runtimeKeys)) fail(runtimeKeysPath, "must be a JSON object");
    for (const [key, raw] of Object.entries(runtimeKeys)) {
      const keyPath = `${runtimeKeysPath}.${key}`;
      if (!SHERPA_RUNTIME_CONFIG_KEYS.has(key)) fail(keyPath, "is not a supported runtime config key mapping");
      const configKey = expectNonBlankString(raw, keyPath);
      if (!configKeys.has(configKey)) {
        fail(keyPath, `must reference a key declared in configSchema ('${configKey}')`);
      }
    }
  }

  if ("finalizeText" in value) {
    const finalizePath = `${path}.finalizeText`;
    const finalize = value.finalizeText;
    if (!isPlainObject(finalize)) fail(finalizePath, "must be a JSON object");
    if ("chineseItnConfigKey" in finalize) {
      const configKey = expectNonBlankString(
        finalize.chineseItnConfigKey,
        `${finalizePath}.chineseItnConfigKey`,
      );
      if (!configKeys.has(configKey)) {
        fail(`${finalizePath}.chineseItnConfigKey`, `must reference a key declared in configSchema ('${configKey}')`);
      }
    }
    if ("offlinePunctuation" in finalize && typeof finalize.offlinePunctuation !== "boolean") {
      fail(`${finalizePath}.offlinePunctuation`, "must be a boolean");
    }
  }

  const variantsPath = `${path}.variants`;
  const variants = expectArray(required(value, "variants", variantsPath), variantsPath);
  if (variants.length === 0) fail(variantsPath, "must contain at least one variant");
  const variantIds = new Set();
  const variantSlotSets = [];
  variants.forEach((variant, index) => {
    const variantPath = `${variantsPath}[${index}]`;
    if (!isPlainObject(variant)) fail(variantPath, "must be a JSON object");
    const id = expectNonBlankString(required(variant, "id", `${variantPath}.id`), `${variantPath}.id`);
    if (!VARIANT_ID_REGEX.test(id)) fail(`${variantPath}.id`, "must match the model variant id format");
    if (variantIds.has(id)) fail(`${variantPath}.id`, "must be unique");
    variantIds.add(id);
    validateLocalized(required(variant, "label", `${variantPath}.label`), `${variantPath}.label`, true);
    if ("subDir" in variant) {
      validateSafePath(variant.subDir, `${variantPath}.subDir`, true);
    }
    if ("legacySubDirs" in variant) {
      const legacyPath = `${variantPath}.legacySubDirs`;
      const legacyDirs = expectArray(variant.legacySubDirs, legacyPath);
      const seen = new Set();
      legacyDirs.forEach((dir, dirIndex) => {
        const dirPath = `${legacyPath}[${dirIndex}]`;
        validateSafePath(dir, dirPath, true);
        if (seen.has(dir)) fail(dirPath, "must be unique");
        seen.add(dir);
      });
    }
    const urlPath = `${variantPath}.downloadUrl`;
    const downloadUrl = expectNonBlankString(required(variant, "downloadUrl", urlPath), urlPath);
    let parsedUrl;
    try {
      parsedUrl = new URL(downloadUrl);
    } catch (_) {
      fail(urlPath, "must be a valid URL");
    }
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      fail(urlPath, "must use http or https");
    }
    if ("estimatedSizeMb" in variant) {
      const size = variant.estimatedSizeMb;
      if (typeof size !== "number" || !Number.isFinite(size) || size <= 0) {
        fail(`${variantPath}.estimatedSizeMb`, "must be a positive number");
      }
    }
    if ("extraSherpaFields" in variant) {
      validateExtraSherpaFields(variant.extraSherpaFields, `${variantPath}.extraSherpaFields`);
    }
    const filesPath = `${variantPath}.files`;
    const files = expectArray(required(variant, "files", filesPath), filesPath);
    if (files.length === 0) fail(filesPath, "must contain at least one file rule");
    const slots = new Set();
    files.forEach((file, fileIndex) => {
      const filePath = `${filesPath}[${fileIndex}]`;
      if (!isPlainObject(file)) fail(filePath, "must be a JSON object");
      const slot = expectNonBlankString(required(file, "slot", `${filePath}.slot`), `${filePath}.slot`);
      if (slots.has(slot)) fail(`${filePath}.slot`, "must be unique within the variant");
      slots.add(slot);
      validateFileName(required(file, "fileName", `${filePath}.fileName`), `${filePath}.fileName`);
      if ("altFileNames" in file) {
        const altPath = `${filePath}.altFileNames`;
        const altNames = expectArray(file.altFileNames, altPath);
        const seenAlt = new Set();
        altNames.forEach((name, altIndex) => {
          const namePath = `${altPath}[${altIndex}]`;
          validateFileName(name, namePath);
          if (seenAlt.has(name)) fail(namePath, "must be unique");
          seenAlt.add(name);
        });
      }
      let hasConstraint = false;
      if ("sizeBytes" in file) {
        hasConstraint = true;
        if (expectInt(file.sizeBytes, `${filePath}.sizeBytes`) <= 0) {
          fail(`${filePath}.sizeBytes`, "must be greater than 0");
        }
      }
      if ("minBytes" in file) {
        hasConstraint = true;
        if (expectInt(file.minBytes, `${filePath}.minBytes`) <= 0) {
          fail(`${filePath}.minBytes`, "must be greater than 0");
        }
      }
      if ("sha256" in file) {
        hasConstraint = true;
        const digest = expectString(file.sha256, `${filePath}.sha256`);
        if (!SHA256_REGEX.test(digest)) {
          fail(`${filePath}.sha256`, "must be lowercase 64-character SHA-256 hex");
        }
      }
      if (!hasConstraint) {
        fail(filePath, "must declare sizeBytes, minBytes, or sha256");
      }
    });
    variantSlotSets.push(slots);
  });

  if ("variantAliases" in value) {
    const aliasesPath = `${path}.variantAliases`;
    const aliases = value.variantAliases;
    if (!isPlainObject(aliases)) fail(aliasesPath, "must be a JSON object");
    for (const [alias, target] of Object.entries(aliases)) {
      const aliasPath = `${aliasesPath}.${alias}`;
      if (alias.trim().length === 0) fail(aliasesPath, "alias keys must not be blank");
      const targetId = expectNonBlankString(target, aliasPath);
      if (!variantIds.has(targetId)) {
        fail(aliasPath, `must reference a declared variant id ('${targetId}')`);
      }
    }
  }

  const bindingsPath = `${path}.bindings`;
  let bindings = [];
  if (requireOfflineFields) {
    bindings = expectArray(required(value, "bindings", bindingsPath), bindingsPath);
  } else if ("bindings" in value) {
    bindings = expectArray(value.bindings, bindingsPath);
  }
  bindings.forEach((binding, index) => {
    const bindingPath = `${bindingsPath}[${index}]`;
    if (!isPlainObject(binding)) fail(bindingPath, "must be a JSON object");
    const targetPath = `${bindingPath}.target`;
    const target = expectNonBlankString(required(binding, "target", targetPath), targetPath);
    if (!SHERPA_FIELD_TARGETS.has(target)) fail(targetPath, "is not a supported sherpa field target");
    const fieldsPath = `${bindingPath}.fields`;
    const fields = expectArray(required(binding, "fields", fieldsPath), fieldsPath);
    if (fields.length === 0) fail(fieldsPath, "must contain at least one field name");
    validateUniqueNonBlankStrings(fields, fieldsPath, "field name");

    const sourcePath = `${bindingPath}.source`;
    const source = required(binding, "source", sourcePath);
    if (!isPlainObject(source)) fail(sourcePath, "must be a JSON object");
    const kindPath = `${sourcePath}.kind`;
    const kind = expectNonBlankString(required(source, "kind", kindPath), kindPath);
    if (!SHERPA_SOURCE_KINDS.has(kind)) fail(kindPath, "is not a supported sherpa binding source kind");
    let referencedSlot = null;
    if (kind === "file") {
      referencedSlot = expectNonBlankString(required(source, "slot", `${sourcePath}.slot`), `${sourcePath}.slot`);
    } else if (kind === "dir") {
      if ("slot" in source) {
        referencedSlot = expectNonBlankString(source.slot, `${sourcePath}.slot`);
      }
      if ("relativePath" in source) {
        validateSafePath(source.relativePath, `${sourcePath}.relativePath`, true);
      }
    } else if (kind === "config") {
      const keyPath = `${sourcePath}.key`;
      const configKey = expectNonBlankString(required(source, "key", keyPath), keyPath);
      if (!configKeys.has(configKey)) {
        fail(keyPath, `must reference a key declared in configSchema ('${configKey}')`);
      }
    } else if (kind === "const") {
      const constPath = `${sourcePath}.value`;
      const constValue = required(source, "value", constPath);
      if (
        !(
          typeof constValue === "string" ||
          typeof constValue === "boolean" ||
          (typeof constValue === "number" && Number.isFinite(constValue))
        )
      ) {
        fail(constPath, "must be a string, number, or boolean");
      }
    }
    if ("cast" in binding) {
      const cast = binding.cast;
      if (typeof cast !== "string" || !SHERPA_CASTS.has(cast)) {
        fail(`${bindingPath}.cast`, "is not a supported cast");
      }
    }
    if ("omitIfBlank" in binding && typeof binding.omitIfBlank !== "boolean") {
      fail(`${bindingPath}.omitIfBlank`, "must be a boolean");
    }
    if (referencedSlot !== null) {
      variantSlotSets.forEach((slots, variantIndex) => {
        if (!slots.has(referencedSlot)) {
          fail(
            `${bindingPath}.source`,
            `references file slot '${referencedSlot}' missing from ${variantsPath}[${variantIndex}].files`,
          );
        }
      });
    }
  });
}

function validateExtraSherpaFields(value, path) {
  if (!isPlainObject(value)) fail(path, "must be a JSON object");
  for (const [key, raw] of Object.entries(value)) {
    if (key.trim().length === 0) fail(path, "field names must not be blank");
    if (
      !(
        typeof raw === "string" ||
        typeof raw === "boolean" ||
        (typeof raw === "number" && Number.isFinite(raw))
      )
    ) {
      fail(`${path}.${key}`, "must be a string, number, or boolean");
    }
  }
}

function validateUniqueNonBlankStrings(values, path, label) {
  const seen = new Set();
  values.forEach((item, index) => {
    const itemPath = `${path}[${index}]`;
    const text = expectNonBlankString(item, itemPath);
    if (seen.has(text)) fail(itemPath, `must be a unique ${label}`);
    seen.add(text);
  });
}

function validateFileName(value, path) {
  const text = expectNonBlankString(value, path);
  if (text === "." || text === ".." || /[\\/]/.test(text)) {
    fail(path, "must be a file name without path separators");
  }
}

function validateSafePath(value, path, allowDot) {
  const text = expectNonBlankString(value, path);
  if (allowDot && text === ".") return;
  if (text.startsWith("/") || text.includes("\\") || text.includes(":") || /[\u0000-\u001f]/.test(text)) {
    fail(path, "must be a safe relative path");
  }
  const parts = text.split("/");
  if (parts.some((part) => part.length === 0 || part === "." || part === "..")) {
    fail(path, "must be a safe relative path");
  }
  if (parts.some((part) => !SAFE_SEGMENT_REGEX.test(part))) {
    fail(path, "contains unsupported path characters");
  }
}

function validateNativeVoiceEdit(value, path, allKeys, capabilitySet) {
  if (!isPlainObject(value)) fail(path, "must be a JSON object");
  if (!capabilitySet.has("voice_edit_native")) {
    fail(path, 'requires capability "voice_edit_native"');
  }
  if ("when" in value) {
    validateConditionBranches(value.when, `${path}.when`, allKeys);
  }
  if ("maxSourceBytes" in value) {
    const maxSourceBytes = expectInt(value.maxSourceBytes, `${path}.maxSourceBytes`);
    if (maxSourceBytes <= 0) {
      fail(`${path}.maxSourceBytes`, "must be a positive integer");
    }
  }
}

function validateHotwordSync(value, path, allKeys, capabilitySet, runtime) {
  if (runtime !== "js") fail(path, 'is only supported when runtime is "js"');
  if (!capabilitySet.has("precompiled_hotwords")) {
    fail(path, 'requires capability "precompiled_hotwords"');
  }
  if (!isPlainObject(value)) fail(path, "must be a JSON object");
  const scopePath = `${path}.scopeConfigKeys`;
  const scopeConfigKeys = expectArray(required(value, "scopeConfigKeys", scopePath), scopePath);
  if (scopeConfigKeys.length === 0) fail(scopePath, "must not be empty");
  const seen = new Set();
  scopeConfigKeys.forEach((item, index) => {
    const itemPath = `${scopePath}[${index}]`;
    const key = expectNonBlankString(item, itemPath);
    if (!allKeys.has(key)) {
      fail(itemPath, "must reference a key declared in configSchema");
    }
    if (seen.has(key)) fail(itemPath, "must not contain duplicate keys");
    seen.add(key);
  });
  if ("maxWords" in value) {
    const maxWords = expectInt(value.maxWords, `${path}.maxWords`);
    if (maxWords <= 0) fail(`${path}.maxWords`, "must be greater than 0");
  }
  if ("when" in value) {
    validateConditionBranches(value.when, `${path}.when`, allKeys);
  }
}

function validateRecordedAudioReplay(value, path, allKeys, capabilitySet) {
  if (!isPlainObject(value)) fail(path, "must be a JSON object");
  if ("defaultMode" in value) {
    const mode = expectString(value.defaultMode, `${path}.defaultMode`);
    if (!RECORDED_AUDIO_REPLAY_DEFAULT_MODES.has(mode)) {
      fail(`${path}.defaultMode`, 'must be "direct_file", "replay_stream", or "unsupported"');
    }
    if (mode === "replay_stream" && !capabilitySet.has("streaming")) {
      fail(`${path}.defaultMode`, 'requires capability "streaming" for "replay_stream"');
    }
  }
  if ("defaultNotice" in value) {
    validateLocalized(value.defaultNotice, `${path}.defaultNotice`, false);
  }
  if ("rules" in value) {
    const rules = expectArray(value.rules, `${path}.rules`);
    rules.forEach((rule, index) => {
      const rulePath = `${path}.rules[${index}]`;
      if (!isPlainObject(rule)) fail(rulePath, "must be a JSON object");
      const mode = expectString(required(rule, "mode", `${rulePath}.mode`), `${rulePath}.mode`);
      if (!RECORDED_AUDIO_REPLAY_MODES.has(mode)) {
        fail(
          `${rulePath}.mode`,
          'must be "direct_file", "replay_stream", "mapped_fallback", or "unsupported"',
        );
      }
      if ("when" in rule) {
        validateConditionBranches(rule.when, `${rulePath}.when`, allKeys);
      }
      if ("fallbackModel" in rule) {
        if (mode !== "mapped_fallback") {
          fail(`${rulePath}.fallbackModel`, 'is only allowed when mode is "mapped_fallback"');
        }
        expectNonBlankString(rule.fallbackModel, `${rulePath}.fallbackModel`);
      } else if (mode === "mapped_fallback") {
        fail(`${rulePath}.fallbackModel`, 'is required when mode is "mapped_fallback"');
      }
      if ("fallbackModelLabel" in rule) {
        validateLocalized(rule.fallbackModelLabel, `${rulePath}.fallbackModelLabel`, false);
      }
      if ("notice" in rule) {
        validateLocalized(rule.notice, `${rulePath}.notice`, false);
      }
      if (mode === "replay_stream" && !capabilitySet.has("streaming")) {
        fail(`${rulePath}.mode`, 'requires capability "streaming" for "replay_stream"');
      }
    });
  }
}

function validateConditionBranches(value, path, allKeys) {
  if (Array.isArray(value)) {
    value.forEach((condition, index) => validateCondition(condition, `${path}[${index}]`, allKeys));
  } else {
    validateCondition(value, path, allKeys);
  }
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
  if ("url" in field) validateLocalized(field.url, `${path}.url`, false);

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

function validateLocalizedReleaseNotes(value, path) {
  validateLocalized(value, path, true);
  const entries = typeof value === "string" ? [[path, value]] : Object.entries(value);
  for (const [key, item] of entries) {
    const itemPath = key === path ? path : `${path}.${key}`;
    const trimmed = item.trim();
    if (trimmed.length === 0) fail(itemPath, "must not be blank");
    if (trimmed.length > 1000) fail(itemPath, "must be at most 1000 characters");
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
