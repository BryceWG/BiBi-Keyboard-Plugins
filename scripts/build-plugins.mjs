#!/usr/bin/env node
// Build each plugins/<id>/index.ts into a single self-contained ES module under dist/.
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import esbuild from "esbuild";
import { loadBuiltinIcons } from "./lib/builtin-icons.mjs";
import {
  PLUGIN_SOURCE_MAX_BYTES,
  isPlainObject,
  validateManifest,
} from "./lib/plugin-manifest.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PLUGINS_DIR = path.join(ROOT, "plugins");
const DIST_DIR = path.join(ROOT, "dist");
const DIST_PLUGINS_DIR = path.join(DIST_DIR, "plugins");
const DIST_MANIFESTS_DIR = path.join(DIST_DIR, "manifests");
const DIST_ICONS_DIR = path.join(DIST_DIR, "icons");
const LOCAL_INDEX_PATH = path.join(DIST_DIR, "local-index.json");
const LOCAL_INDEX_KIND = "bibi-keyboard-plugins-local-build";

function usage() {
  return [
    "Usage: node scripts/build-plugins.mjs [--plugin <id>]...",
    "       npm run build",
    "       npm run build -- <id>",
    "",
    "Builds plugins/<id>/index.ts into:",
    "  dist/plugins/<id>-<version>.bibi-asr.js",
    "  dist/manifests/<id>.json",
    "  dist/icons/<file>.webp",
    "  dist/local-index.json",
    "",
    "With no --plugin/positional id, all plugins under plugins/ are built.",
  ].join("\n");
}

function parseArgs(argv) {
  const selected = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      console.log(usage());
      process.exit(0);
    }
    if (arg === "--plugin") {
      const value = argv[i + 1];
      if (!value || value.startsWith("-")) {
        throw new Error("--plugin requires a plugin directory name");
      }
      selected.push(value);
      i += 1;
      continue;
    }
    if (arg.startsWith("--plugin=")) {
      const value = arg.slice("--plugin=".length);
      if (!value) throw new Error("--plugin= requires a plugin directory name");
      selected.push(value);
      continue;
    }
    if (arg.startsWith("-")) throw new Error(`Unknown option: ${arg}`);
    selected.push(arg);
  }
  return [...new Set(selected)];
}

async function discoverPlugins() {
  let entries;
  try {
    entries = await readdir(PLUGINS_DIR, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === "ENOENT") return [];
    throw error;
  }
  const names = entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && !entry.name.startsWith("_"))
    .map((entry) => entry.name)
    .sort();
  const plugins = [];
  for (const name of names) {
    const entryPath = path.join(PLUGINS_DIR, name, "index.ts");
    try {
      const stat = await readFile(entryPath);
      if (stat.length === 0) throw new Error(`Plugin entry is empty: ${path.relative(ROOT, entryPath)}`);
      plugins.push({ name, entryPath });
    } catch (error) {
      if (error && error.code === "ENOENT") continue;
      throw error;
    }
  }
  return plugins;
}

function singleFilePlugin(name) {
  return {
    name: "bibi-single-file",
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === "entry-point") return null;
        throw new Error(
          `Plugin '${name}' must be a single self-contained source file; ` +
            `runtime import '${args.path}' is not supported`,
        );
      });
    },
  };
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function toPureJson(value, path, seen = new Set()) {
  if (value === null) return null;
  const type = typeof value;
  if (type === "string" || type === "boolean") return value;
  if (type === "number") {
    if (!Number.isFinite(value)) throw new Error(`${path}: non-finite number is not valid JSON`);
    return value;
  }
  if (type !== "object") throw new Error(`${path}: contains a non-JSON value`);
  if (typeof value.toJSON === "function") throw new Error(`${path}: toJSON is not allowed in manifest`);
  if (seen.has(value)) throw new Error(`${path}: contains a cyclic reference`);
  seen.add(value);
  let result;
  if (Array.isArray(value)) {
    result = value.map((item, index) => toPureJson(item, `${path}[${index}]`, seen));
  } else {
    if (!isPlainObject(value)) throw new Error(`${path}: must be a plain JSON object`);
    result = {};
    for (const key of Object.keys(value).sort()) {
      const item = value[key];
      if (item === undefined) throw new Error(`${path}.${key}: undefined is not valid JSON`);
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !("value" in descriptor)) {
        throw new Error(`${path}.${key}: accessor properties are not allowed`);
      }
      result[key] = toPureJson(item, `${path}.${key}`, seen);
    }
  }
  seen.delete(value);
  return result;
}

