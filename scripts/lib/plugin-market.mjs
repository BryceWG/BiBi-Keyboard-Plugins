// Strict market-index.json v1 validation mirroring the host market reader contract.
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { PLUGIN_API_VERSION, isPlainObject, validatePluginId } from "./plugin-manifest.mjs";

export const MARKET_INDEX_SCHEMA_VERSION = 1;

const SEMVER_REGEX =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const SHA256_REGEX = /^[0-9a-f]{64}$/;
const SAFE_ASSET_SEGMENT_REGEX = /^[A-Za-z0-9._+-]+$/;
const CLASS_NAME_REGEX = /^[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)+$/;
const UPDATED_AT_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|\+00:00)$/;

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
const HTTPS_URL_MAX_LENGTH = 2048;

function fail(path, message) {
  throw new Error(`${path}: ${message}`);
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

function expectInt(value, path) {
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
    fail(path, "must be an integer");
  }
  if (value < -2147483648 || value > 2147483647) fail(path, "must be a 32-bit integer");
  return value;
}

function validateLocalized(value, path, requireVisible) {
  if (typeof value === "string") {
    if (requireVisible && value.trim().length === 0) fail(path, "must not be blank");
    return;
  }
  if (!isPlainObject(value)) fail(path, "must be a string or localized text object");
  const defaultValue = required(value, "default", `${path}.default`);
  if (typeof defaultValue !== "string") fail(`${path}.default`, "must be a string");
  if (requireVisible && defaultValue.trim().length === 0) {
    fail(`${path}.default`, "must not be blank");
  }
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

function validateHttpsUrl(value, path) {
  const message = "must be a valid HTTPS URL without credentials or fragment";
  if (typeof value !== "string") fail(path, message);
  if (value.length === 0) fail(path, message);
  if (value.length > HTTPS_URL_MAX_LENGTH) {
    fail(path, `${message} (maximum ${HTTPS_URL_MAX_LENGTH} characters)`);
  }
  if (value.trim() !== value || /\s/.test(value)) fail(path, message);
  let parsed;
  try {
    parsed = new URL(value);
  } catch (_) {
    fail(path, message);
  }
  if (parsed.protocol !== "https:" || !parsed.hostname) fail(path, message);
  if (parsed.username !== "" || parsed.password !== "") fail(path, message);
  if (parsed.hash !== "" || value.includes("#")) fail(path, message);
  return parsed;
}

export function validateUpdatedAt(value, path = "updatedAt") {
  if (typeof value !== "string") {
    fail(path, "must be a valid ISO-8601 UTC timestamp");
  }
  const match = UPDATED_AT_REGEX.exec(value);
  if (!match) fail(path, "must be a valid ISO-8601 UTC timestamp ending with Z");
  const [, yearRaw, monthRaw, dayRaw, hourRaw, minuteRaw, secondRaw, fractionMaybe] = match;
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  const day = Number(dayRaw);
  const hour = Number(hourRaw);
  const minute = Number(minuteRaw);
  const second = Number(secondRaw);
  const millisecond = fractionMaybe ? Number(fractionMaybe.slice(0, 3).padEnd(3, "0")) : 0;
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second, millisecond));
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute ||
    date.getUTCSeconds() !== second
  ) {
    fail(path, "must be a valid ISO-8601 UTC timestamp");
  }
  return value;
}

function validateRelativeIconPath(value, path) {
  if (
    typeof value !== "string" ||
    !value.startsWith("icons/") ||
    !value.endsWith(".webp")
  ) {
    fail(path, "must be a safe relative path under icons/ ending with .webp");
  }
  const parts = value.split("/");
  if (
    parts.length !== 2 ||
    parts[0] !== "icons" ||
    parts[1] === "." ||
    parts[1] === ".." ||
    !SAFE_ASSET_SEGMENT_REGEX.test(parts[1])
  ) {
    fail(path, "must be a safe relative path under icons/ ending with .webp");
  }
}

function validateFlatRelativeIconPath(value, path) {
  if (typeof value !== "string" || !value.startsWith("icon-") || !value.endsWith(".webp")) {
    fail(path, "must be a flat icon-<safeSegment>.webp filename without directories");
  }
  const stem = value.slice("icon-".length, -".webp".length);
  if (stem.length === 0 || !SAFE_ASSET_SEGMENT_REGEX.test(stem)) {
    fail(path, "must be a flat icon-<safeSegment>.webp filename without directories");
  }
}

function validateIconReference(value, path, flat = false) {
  if (typeof value !== "string") {
    fail(
      path,
      flat
        ? "must be a flat icon-<safeSegment>.webp filename or an HTTPS URL"
        : "must be a relative path under icons/ or an HTTPS URL",
    );
  }
  if (flat) {
    if (value.includes("://")) {
      validateHttpsUrl(value, path);
    } else {
      validateFlatRelativeIconPath(value, path);
    }
    return;
  }
  if (value.startsWith("icons/")) {
    validateRelativeIconPath(value, path);
  } else {
    validateHttpsUrl(value, path);
  }
}

