#!/usr/bin/env node
// Build independently installable local plugins under standalone/ without adding them to dist.
import { mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPlugin, writeAtomic } from "./build-plugins.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_DIR = path.join(ROOT, "standalone");
const DIST_DIR = path.join(ROOT, "dist-standalone");

async function discoverStandalone() {
  let entries;
  try {
    entries = await readdir(SOURCE_DIR, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === "ENOENT") return [];
    throw error;
  }
  const result = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".") || entry.name.startsWith("_")) continue;
    const entryPath = path.join(SOURCE_DIR, entry.name, "index.ts");
    try {
      await readdir(path.join(SOURCE_DIR, entry.name));
      result.push({ name: entry.name, entryPath });
    } catch (error) {
      if (error && error.code === "ENOENT") continue;
      throw error;
    }
  }
  return result.sort((a, b) => a.name.localeCompare(b.name));
}

async function main() {
  const plugins = await discoverStandalone();
  if (plugins.length === 0) {
    console.log("No standalone plugins found under standalone/<id>/index.ts");
    return;
  }
  const built = [];
  for (const plugin of plugins) {
    built.push(await buildPlugin(plugin));
  }
  await rm(DIST_DIR, { recursive: true, force: true });
  await mkdir(DIST_DIR, { recursive: true });
  for (const artifact of built) {
    await writeAtomic(path.join(DIST_DIR, artifact.entry.script), artifact.scriptBytes);
    await writeAtomic(path.join(DIST_DIR, artifact.entry.manifest), artifact.manifestBytes);
    const { id, version, script, sha256 } = artifact.entry;
    console.log(`built standalone ${id} ${version} -> dist-standalone/${script} (sha256 ${sha256})`);
  }
}

main().catch((error) => {
  console.error(`build-standalone: ${error?.message || error}`);
  process.exitCode = 1;
});
