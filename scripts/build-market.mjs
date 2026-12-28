#!/usr/bin/env node
// Build the deterministic official plugin market index and self-contained market assets.
import { mkdir, readFile, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildPlugin, sha256, writeAtomic } from "./build-plugins.mjs";
import { loadBuiltinIcons } from "./lib/builtin-icons.mjs";
import { renderMarketHomepage } from "./lib/market-homepage.mjs";
import { validateMarketFiles, validateMarketIndex, validateUpdatedAt } from "./lib/plugin-market.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PLUGINS_DIR = path.join(ROOT, "plugins");
const STANDALONE_DIR = path.join(ROOT, "standalone");
const DIST_MARKET_DIR = path.join(ROOT, "dist-market");
const MARKET_INDEX_PATH = path.join(DIST_MARKET_DIR, "market-index.json");
const HOMEPAGE_PATH = path.join(DIST_MARKET_DIR, "index.html");
const DIST_RELEASE_DIR = path.join(ROOT, "dist-release");
const RELEASE_MARKET_INDEX_PATH = path.join(DIST_RELEASE_DIR, "market-index.json");
const DEFAULT_PUBLIC_BASE_URL = "https://brycewg.github.io/BiBi-Keyboard-Plugins";
const MARKET_METADATA = Object.freeze({
  id: "bibi-official",
  name: Object.freeze({
    default: "BiBi Keyboard Plugin Market",
    "zh-CN": "BiBi 键盘插件市场",
    "zh-TW": "BiBi 鍵盤外掛市場",
    ja: "BiBi キーボード プラグインマーケット",
    ar: "متجر إضافات BiBi Keyboard",
  }),
  description: Object.freeze({
    default: "Official built-in and standalone ASR plugins for BiBi Keyboard.",
    "zh-CN": "BiBi 键盘官方内置与独立 ASR 插件集合。",
    "zh-TW": "BiBi 鍵盤官方內建與獨立 ASR 外掛集合。",
    ja: "BiBi キーボード公式の組み込みおよびスタンドアロン ASR プラグイン。",
    ar: "مجموعة إضافات ASR الرسمية المدمجة والمستقلة لـ BiBi Keyboard.",
  }),
  homepage: "https://github.com/BryceWG/BiBi-Keyboard-Plugins",
});

function usage() {
  return [
    "Usage: node scripts/build-market.mjs [options]",
    "       npm run build:market",
    "       npm run build:release",
    "",
    "Builds dist-market/ from all standalone/ and plugins/ sources:",
    "  dist-market/index.html",
    "  dist-market/market-index.json",
    "  dist-market/plugins/<id>.bibi-asr.js",
    "  dist-market/icons/<file>.webp",
    "",
    "With --release, builds flat dist-release/ assets for the plugins-latest Release:",
    "  dist-release/market-index.json",
    "  dist-release/<id>-<version>.bibi-asr.js",
    "  dist-release/icon-<stem>-<shortHash>.webp",
    "",
    "Options:",
    "  --release               Build flat dist-release/ assets without index.html or .nojekyll",
    "  --standalone-only       Include only standalone/ plugins",
    "  --updated-at <ISO>      Write updatedAt (ISO-8601 UTC, e.g. 2026-12-23T00:00:00Z)",
    "                          By default updatedAt is omitted for deterministic output",
    "  --base-url <HTTPS URL>  Prefix scriptUrl with an HTTPS base URL (default: relative paths)",
    "  --help, -h              Show this help",
  ].join("\n");
}

function parseArgs(argv) {
  const options = {
    standaloneOnly: false,
    release: false,
    updatedAt: null,
    baseUrl: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      console.log(usage());
      process.exit(0);
    }
    if (arg === "--release") {
      options.release = true;
      continue;
    }
    if (arg === "--standalone-only") {
      options.standaloneOnly = true;
      continue;
    }
    if (arg === "--updated-at" || arg.startsWith("--updated-at=")) {
      const value = arg === "--updated-at" ? argv[++i] : arg.slice("--updated-at=".length);
      if (!value || value.startsWith("-")) throw new Error("--updated-at requires an ISO-8601 UTC timestamp");
      options.updatedAt = validateUpdatedAt(value, "--updated-at");
      continue;
    }
    if (arg === "--base-url" || arg.startsWith("--base-url=")) {
      const value = arg === "--base-url" ? argv[++i] : arg.slice("--base-url=".length);
      if (!value || value.startsWith("-")) throw new Error("--base-url requires an HTTPS URL");
      options.baseUrl = normalizeBaseUrl(value);
      continue;
    }
    throw new Error(`Unknown option: ${arg}`);
  }
  return options;
}