function validateMarketIcon(value, path, flat = false) {
  if (typeof value === "string") {
    validateIconReference(value, path, flat);
    return;
  }
  if (!isPlainObject(value)) {
    fail(path, "must be a string or an object with light/dark paths and optional URLs");
  }
  for (const key of Object.keys(value)) {
    if (key !== "light" && key !== "dark") {
      fail(`${path}.${key}`, "is not a supported icon field");
    }
  }
  validateIconReference(required(value, "light", `${path}.light`), `${path}.light`, flat);
  if ("dark" in value) validateIconReference(value.dark, `${path}.dark`, flat);
}

function validateScriptUrl(value, pluginId, version, path, flat = false) {
  if (typeof value !== "string") fail(path, "must be a string");
  const expectedRelative = flat
    ? `${pluginId}-${version}.bibi-asr.js`
    : `plugins/${pluginId}.bibi-asr.js`;
  const expectedSuffix = flat
    ? `/${pluginId}-${version}.bibi-asr.js`
    : `/plugins/${pluginId}.bibi-asr.js`;
  if (value.includes("://")) {
    const parsed = validateHttpsUrl(value, path);
    if (!parsed.pathname.endsWith(expectedSuffix)) {
      fail(
        path,
        flat
          ? `must point to ${expectedRelative}`
          : `must point to plugins/${pluginId}.bibi-asr.js`,
      );
    }
    return;
  }
  if (value !== expectedRelative) {
    fail(
      path,
      flat
        ? `must be '${expectedRelative}' or an HTTPS URL ending with '/${expectedRelative}'`
        : `must be '${expectedRelative}' or an HTTPS URL ending with it`,
    );
  }
}

export function validateMarketIndex(index, label = "market-index.json", options = {}) {
  if (label !== null && typeof label === "object") {
    options = label;
    label = "market-index.json";
  }
  const flat = Boolean(options?.flat);
  const root = label;
  if (!isPlainObject(index)) fail(root, "must be a plain JSON object");
  if (
    typeof index.schemaVersion !== "number" ||
    index.schemaVersion !== MARKET_INDEX_SCHEMA_VERSION
  ) {
    fail(`${root}.schemaVersion`, "must equal 1");
  }

  const market = required(index, "market", `${root}.market`);
  if (!isPlainObject(market)) fail(`${root}.market`, "must be a plain JSON object");
  const marketId = validatePluginId(
    required(market, "id", `${root}.market.id`),
    `${root}.market.id`,
  );
  validateLocalized(required(market, "name", `${root}.market.name`), `${root}.market.name`, true);
  validateLocalized(
    required(market, "description", `${root}.market.description`),
    `${root}.market.description`,
    true,
  );
  validateHttpsUrl(
    required(market, "homepage", `${root}.market.homepage`),
    `${root}.market.homepage`,
  );
  if ("updatedAt" in index) {
    validateUpdatedAt(index.updatedAt, `${root}.updatedAt`);
  }

  const plugins = expectArray(required(index, "plugins", `${root}.plugins`), `${root}.plugins`);
  const seenIds = new Set();
  let previousId = null;
  for (let pluginIndex = 0; pluginIndex < plugins.length; pluginIndex += 1) {
    const entry = plugins[pluginIndex];
    const entryPath = `${root}.plugins[${pluginIndex}]`;
    if (!isPlainObject(entry)) fail(entryPath, "must be a plain JSON object");
    const id = validatePluginId(required(entry, "id", `${entryPath}.id`), `${entryPath}.id`);
    if (seenIds.has(id)) fail(`${entryPath}.id`, `duplicate plugin id '${id}'`);
    if (previousId !== null && id <= previousId) {
      fail(`${entryPath}.id`, "plugins must be sorted by id in strictly ascending order");
    }
    seenIds.add(id);
    previousId = id;

    const version = expectString(
      required(entry, "version", `${entryPath}.version`),
      `${entryPath}.version`,
    );
    if (!SEMVER_REGEX.test(version)) fail(`${entryPath}.version`, "must be a valid SemVer version");

    const runtime = expectString(
      required(entry, "runtime", `${entryPath}.runtime`),
      `${entryPath}.runtime`,
    );
    if (!PLUGIN_RUNTIMES.has(runtime)) {
      fail(`${entryPath}.runtime`, 'must be "js" or "local_sherpa"');
    }

    validateLocalized(required(entry, "name", `${entryPath}.name`), `${entryPath}.name`, true);
    validateLocalized(
      required(entry, "description", `${entryPath}.description`),
      `${entryPath}.description`,
      true,
    );
    if ("releaseNotes" in entry) {
      validateLocalizedReleaseNotes(entry.releaseNotes, `${entryPath}.releaseNotes`);
    }
    expectString(required(entry, "author", `${entryPath}.author`), `${entryPath}.author`);

    const tags = expectArray(required(entry, "tags", `${entryPath}.tags`), `${entryPath}.tags`);
    tags.forEach((tag, tagIndex) => {
      if (typeof tag !== "string" || !DISPLAY_TAGS.has(tag)) {
        fail(`${entryPath}.tags[${tagIndex}]`, "is not a supported display tag");
      }
    });

    const capabilities = expectArray(
      required(entry, "capabilities", `${entryPath}.capabilities`),
      `${entryPath}.capabilities`,
    );
    capabilities.forEach((capability, capabilityIndex) => {
      if (typeof capability !== "string" || !CAPABILITIES.has(capability)) {
        fail(`${entryPath}.capabilities[${capabilityIndex}]`, "is not a supported capability");
      }
    });

    if ("icon" in entry) validateMarketIcon(entry.icon, `${entryPath}.icon`, flat);

    validateScriptUrl(
      required(entry, "scriptUrl", `${entryPath}.scriptUrl`),
      id,
      version,
      `${entryPath}.scriptUrl`,
      flat,
    );

    const sha256 = expectString(
      required(entry, "sha256", `${entryPath}.sha256`),
      `${entryPath}.sha256`,
    );
    if (!SHA256_REGEX.test(sha256)) {
      fail(`${entryPath}.sha256`, "must be lowercase 64-character SHA-256 hex");
    }

    const minApiVersion = expectInt(
      required(entry, "minApiVersion", `${entryPath}.minApiVersion`),
      `${entryPath}.minApiVersion`,
    );
    if (minApiVersion !== PLUGIN_API_VERSION) {
      fail(
        `${entryPath}.minApiVersion`,
        `must equal the supported plugin API version ${PLUGIN_API_VERSION}`,
      );
    }

    if ("requiresSherpaFamily" in entry) {
      if (runtime !== "local_sherpa") {
        fail(
          `${entryPath}.requiresSherpaFamily`,
          'is only allowed when runtime is "local_sherpa"',
        );
      }
      expectString(entry.requiresSherpaFamily, `${entryPath}.requiresSherpaFamily`);
    }
    if ("requiresSherpaFamilyClass" in entry) {
      if (runtime !== "local_sherpa") {
        fail(
          `${entryPath}.requiresSherpaFamilyClass`,
          'is only allowed when runtime is "local_sherpa"',
        );
      }
      const className = expectString(
        entry.requiresSherpaFamilyClass,
        `${entryPath}.requiresSherpaFamilyClass`,
      );
      if (!CLASS_NAME_REGEX.test(className)) {
        fail(`${entryPath}.requiresSherpaFamilyClass`, "must be a valid class name");
      }
    }
  }

  return { marketId, pluginIds: plugins.map((entry) => entry.id) };
}