async function buildPlugin({ name, entryPath }) {
  const result = await esbuild.build({
    entryPoints: [entryPath],
    absWorkingDir: ROOT,
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    target: "es2020",
    charset: "utf8",
    legalComments: "none",
    sourcemap: false,
    treeShaking: true,
    metafile: true,
    logLevel: "silent",
    plugins: [singleFilePlugin(name)],
  });
  if (result.outputFiles.length !== 1) {
    throw new Error(`Plugin '${name}' produced ${result.outputFiles.length} output files; expected exactly 1`);
  }
  const bytes = result.outputFiles[0].contents;
  if (bytes.length > PLUGIN_SOURCE_MAX_BYTES) {
    throw new Error(
      `Plugin '${name}' output is ${bytes.length} bytes, exceeding the host limit of ${PLUGIN_SOURCE_MAX_BYTES} bytes`,
    );
  }
  new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const outputMeta = Object.values(result.metafile.outputs)[0];
  if (!outputMeta || outputMeta.imports.length > 0) {
    throw new Error(`Plugin '${name}' output must not contain imports`);
  }
  if (!outputMeta.exports.includes("default")) {
    throw new Error(`Plugin '${name}' must default-export the plugin object`);
  }

  const moduleUrl = `data:text/javascript;base64,${Buffer.from(bytes).toString("base64")}`;
  let namespace;
  try {
    namespace = await import(moduleUrl);
  } catch (error) {
    throw new Error(`Plugin '${name}' top-level evaluation failed: ${error?.message || error}`);
  }
  const plugin = namespace.default;
  if (plugin === null || (typeof plugin !== "object" && typeof plugin !== "function")) {
    throw new Error(`Plugin '${name}' must default-export the plugin object`);
  }
  const manifest = plugin.manifest;
  const info = validateManifest(toPureJson(manifest, `${name}.manifest`), `${name}.manifest`);
  if (info.id !== name) {
    throw new Error(`Plugin directory '${name}' does not match manifest.id '${info.id}'`);
  }
  if (info.runtime === "local_sherpa") {
    for (const hook of ["buildSherpaConfig", "postProcessText"]) {
      if (plugin[hook] !== undefined && typeof plugin[hook] !== "function") {
        throw new Error(`Plugin '${name}' hook '${hook}' must be a function when present`);
      }
    }
    for (const hook of [
      "recognize",
      "createStreamSession",
      "prepare",
      "resolveMode",
      "resolveAudioSpec",
      "syncHotwords",
    ]) {
      if (plugin[hook] !== undefined) {
        throw new Error(
          `Plugin '${name}' uses runtime 'local_sherpa' and must not export online hook '${hook}'`,
        );
      }
    }
  } else {
    for (const hook of [
      "recognize",
      "createStreamSession",
      "prepare",
      "resolveMode",
      "resolveAudioSpec",
      "syncHotwords",
    ]) {
      if (plugin[hook] !== undefined && typeof plugin[hook] !== "function") {
        throw new Error(`Plugin '${name}' hook '${hook}' must be a function when present`);
      }
    }
    const hasRecognize = typeof plugin.recognize === "function";
    const hasCreateStreamSession = typeof plugin.createStreamSession === "function";
    const hasSyncHotwords = typeof plugin.syncHotwords === "function";
    const declaresBatch = info.capabilities.has("batch");
    const declaresStreaming = info.capabilities.has("streaming");
    if (declaresBatch !== hasRecognize) {
      throw new Error(
        declaresBatch
          ? `Plugin '${name}' declares 'batch' but does not export recognize()`
          : `Plugin '${name}' exports recognize() without declaring the 'batch' capability`,
      );
    }
    if (declaresStreaming !== hasCreateStreamSession) {
      throw new Error(
        declaresStreaming
          ? `Plugin '${name}' declares 'streaming' but does not export createStreamSession()`
          : `Plugin '${name}' exports createStreamSession() without declaring the 'streaming' capability`,
      );
    }
    if (!hasRecognize && !hasCreateStreamSession) {
      throw new Error(`Plugin '${name}' must export recognize() or createStreamSession()`);
    }
    if (info.hasHotwordSync && !hasSyncHotwords) {
      throw new Error(`Plugin '${name}' declares hotwordSync but does not export syncHotwords()`);
    }
  }

  const manifestJson = Buffer.from(`${JSON.stringify(toPureJson(manifest, `${name}.manifest`), null, 2)}\n`, "utf8");
  const scriptRel = `plugins/${info.id}-${info.version}.bibi-asr.js`;
  const manifestRel = `manifests/${info.id}.json`;
  return {
    entry: {
      id: info.id,
      version: info.version,
      script: scriptRel,
      sha256: sha256(bytes),
      manifest: manifestRel,
      manifestSha256: sha256(manifestJson),
    },
    scriptBytes: bytes,
    manifestBytes: manifestJson,
  };
}

