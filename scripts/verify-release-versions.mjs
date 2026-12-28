#!/usr/bin/env node
// Prevent overwriting an already-published versioned release asset with new bytes.
import { readFile } from "node:fs/promises";

async function readIndex(filePath) {
  const raw = await readFile(filePath, "utf8");
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.plugins)) {
    throw new Error(`${filePath}: expected a market index with a plugins array`);
  }
  return parsed;
}

async function main() {
  const [previousPath, nextPath] = process.argv.slice(2);
  if (!previousPath || !nextPath || process.argv.length > 4) {
    console.error(
      "Usage: node scripts/verify-release-versions.mjs <previous-index.json> <next-index.json>",
    );
    process.exitCode = 1;
    return;
  }
  const [previous, next] = await Promise.all([readIndex(previousPath), readIndex(nextPath)]);
  const previousById = new Map(previous.plugins.map((plugin) => [plugin.id, plugin]));
  const violations = [];
  for (const plugin of next.plugins) {
    if (!plugin || typeof plugin !== "object") continue;
    const oldPlugin = previousById.get(plugin.id);
    if (!oldPlugin) continue;
    if (oldPlugin.sha256 !== plugin.sha256 && oldPlugin.version === plugin.version) {
      violations.push(
        `${plugin.id}: version ${plugin.version} already exists with sha256 ${oldPlugin.sha256}, ` +
          `but the new build has sha256 ${plugin.sha256}`,
      );
    }
  }
  if (violations.length > 0) {
    console.error("Release version check failed:");
    for (const violation of violations) {
      console.error(`  - ${violation}`);
    }
    console.error(
      "Bump the plugin version whenever its script content changes so the versioned release " +
        "filename changes and mirror caches do not serve stale bytes.",
    );
    process.exitCode = 1;
    return;
  }
  console.log(
    `Release version check passed: ${next.plugins.length} plugin(s) checked against ${previous.plugins.length} previous plugin(s).`,
  );
}

main().catch((error) => {
  console.error(`verify-release-versions: ${error?.message || error}`);
  process.exitCode = 1;
});