function normalizeBaseUrl(raw) {
  if (typeof raw !== "string" || raw.length === 0 || raw.trim() !== raw || /\s/.test(raw)) {
    throw new Error("--base-url must be a valid HTTPS URL without credentials or fragment");
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch (_) {
    throw new Error("--base-url must be a valid HTTPS URL without credentials or fragment");
  }
  if (
    parsed.protocol !== "https:" ||
    !parsed.hostname ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.hash !== "" ||
    parsed.search !== "" ||
    raw.includes("#") ||
    raw.includes("?")
  ) {
    throw new Error("--base-url must be a valid HTTPS URL without credentials or fragment");
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

async function discoverPlugins(sourceDir, kind) {
  let entries;
  try {
    entries = await readdir(sourceDir, { withFileTypes: true });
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
    const entryPath = path.join(sourceDir, name, "index.ts");
    try {
      const stat = await readFile(entryPath);
      if (stat.length === 0) {
        throw new Error(`Plugin entry is empty: ${path.relative(ROOT, entryPath)}`);
      }
      plugins.push({ name, entryPath, kind });
    } catch (error) {
      if (error && error.code === "ENOENT") continue;
      throw error;
    }
  }
  return plugins;
}

function compareIds(left, right) {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function resolveMarketIcon(manifest, bundledIcon) {
  if (bundledIcon) {
    if (bundledIcon.light && bundledIcon.dark) {
      return { light: bundledIcon.light, dark: bundledIcon.dark };
    }
    if (bundledIcon.light) return bundledIcon.light;
  }
  if (manifest.icon !== undefined) {
    return typeof manifest.icon === "string" ? manifest.icon : { ...manifest.icon };
  }
  return undefined;
}

function buildFlatIconNames(iconFiles) {
  const names = new Map();
  for (const [name, bytes] of iconFiles) {
    const stem = name.endsWith(".webp") ? name.slice(0, -".webp".length) : name;
    const shortHash = sha256(bytes).slice(0, 8);
    names.set(name, `icon-${stem}-${shortHash}.webp`);
  }
  return names;
}

function mapIconForRelease(icon, flatIconNames, baseUrl) {
  const mapReference = (reference) => {
    if (!reference.startsWith("icons/")) return reference;
    const originalName = reference.slice("icons/".length);
    const flatName = flatIconNames.get(originalName);
    if (!flatName) {
      throw new Error(`Missing flat release icon mapping for '${reference}'`);
    }
    return baseUrl ? `${baseUrl}/${flatName}` : flatName;
  };
  if (typeof icon === "string") return mapReference(icon);
  const mapped = { light: mapReference(icon.light) };
  if (icon.dark !== undefined) mapped.dark = mapReference(icon.dark);
  return mapped;
}

function buildMarketEntry(artifact, manifest, bundledIcon, baseUrl, options = {}) {
  const flat = options.flat === true;
  const runtime = manifest.runtime ?? "js";
  const author =
    typeof manifest.author === "string" && manifest.author.trim().length > 0
      ? manifest.author
      : "BiBi-Keyboard";
  const entry = {
    id: manifest.id,
    version: manifest.version,
    runtime,
    name: manifest.name,
    description: manifest.description ?? manifest.name,
    author,
    tags: manifest.tags ?? [],
    capabilities: manifest.capabilities,
  };
  if (manifest.releaseNotes !== undefined) {
    entry.releaseNotes = manifest.releaseNotes;
  }
  let icon = resolveMarketIcon(manifest, bundledIcon);
  if (icon !== undefined) {
    if (flat) icon = mapIconForRelease(icon, options.flatIconNames ?? new Map(), baseUrl);
    entry.icon = icon;
  }
  const scriptFile = flat
    ? `${manifest.id}-${manifest.version}.bibi-asr.js`
    : `plugins/${manifest.id}.bibi-asr.js`;
  entry.scriptUrl = baseUrl ? `${baseUrl}/${scriptFile}` : scriptFile;
  entry.sha256 = artifact.entry.sha256;
  entry.minApiVersion = manifest.minApiVersion ?? 1;
  if (runtime === "local_sherpa" && manifest.localSherpa) {
    if (typeof manifest.localSherpa.family === "string" && manifest.localSherpa.family.length > 0) {
      entry.requiresSherpaFamily = manifest.localSherpa.family;
    }
    if (
      typeof manifest.localSherpa.familyConfigClass === "string" &&
      manifest.localSherpa.familyConfigClass.length > 0
    ) {
      entry.requiresSherpaFamilyClass = manifest.localSherpa.familyConfigClass;
    }
  }
  return entry;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const builtinSources = await discoverPlugins(PLUGINS_DIR, "builtin");
  const standaloneSources = await discoverPlugins(STANDALONE_DIR, "standalone");
  const sources = options.standaloneOnly
    ? standaloneSources
    : [...standaloneSources, ...builtinSources];
  if (sources.length === 0) {
    throw new Error("No plugins found under standalone/ or plugins/");
  }

  const built = [];
  for (const source of sources) {
    const artifact = await buildPlugin(source);
    const manifest = JSON.parse(artifact.manifestBytes.toString("utf8"));
    built.push({ source, artifact, manifest });
  }
  built.sort((left, right) => compareIds(left.manifest.id, right.manifest.id));
  for (let index = 1; index < built.length; index += 1) {
    if (built[index - 1].manifest.id === built[index].manifest.id) {
      throw new Error(`Duplicate plugin id across standalone/ and plugins/: '${built[index].manifest.id}'`);
    }
  }

  const iconSelection = await loadBuiltinIcons(
    built.map((item) => item.manifest.id),
    ROOT,
  );
  const flatIconNames = options.release ? buildFlatIconNames(iconSelection.iconFiles) : null;
  const plugins = built.map(({ artifact, manifest }) =>
    buildMarketEntry(
      artifact,
      manifest,
      iconSelection.bundledByPlugin.get(manifest.id),
      options.baseUrl,
      options.release ? { flat: true, flatIconNames } : {},
    ),
  );
  const marketIndex = {
    schemaVersion: 1,
    market: {
      id: MARKET_METADATA.id,
      name: { ...MARKET_METADATA.name },
      description: { ...MARKET_METADATA.description },
      homepage: MARKET_METADATA.homepage,
    },
  };
  if (options.updatedAt !== null) marketIndex.updatedAt = options.updatedAt;
  marketIndex.plugins = plugins;
  validateMarketIndex(
    marketIndex,
    options.release ? "dist-release/market-index.json" : "dist-market/market-index.json",
    { flat: options.release },
  );
  const marketBytes = Buffer.from(`${JSON.stringify(marketIndex, null, 2)}\n`, "utf8");

  if (options.release) {
    await rm(DIST_RELEASE_DIR, { recursive: true, force: true });
    await mkdir(DIST_RELEASE_DIR, { recursive: true });
    for (const { artifact, manifest } of built) {
      const scriptName = `${manifest.id}-${manifest.version}.bibi-asr.js`;
      await writeAtomic(path.join(DIST_RELEASE_DIR, scriptName), artifact.scriptBytes);
    }
    for (const [originalName, bytes] of iconSelection.iconFiles) {
      const flatName = flatIconNames.get(originalName);
      await writeAtomic(path.join(DIST_RELEASE_DIR, flatName), bytes);
    }
    await writeAtomic(RELEASE_MARKET_INDEX_PATH, marketBytes);
    const writtenIndex = JSON.parse(await readFile(RELEASE_MARKET_INDEX_PATH, "utf8"));
    const verified = validateMarketFiles(writtenIndex, DIST_RELEASE_DIR, "dist-release", {
      flat: true,
    });
    for (const [originalName, expectedBytes] of iconSelection.iconFiles) {
      const flatName = flatIconNames.get(originalName);
      const diskBytes = await readFile(path.join(DIST_RELEASE_DIR, flatName));
      if (!diskBytes.equals(expectedBytes)) {
        throw new Error(`dist-release/${flatName}: icon bytes mismatch after write`);
      }
    }
    for (const plugin of writtenIndex.plugins) {
      console.log(
        `release ${plugin.id} ${plugin.version} -> ` +
          `dist-release/${plugin.id}-${plugin.version}.bibi-asr.js (sha256 ${plugin.sha256})`,
      );
    }
    console.log(
      `dist-release/market-index.json now lists ${verified.pluginCount} plugin(s), ` +
        `${iconSelection.iconFiles.size} icon file(s)` +
        (options.updatedAt === null
          ? " (updatedAt omitted for determinism)"
          : ` (updatedAt ${options.updatedAt})`),
    );
    return;
  }

  const standaloneIds = new Set(
    built
      .filter(({ source }) => source.kind === "standalone")
      .map(({ manifest }) => manifest.id),
  );
  const homepageBytes = Buffer.from(
    renderMarketHomepage(marketIndex, {
      siteBaseUrl: options.baseUrl ?? DEFAULT_PUBLIC_BASE_URL,
      standaloneIds,
    }),
    "utf8",
  );

  // Everything is built and validated in memory before replacing dist-market/.
  await rm(DIST_MARKET_DIR, { recursive: true, force: true });
  await mkdir(DIST_MARKET_DIR, { recursive: true });
  for (const { artifact, manifest } of built) {
    const scriptRel = `plugins/${manifest.id}.bibi-asr.js`;
    await writeAtomic(path.join(DIST_MARKET_DIR, ...scriptRel.split("/")), artifact.scriptBytes);
  }
  for (const [name, bytes] of iconSelection.iconFiles) {
    await writeAtomic(path.join(DIST_MARKET_DIR, "icons", name), bytes);
  }
  await writeAtomic(path.join(DIST_MARKET_DIR, ".nojekyll"), Buffer.alloc(0));
  await writeAtomic(MARKET_INDEX_PATH, marketBytes);
  await writeAtomic(HOMEPAGE_PATH, homepageBytes);

  const writtenIndex = JSON.parse(await readFile(MARKET_INDEX_PATH, "utf8"));
  const verified = validateMarketFiles(writtenIndex, DIST_MARKET_DIR, "dist-market");
  for (const [name, expectedBytes] of iconSelection.iconFiles) {
    const diskBytes = await readFile(path.join(DIST_MARKET_DIR, "icons", name));
    if (!diskBytes.equals(expectedBytes)) {
      throw new Error(`dist-market/icons/${name}: icon bytes mismatch after write`);
    }
  }
  const writtenHomepage = await readFile(HOMEPAGE_PATH);
  if (!writtenHomepage.equals(homepageBytes)) {
    throw new Error("dist-market/index.html: homepage bytes mismatch after write");
  }

  for (const plugin of writtenIndex.plugins) {
    console.log(`market ${plugin.id} ${plugin.version} -> dist-market/${plugin.scriptUrl.startsWith("https://") ? `plugins/${plugin.id}.bibi-asr.js` : plugin.scriptUrl} (sha256 ${plugin.sha256})`);
  }
  console.log(
    `dist-market/market-index.json now lists ${verified.pluginCount} plugin(s), ` +
      `${iconSelection.iconFiles.size} icon file(s)` +
      (options.updatedAt === null ? " (updatedAt omitted for determinism)" : ` (updatedAt ${options.updatedAt})`),
  );
  console.log(
    `dist-market/index.html generated (${standaloneIds.size} standalone highlighted, ` +
      `${homepageBytes.length} bytes)`,
  );
}

export { MARKET_METADATA, buildMarketEntry, compareIds, normalizeBaseUrl };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`build-market: ${error?.message || error}`);
    process.exitCode = 1;
  });
}