export function validateMarketFiles(index, rootDir, label = "dist-market", options = {}) {
  if (label !== null && typeof label === "object") {
    options = label;
    label = "dist-market";
  }
  const flat = Boolean(options?.flat);
  const { pluginIds } = validateMarketIndex(index, `${label}/market-index.json`, { flat });
  for (const plugin of index.plugins) {
    const scriptRel = flat
      ? `${plugin.id}-${plugin.version}.bibi-asr.js`
      : `plugins/${plugin.id}.bibi-asr.js`;
    const scriptPath = path.join(rootDir, ...scriptRel.split("/"));
    let scriptBytes;
    try {
      if (!statSync(scriptPath).isFile()) throw new Error("not a regular file");
      scriptBytes = readFileSync(scriptPath);
    } catch (_) {
      fail(`${label}/${scriptRel}`, "script file is missing");
    }
    const actualSha = createHash("sha256").update(scriptBytes).digest("hex");
    if (actualSha !== plugin.sha256) {
      fail(
        `${label}/${scriptRel}`,
        `sha256 mismatch (index ${plugin.sha256}, actual ${actualSha})`,
      );
    }
    if ("icon" in plugin) {
      const iconRefs =
        typeof plugin.icon === "string"
          ? [plugin.icon]
          : [plugin.icon.light, plugin.icon.dark].filter((item) => item !== undefined);
      for (const iconRef of iconRefs) {
        const isRelative = flat ? !iconRef.includes("://") : iconRef.startsWith("icons/");
        if (!isRelative) continue;
        const iconPath = path.join(rootDir, ...iconRef.split("/"));
        try {
          if (!statSync(iconPath).isFile()) throw new Error("not a regular file");
          if (readFileSync(iconPath).length === 0) throw new Error("empty");
        } catch (_) {
          fail(`${label}/${iconRef}`, "icon file is missing or empty");
        }
      }
    }
  }
  return { pluginIds, pluginCount: pluginIds.length };
}