async function readExistingIndex() {
  let raw;
  try {
    raw = await readFile(LOCAL_INDEX_PATH, "utf8");
  } catch (error) {
    if (error && error.code === "ENOENT") return null;
    throw error;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Existing dist/local-index.json is invalid JSON: ${error.message}`);
  }
  if (!isPlainObject(parsed) || parsed.schemaVersion !== 1 || parsed.kind !== LOCAL_INDEX_KIND) {
    throw new Error("Existing dist/local-index.json has an unsupported schema");
  }
  if (!Array.isArray(parsed.plugins)) {
    throw new Error("Existing dist/local-index.json requires a plugins array");
  }
  const entries = new Map();
  for (const entry of parsed.plugins) {
    if (!isPlainObject(entry) || typeof entry.id !== "string" || entries.has(entry.id)) {
      throw new Error("Existing dist/local-index.json contains invalid or duplicate plugins");
    }
    entries.set(entry.id, entry);
  }
  return entries;
}

async function writeAtomic(target, bytes) {
  await mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.tmp-${process.pid}`;
  try {
    await writeFile(temp, bytes);
    await rename(temp, target);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {});
    throw error;
  }
}

async function cleanupDirectory(directory, keepNames) {
  let names;
  try {
    names = await readdir(directory);
  } catch (error) {
    if (error && error.code === "ENOENT") return;
    throw error;
  }
  for (const name of names) {
    if (keepNames.has(name)) continue;
    if (name.includes(".tmp-")) continue;
    await rm(path.join(directory, name), { recursive: true, force: true });
  }
}

async function main() {
  const requested = parseArgs(process.argv.slice(2));
  const discovered = await discoverPlugins();
  if (discovered.length === 0) {
    throw new Error("No plugins found under plugins/<id>/index.ts");
  }
  const byName = new Map(discovered.map((plugin) => [plugin.name, plugin]));
  const selected = requested.length === 0
    ? discovered
    : requested.map((name) => {
        const plugin = byName.get(name);
        if (!plugin) throw new Error(`Plugin not found: plugins/${name}/index.ts`);
        return plugin;
      });

  // Build and validate everything in memory before touching dist/.
  const built = [];
  for (const plugin of selected) {
    built.push(await buildPlugin(plugin));
  }

  let entries;
  if (requested.length === 0) {
    entries = new Map();
  } else {
    entries = (await readExistingIndex()) ?? new Map();
  }
  for (const artifact of built) entries.set(artifact.entry.id, artifact.entry);
  const sortedEntries = [...entries.values()].sort((a, b) => a.id.localeCompare(b.id));
  const iconSelection = await loadBuiltinIcons(sortedEntries.map((entry) => entry.id), ROOT);
  for (const entry of sortedEntries) {
    const bundledIcon = iconSelection.bundledByPlugin.get(entry.id);
    if (bundledIcon) {
      entry.bundledIcon = bundledIcon;
    } else {
      delete entry.bundledIcon;
    }
  }

  const keepScripts = new Set(sortedEntries.map((entry) => path.basename(entry.script)));
  const keepManifests = new Set(sortedEntries.map((entry) => path.basename(entry.manifest)));
  const keepIcons = new Set(iconSelection.iconFiles.keys());
  const localIndex = {
    schemaVersion: 1,
    kind: LOCAL_INDEX_KIND,
    plugins: sortedEntries,
  };
  const localIndexBytes = Buffer.from(`${JSON.stringify(localIndex, null, 2)}\n`, "utf8");

  // Install new artifacts first, commit the local index, then remove stale generated files.
  for (const artifact of built) {
    await writeAtomic(path.join(DIST_DIR, artifact.entry.script), artifact.scriptBytes);
    await writeAtomic(path.join(DIST_DIR, artifact.entry.manifest), artifact.manifestBytes);
  }
  for (const [name, bytes] of iconSelection.iconFiles) {
    await writeAtomic(path.join(DIST_ICONS_DIR, name), bytes);
  }
  await writeAtomic(LOCAL_INDEX_PATH, localIndexBytes);
  await cleanupDirectory(DIST_PLUGINS_DIR, keepScripts);
  await cleanupDirectory(DIST_MANIFESTS_DIR, keepManifests);
  await cleanupDirectory(DIST_ICONS_DIR, keepIcons);

  for (const artifact of built) {
    const { id, version, script, sha256: digest } = artifact.entry;
    console.log(`built ${id} ${version} -> dist/${script} (sha256 ${digest})`);
  }
  console.log(
    `dist/local-index.json now lists ${sortedEntries.length} plugin(s) with ${keepIcons.size} icon file(s)`,
  );
}

export { buildPlugin, sha256, toPureJson, writeAtomic };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`build-plugins: ${error?.message || error}`);
    process.exitCode = 1;
  });
}
