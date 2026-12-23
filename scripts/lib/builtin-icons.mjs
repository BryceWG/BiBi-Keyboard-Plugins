// Built-in and standalone plugin icon mapping backed by @lobehub/icons-static-webp
// or local custom WebP files under icons/custom/.
// Color icons reuse one WebP for both themes; monochrome brands ship light/dark files.
import { readFile } from "node:fs/promises";
import path from "node:path";

export const ICON_PACKAGE_NAME = "@lobehub/icons-static-webp";

function colorIcon(slug, output = `${slug}.webp`) {
  return Object.freeze({
    light: Object.freeze({ source: `light/${slug}-color.webp`, output }),
  });
}

function monochromeIcon(slug, outputBase = slug) {
  return Object.freeze({
    light: Object.freeze({ source: `light/${slug}.webp`, output: `${outputBase}-light.webp` }),
    dark: Object.freeze({ source: `dark/${slug}.webp`, output: `${outputBase}-dark.webp` }),
  });
}

function customIcon(slug, output = `${slug}.webp`) {
  return Object.freeze({
    light: Object.freeze({ custom: `icons/custom/${slug}.webp`, output }),
  });
}

function assertWebpBytes(bytes, source) {
  if (
    bytes.length < 12 ||
    bytes.subarray(0, 4).toString("ascii") !== "RIFF" ||
    bytes.subarray(8, 12).toString("ascii") !== "WEBP"
  ) {
    throw new Error(`Custom icon is not a valid WebP file: ${source}`);
  }
}

// Intentionally unmapped (no matching brand icon): giga_am, x_asr.
// They fall back to the host's semantic placeholder icon.
export const BUILTIN_ICON_MAP = Object.freeze({
  cohere: colorIcon("cohere"),
  cohere_nano: colorIcon("cohere"),
  dashscope: colorIcon("qwen"),
  deepseek: colorIcon("deepseek"),
  elevenlabs: monochromeIcon("elevenlabs"),
  firered_asr: customIcon("firered_asr"),
  funasr_nano: colorIcon("qwen"),
  gemini: colorIcon("gemini"),
  mimo: monochromeIcon("xiaomimimo", "mimo"),
  mistral: colorIcon("mistral"),
  openai: monochromeIcon("openai"),
  openrouter: colorIcon("openrouter"),
  parakeet: colorIcon("nvidia"),
  qwen3_asr: colorIcon("qwen"),
  sensevoice: colorIcon("modelscope"),
  // Fixed asset name so native siliconflow_free can reuse icons/siliconflow.webp.
  siliconflow: colorIcon("siliconcloud", "siliconflow.webp"),
  soniox: customIcon("soniox"),
  stepaudio: colorIcon("stepfun"),
  tencent: colorIcon("tencentcloud"),
  volc: colorIcon("doubao"),
  zhipu: colorIcon("zhipu"),
});

export async function loadBuiltinIcons(pluginIds, rootDir) {
  const packageDir = path.join(rootDir, "node_modules", ...ICON_PACKAGE_NAME.split("/"));
  const iconFiles = new Map();
  const iconSources = new Map();
  const bundledByPlugin = new Map();

  for (const pluginId of [...new Set(pluginIds)].sort()) {
    const mapping = BUILTIN_ICON_MAP[pluginId];
    if (!mapping) continue;
    const bundledIcon = {};
    for (const tone of ["light", "dark"]) {
      const entry = mapping[tone];
      if (!entry) continue;
      const isCustom = entry.custom !== undefined;
      const sourceKey = isCustom ? `custom:${entry.custom}` : `package:${entry.source}`;
      const previousSource = iconSources.get(entry.output);
      if (previousSource !== undefined && previousSource !== sourceKey) {
        throw new Error(
          `Built-in icon output conflict for '${entry.output}': ${previousSource} vs ${sourceKey}`,
        );
      }
      iconSources.set(entry.output, sourceKey);
      if (!iconFiles.has(entry.output)) {
        const sourceLabel = isCustom ? entry.custom : entry.source;
        const sourcePath = isCustom
          ? path.join(rootDir, ...entry.custom.split("/"))
          : path.join(packageDir, ...entry.source.split("/"));
        let bytes;
        try {
          bytes = await readFile(sourcePath);
        } catch (error) {
          throw new Error(
            `Missing ${isCustom ? "custom" : "built-in"} icon source for '${pluginId}' (${tone}): ${sourceLabel}: ${error?.message || error}`,
          );
        }
        if (bytes.length === 0) {
          throw new Error(`Built-in icon source is empty: ${sourceLabel}`);
        }
        if (isCustom) assertWebpBytes(bytes, sourceLabel);
        iconFiles.set(entry.output, bytes);
      }
      bundledIcon[tone] = `icons/${entry.output}`;
    }
    bundledByPlugin.set(pluginId, bundledIcon);
  }

  const sortedIconFiles = new Map(
    [...iconFiles.entries()].sort(([left], [right]) => left.localeCompare(right)),
  );
  return { bundledByPlugin, iconFiles: sortedIconFiles };
}
