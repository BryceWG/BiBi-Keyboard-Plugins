// Self-contained static landing page for the official plugin market (no external assets or scripts).

const DEFAULT_REPO_URL = "https://github.com/BryceWG/BiBi-Keyboard-Plugins";

const TAG_LABELS = Object.freeze({
  online: { zh: "在线", en: "Online" },
  local: { zh: "本地", en: "Local" },
  non_streaming: { zh: "非流式", en: "Non-streaming" },
  streaming: { zh: "流式", en: "Streaming" },
  pseudo_streaming: { zh: "伪流式", en: "Pseudo-streaming" },
  recommended: { zh: "推荐", en: "Recommended" },
  custom: { zh: "自定义", en: "Custom" },
  accurate: { zh: "高精度", en: "Accurate" },
});

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function localizedPair(value) {
  if (typeof value === "string") return { zh: value, en: value };
  if (!value || typeof value !== "object") return { zh: "", en: "" };
  const en = typeof value.default === "string" ? value.default : "";
  const zhCN = typeof value["zh-CN"] === "string" ? value["zh-CN"] : "";
  const zhTW = typeof value["zh-TW"] === "string" ? value["zh-TW"] : "";
  const zh = zhCN || zhTW || en;
  return { zh: zh || en, en: en || zh };
}

function pair(zh, en) {
  return { zh, en };
}

function dualText(pairValue, tag = "span", className = "") {
  const cls = className ? ` ${className}` : "";
  return (
    `<${tag} class="lang lang-zh${cls}">${escapeHtml(pairValue.zh)}</${tag}>` +
    `<${tag} class="lang lang-en${cls}">${escapeHtml(pairValue.en)}</${tag}>`
  );
}

function tagBadge(tag) {
  const known = TAG_LABELS[tag];
  if (known) return dualText(known);
  return `<span>${escapeHtml(tag)}</span>`;
}

function renderIcon(icon, id) {
  const fallback = () => {
    const initials = String(id).replace(/[^a-z0-9]/gi, "").slice(0, 2).toUpperCase() || "ASR";
    return `<span class="icon-fallback" aria-hidden="true">${escapeHtml(initials)}</span>`;
  };
  if (typeof icon === "string" && icon.length > 0) {
    return `<img class="plugin-icon" src="${escapeHtml(icon)}" alt="" width="40" height="40" loading="lazy" decoding="async">`;
  }
  if (icon && typeof icon === "object" && typeof icon.light === "string" && icon.light.length > 0) {
    const dark = typeof icon.dark === "string" && icon.dark.length > 0 ? icon.dark : icon.light;
    return (
      `<img class="plugin-icon icon-light" src="${escapeHtml(icon.light)}" alt="" width="40" height="40" loading="lazy" decoding="async">` +
      `<img class="plugin-icon icon-dark" src="${escapeHtml(dark)}" alt="" width="40" height="40" loading="lazy" decoding="async">`
    );
  }
  return fallback();
}

function renderPluginCard(plugin, { standalone, siteBaseUrl }) {
  const isLocal = plugin.runtime === "local_sherpa";
  const runtimeKey = isLocal ? "local" : "online";
  const name = localizedPair(plugin.name);
  const description = localizedPair(plugin.description);
  const tags = Array.isArray(plugin.tags) ? plugin.tags : [];
  const tagsHtml = tags.length
    ? tags.map((tag) => `<span class="tag">${tagBadge(tag)}</span>`).join("")
    : "";
  const searchBlob = [
    plugin.id,
    plugin.version,
    plugin.runtime,
    runtimeKey,
    standalone ? "独立扩展 standalone extension" : "内置 builtin",
    name.zh,
    name.en,
    description.zh,
    description.en,
    ...tags,
  ]
    .join(" ")
    .toLowerCase();
  const relativeScript = `plugins/${plugin.id}.bibi-asr.js`;
  const copyUrl = `${siteBaseUrl}/plugins/${plugin.id}.bibi-asr.js`;
  const versionLabel = String(plugin.version ?? "").replace(/^v/i, "");

  return `<article class="plugin-card${standalone ? " is-standalone" : ""}" data-plugin-id="${escapeHtml(plugin.id)}" data-runtime="${runtimeKey}" data-search="${escapeHtml(searchBlob)}">
  <div class="card-head">
    <div class="icon-wrap">${renderIcon(plugin.icon, plugin.id)}</div>
    <div class="card-heading">
      <div class="card-title-row">
        <h3 class="card-title">${dualText(name)}</h3>
        <span class="version-badge">v${escapeHtml(versionLabel)}</span>
      </div>
      <div class="card-meta">
        <code class="plugin-id">${escapeHtml(plugin.id)}</code>
        <span class="pill ${standalone ? "pill-standalone" : "pill-builtin"}">${dualText(pair(standalone ? "独立扩展" : "内置", standalone ? "Standalone" : "Built-in"))}</span>
        <span class="pill pill-runtime">${dualText(isLocal ? pair("本地", "Local") : pair("在线", "Online"))}</span>
      </div>
    </div>
  </div>
  <p class="card-desc">${dualText(description)}</p>
  <div class="tags">${tagsHtml}</div>
  <div class="card-actions">
    <a class="btn btn-primary" href="${escapeHtml(relativeScript)}" download="${escapeHtml(`${plugin.id}.bibi-asr.js`)}">${dualText(pair("下载 .bibi-asr.js", "Download .bibi-asr.js"))}</a>
    <button type="button" class="btn btn-ghost copy-btn" data-copy="${escapeHtml(copyUrl)}"><span class="lang lang-zh copy-label-zh">复制直链</span><span class="lang lang-en copy-label-en">Copy link</span></button>
  </div>
</article>`;
}

function renderGroup(groupKey, title, plugins, options) {
  if (plugins.length === 0) return "";
  const cards = plugins
    .map((plugin) => renderPluginCard(plugin, { ...options, standalone: groupKey === "standalone" }))
    .join("\n");
  return `<section class="catalog-group group-${groupKey}" data-group="${groupKey}">
  <div class="group-head">
    <h3 class="group-title">${dualText(title)}</h3>
    <span class="group-count">${plugins.length}</span>
  </div>
  <div class="plugin-grid">
${cards}
  </div>
</section>`;
}

export function renderMarketHomepage(index, { siteBaseUrl, standaloneIds = new Set() } = {}) {
  const baseUrl = String(siteBaseUrl || DEFAULT_REPO_URL).replace(/\/+$/, "");
  const marketIndexUrl = `${baseUrl}/market-index.json`;
  const repoUrl =
    typeof index?.market?.homepage === "string" && index.market.homepage.startsWith("https://")
      ? index.market.homepage
      : DEFAULT_REPO_URL;
  const plugins = Array.isArray(index?.plugins) ? index.plugins : [];
  const standalonePlugins = plugins.filter((plugin) => standaloneIds.has(plugin.id));
  const builtinPlugins = plugins.filter((plugin) => !standaloneIds.has(plugin.id));
  const onlineCount = plugins.filter((plugin) => plugin.runtime !== "local_sherpa").length;
  const localCount = plugins.length - onlineCount;
  const updatedAt = typeof index?.updatedAt === "string" ? index.updatedAt : null;

  const updatedAtHtml = updatedAt
    ? `<span class="hero-stat"><span class="lang lang-zh">市场更新于</span><span class="lang lang-en">Updated</span> <time datetime="${escapeHtml(updatedAt)}">${escapeHtml(updatedAt)}</time></span>`
    : "";

  const standaloneHtml = renderGroup(
    "standalone",
    pair("独立扩展", "Standalone extensions"),
    standalonePlugins,
    { siteBaseUrl: baseUrl },
  );
  const builtinHtml = renderGroup(
    "builtin",
    pair("内置插件", "Built-in plugins"),
    builtinPlugins,
    { siteBaseUrl: baseUrl },
  );

  return `<!DOCTYPE html>
<html lang="zh-CN" data-lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="description" content="说点啥（BiBi Keyboard）官方插件市场：语音识别插件索引、使用引导与单文件插件下载。">
  <title>说点啥（BiBi Keyboard）官方插件市场</title>
  <script>
    (function () {
      try {
        var saved = window.localStorage.getItem("bibi-market-lang");
        var lang = saved === "zh-CN" || saved === "en"
          ? saved
          : ((navigator.language || "zh-CN").toLowerCase().indexOf("zh") === 0 ? "zh-CN" : "en");
        document.documentElement.setAttribute("lang", lang === "zh-CN" ? "zh-CN" : "en");
        document.documentElement.setAttribute("data-lang", lang);
      } catch (error) {}
    })();
  </script>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f4f7fc;
      --surface: #ffffff;
      --surface-soft: #f7f9fe;
      --surface-tint: #eef4ff;
      --border: #dce5f2;
      --border-strong: #c8d5e8;
      --text: #142033;
      --muted: #5d6e86;
      --accent: #2563eb;
      --accent-strong: #1d4ed8;
      --accent-contrast: #ffffff;
      --accent-soft: #e8f0ff;
      --success: #15803d;
      --shadow: 0 14px 38px rgba(20, 32, 51, 0.08);
      --shadow-soft: 0 4px 16px rgba(20, 32, 51, 0.05);
      --radius-lg: 22px;
      --radius-md: 16px;
      --radius-sm: 11px;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0a1020;
        --surface: #111a2e;
        --surface-soft: #16213a;
        --surface-tint: #17284a;
        --border: #263551;
        --border-strong: #34486b;
        --text: #eef4ff;
        --muted: #9db0cd;
        --accent: #6ea8ff;
        --accent-strong: #9cc4ff;
        --accent-contrast: #081121;
        --accent-soft: #17284a;
        --success: #4ade80;
        --shadow: 0 16px 42px rgba(0, 0, 0, 0.34);
        --shadow-soft: 0 4px 18px rgba(0, 0, 0, 0.22);
      }
    }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    html { scroll-behavior: smooth; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      font-size: 15px;
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
    }
    a { color: inherit; }
    button, input { font: inherit; }
    .page {
      width: min(1120px, 100%);
      margin: 0 auto;
      padding: 0 22px 44px;
    }
    .topbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding: 22px 0 18px;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 11px;
      text-decoration: none;
      color: var(--text);
    }
    .brand-mark {
      width: 38px;
      height: 38px;
      display: grid;
      place-items: center;
      border-radius: 12px;
      background: var(--accent);
      color: var(--accent-contrast);
      box-shadow: var(--shadow-soft);
      flex: 0 0 auto;
    }
    .brand-mark svg { width: 22px; height: 22px; display: block; }
    .brand-text { display: flex; flex-direction: column; line-height: 1.2; }
    .brand-title { font-weight: 750; font-size: 16px; letter-spacing: -0.01em; }
    .brand-sub { font-size: 12px; color: var(--muted); margin-top: 2px; }
    .topbar-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
    .nav-link {
      padding: 8px 12px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--muted);
      text-decoration: none;
      font-size: 13px;
      font-weight: 600;
      transition: border-color 0.15s ease, color 0.15s ease, background 0.15s ease;
    }
    .nav-link:hover { color: var(--text); border-color: var(--border-strong); }
    .lang-switch {
      display: inline-flex;
      padding: 3px;
      gap: 2px;
      border-radius: 11px;
      border: 1px solid var(--border);
      background: var(--surface);
    }
    .lang-btn {
      border: 0;
      border-radius: 8px;
      padding: 5px 10px;
      background: transparent;
      color: var(--muted);
      font-size: 13px;
      font-weight: 650;
      cursor: pointer;
      transition: background 0.15s ease, color 0.15s ease;
    }
    .lang-btn:hover { color: var(--text); }
    .lang-btn.is-active { background: var(--accent); color: var(--accent-contrast); }
    .hero-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow);
      padding: clamp(22px, 4vw, 38px);
      margin-bottom: 28px;
      position: relative;
      overflow: hidden;
    }
    .hero-card::after {
      content: "";
      position: absolute;
      width: 240px;
      height: 240px;
      border-radius: 50%;
      right: -110px;
      top: -130px;
      background: var(--accent-soft);
      opacity: 0.75;
      pointer-events: none;
    }
    .hero-header, .market-url-panel, .steps, .hero-footer { position: relative; z-index: 1; }
    .eyebrow {
      margin: 0 0 10px;
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 5px 10px;
      border-radius: 999px;
      background: var(--accent-soft);
      color: var(--accent-strong);
      font-size: 12px;
      font-weight: 750;
      letter-spacing: 0.02em;
    }
    .eyebrow-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--accent);
      display: inline-block;
    }
    h1 {
      margin: 0;
      max-width: 720px;
      font-size: clamp(26px, 4vw, 40px);
      line-height: 1.18;
      letter-spacing: -0.035em;
    }
    .lead {
      margin: 14px 0 0;
      max-width: 760px;
      color: var(--muted);
      font-size: clamp(14px, 1.7vw, 16px);
    }
    .market-url-panel {
      margin-top: 24px;
      padding: 18px;
      border-radius: var(--radius-md);
      background: var(--surface-soft);
      border: 1px solid var(--border);
    }
    .field-label {
      font-size: 12px;
      font-weight: 750;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
      margin-bottom: 9px;
    }
    .copy-field {
      display: flex;
      align-items: stretch;
      gap: 10px;
      flex-wrap: wrap;
    }
    .market-url {
      flex: 1 1 320px;
      min-width: 0;
      display: flex;
      align-items: center;
      padding: 10px 13px;
      border-radius: var(--radius-sm);
      background: var(--surface);
      border: 1px solid var(--border);
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12.5px;
      color: var(--text);
      overflow-wrap: anywhere;
    }
    .field-hint { margin: 9px 0 0; color: var(--muted); font-size: 12.5px; }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      min-height: 40px;
      padding: 8px 14px;
      border-radius: var(--radius-sm);
      border: 1px solid transparent;
      cursor: pointer;
      text-decoration: none;
      font-size: 13px;
      font-weight: 700;
      line-height: 1.3;
      transition: transform 0.15s ease, background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    }
    .btn:hover { transform: translateY(-1px); }
    .btn:active { transform: translateY(0); }
    .btn:focus-visible, .lang-btn:focus-visible, .filter-chip:focus-visible, input:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .btn-primary { background: var(--accent); color: var(--accent-contrast); }
    .btn-primary:hover { background: var(--accent-strong); }
    .btn-ghost {
      background: var(--surface);
      color: var(--text);
      border-color: var(--border);
    }
    .btn-ghost:hover { border-color: var(--border-strong); }
    .btn.is-copied {
      background: var(--success);
      border-color: var(--success);
      color: #ffffff;
    }
    .steps {
      list-style: none;
      padding: 0;
      margin: 24px 0 0;
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
    }
    .step {
      display: flex;
      gap: 12px;
      align-items: flex-start;
      padding: 15px;
      border-radius: var(--radius-md);
      background: var(--surface-soft);
      border: 1px solid var(--border);
    }
    .step-num {
      width: 26px;
      height: 26px;
      flex: 0 0 auto;
      display: grid;
      place-items: center;
      border-radius: 8px;
      background: var(--accent-soft);
      color: var(--accent-strong);
      font-size: 13px;
      font-weight: 800;
    }
    .step h3 { margin: 1px 0 5px; font-size: 14px; line-height: 1.35; }
    .step p { margin: 0; color: var(--muted); font-size: 12.5px; line-height: 1.55; }
    .hero-footer {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px 18px;
      margin-top: 20px;
      color: var(--muted);
      font-size: 12.5px;
    }
    .hero-stat { display: inline-flex; align-items: center; gap: 5px; flex-wrap: wrap; }
    .hero-stat strong { color: var(--text); }
    .hero-stat time { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
    .catalog-head {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      justify-content: space-between;
      gap: 10px;
      margin: 0 0 14px;
    }
    .catalog-head h2 {
      margin: 0;
      font-size: clamp(21px, 2.6vw, 27px);
      letter-spacing: -0.025em;
      line-height: 1.25;
    }
    .catalog-sub { margin: 6px 0 0; color: var(--muted); font-size: 13.5px; }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      padding: 12px;
      margin-bottom: 22px;
      border-radius: var(--radius-md);
      background: var(--surface);
      border: 1px solid var(--border);
      box-shadow: var(--shadow-soft);
    }
    .search-box {
      flex: 1 1 260px;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 0 11px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border);
      background: var(--surface-soft);
      min-height: 40px;
    }
    .search-box svg { width: 16px; height: 16px; color: var(--muted); flex: 0 0 auto; }
    .search-box input {
      width: 100%;
      min-width: 0;
      border: 0;
      outline: 0;
      background: transparent;
      color: var(--text);
      padding: 9px 0;
    }
    .search-box input::placeholder { color: var(--muted); }
    .filters { display: flex; flex-wrap: wrap; gap: 6px; }
    .filter-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 36px;
      padding: 6px 11px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--surface-soft);
      color: var(--muted);
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
      transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
    }
    .filter-chip:hover { color: var(--text); border-color: var(--border-strong); }
    .filter-chip.is-active {
      background: var(--accent);
      border-color: var(--accent);
      color: var(--accent-contrast);
    }
    .filter-chip .count {
      font-size: 11px;
      opacity: 0.8;
      font-variant-numeric: tabular-nums;
    }
    .result-count {
      margin-left: auto;
      color: var(--muted);
      font-size: 12.5px;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      padding: 0 4px;
    }
    .catalog-group { margin-bottom: 26px; }
    .group-head {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0 0 11px;
    }
    .group-title { margin: 0; font-size: 15px; letter-spacing: -0.01em; }
    .group-count {
      display: inline-grid;
      place-items: center;
      min-width: 24px;
      height: 22px;
      padding: 0 7px;
      border-radius: 999px;
      background: var(--surface-soft);
      border: 1px solid var(--border);
      color: var(--muted);
      font-size: 11.5px;
      font-weight: 750;
      font-variant-numeric: tabular-nums;
    }
    .group-standalone .group-title { color: var(--accent-strong); }
    .plugin-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
      gap: 14px;
    }
    .plugin-card {
      display: flex;
      flex-direction: column;
      gap: 13px;
      min-width: 0;
      padding: 17px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border);
      background: var(--surface);
      box-shadow: var(--shadow-soft);
      transition: transform 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease;
    }
    .plugin-card:hover {
      transform: translateY(-2px);
      border-color: var(--border-strong);
      box-shadow: var(--shadow);
    }
    .plugin-card.is-standalone {
      border-color: var(--accent);
      background: linear-gradient(180deg, var(--surface-tint), var(--surface) 70%);
    }
    .card-head { display: flex; align-items: flex-start; gap: 12px; }
    .icon-wrap {
      width: 46px;
      height: 46px;
      flex: 0 0 auto;
      display: grid;
      place-items: center;
      border-radius: 13px;
      background: var(--surface-soft);
      border: 1px solid var(--border);
      overflow: hidden;
    }
    .plugin-icon { width: 34px; height: 34px; object-fit: contain; display: block; }
    .icon-dark { display: none; }
    @media (prefers-color-scheme: dark) {
      .icon-light { display: none; }
      .icon-dark { display: block; }
    }
    .icon-fallback {
      display: grid;
      place-items: center;
      width: 100%;
      height: 100%;
      background: var(--accent-soft);
      color: var(--accent-strong);
      font-size: 13px;
      font-weight: 800;
      letter-spacing: 0.02em;
    }
    .card-heading { min-width: 0; flex: 1; }
    .card-title-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
    .card-title { margin: 0; font-size: 15.5px; line-height: 1.35; letter-spacing: -0.015em; overflow-wrap: anywhere; }
    .version-badge {
      flex: 0 0 auto;
      padding: 2px 7px;
      border-radius: 999px;
      background: var(--surface-soft);
      border: 1px solid var(--border);
      color: var(--muted);
      font-size: 11px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .card-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 7px; }
    .plugin-id {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 11px;
      color: var(--muted);
      background: var(--surface-soft);
      border: 1px solid var(--border);
      border-radius: 7px;
      padding: 1px 6px;
    }
    .pill {
      display: inline-flex;
      align-items: center;
      padding: 2px 7px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      border: 1px solid transparent;
    }
    .pill-standalone { background: var(--accent-soft); color: var(--accent-strong); border-color: var(--accent); }
    .pill-builtin { background: var(--surface-soft); color: var(--muted); border-color: var(--border); }
    .pill-runtime { background: var(--surface-soft); color: var(--muted); border-color: var(--border); }
    .card-desc { margin: 0; color: var(--muted); font-size: 13px; line-height: 1.58; min-height: 2.9em; }
    .tags { display: flex; flex-wrap: wrap; gap: 5px; margin-top: auto; }
    .tag {
      display: inline-flex;
      align-items: center;
      padding: 2px 7px;
      border-radius: 7px;
      background: var(--surface-soft);
      border: 1px solid var(--border);
      color: var(--muted);
      font-size: 11px;
      line-height: 1.4;
    }
    .card-actions { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 2px; }
    .card-actions .btn { flex: 1 1 128px; min-height: 36px; padding: 7px 10px; font-size: 12px; }
    .empty-state {
      padding: 34px 18px;
      border-radius: var(--radius-md);
      border: 1px dashed var(--border-strong);
      text-align: center;
      color: var(--muted);
      background: var(--surface);
    }
    .footer {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 8px 16px;
      padding-top: 20px;
      border-top: 1px solid var(--border);
      color: var(--muted);
      font-size: 12px;
    }
    .footer a { text-decoration: none; font-weight: 650; }
    .footer a:hover { color: var(--text); }
    .lang-en { display: none; }
    html[data-lang="en"] .lang-zh { display: none; }
    html[data-lang="en"] .lang-en { display: inline; }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }
    @media (max-width: 760px) {
      .page { padding: 0 14px 34px; }
      .topbar { padding-top: 16px; }
      .steps { grid-template-columns: 1fr; }
      .topbar-actions { width: 100%; justify-content: space-between; }
      .plugin-grid { grid-template-columns: 1fr; }
      .result-count { margin-left: 0; }
    }
    @media (prefers-reduced-motion: reduce) {
      * { transition: none !important; scroll-behavior: auto !important; }
    }
  </style>
</head>
<body>
  <div class="page" id="top">
    <header class="topbar">
      <a class="brand" href="#top" aria-label="BiBi Keyboard Plugin Market">
        <span class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round">
            <path d="M4 10v4M8 6v12M12 9v6M16 5v14M20 10v4"/>
          </svg>
        </span>
        <span class="brand-text">
          <span class="brand-title"><span class="lang lang-zh">说点啥</span><span class="lang lang-en">BiBi Keyboard</span></span>
          <span class="brand-sub"><span class="lang lang-zh">官方插件市场</span><span class="lang lang-en">Official Plugin Market</span></span>
        </span>
      </a>
      <div class="topbar-actions">
        <a class="nav-link" href="${escapeHtml(repoUrl)}" target="_blank" rel="noopener noreferrer">GitHub</a>
        <a class="nav-link" href="market-index.json">market-index.json</a>
        <div class="lang-switch" role="group" aria-label="Language / 语言">
          <button type="button" class="lang-btn is-active" data-lang-switch="zh-CN" aria-pressed="true">中文</button>
          <button type="button" class="lang-btn" data-lang-switch="en" aria-pressed="false">English</button>
        </div>
      </div>
    </header>

    <main>
      <section class="hero-card" aria-labelledby="hero-title">
        <div class="hero-header">
          <p class="eyebrow"><span class="eyebrow-dot" aria-hidden="true"></span>${dualText(pair("官方插件市场", "Official Plugin Market"))}</p>
          <h1 id="hero-title">${dualText(pair("说点啥（BiBi Keyboard）官方插件市场", "BiBi Keyboard Official Plugin Market"))}</h1>
          <p class="lead">${dualText(pair(
            "这里收录说点啥（BiBi Keyboard）官方内置与独立扩展的语音识别插件，支持在线批处理与本地离线模型。可在应用内直接添加官方市场源，也可按需下载单文件插件。",
            "Official built-in and standalone speech recognition plugins for BiBi Keyboard, covering online batch transcription and offline local models. Add the official market source in the app, or download any single-file plugin below.",
          ))}</p>
        </div>

        <div class="market-url-panel">
          <div class="field-label">${dualText(pair("官方市场索引地址", "Official market index URL"))}</div>
          <div class="copy-field">
            <code class="market-url">${escapeHtml(marketIndexUrl)}</code>
            <button type="button" class="btn btn-primary copy-btn" data-copy="${escapeHtml(marketIndexUrl)}"><span class="lang lang-zh copy-label-zh">复制地址</span><span class="lang lang-en copy-label-en">Copy URL</span></button>
          </div>
          <p class="field-hint">${dualText(pair(
            "说点啥已默认内置官方源；如果手动配置市场源，请使用以上 HTTPS 地址。",
            "BiBi Keyboard ships with this official source built in; use the HTTPS URL above if you add the source manually.",
          ))}</p>
        </div>

        <ol class="steps">
          <li class="step">
            <span class="step-num">1</span>
            <div>
              <h3>${dualText(pair("打开说点啥", "Open BiBi Keyboard"))}</h3>
              <p>${dualText(pair("在 Android 设备上打开说点啥（BiBi Keyboard）。", "Open BiBi Keyboard on your Android device."))}</p>
            </div>
          </li>
          <li class="step">
            <span class="step-num">2</span>
            <div>
              <h3>${dualText(pair("进入插件市场", "Open Plugin Market"))}</h3>
              <p>${dualText(pair("进入「语音识别设置 → 供应商管理 → 插件市场」。", "Go to ASR settings → Provider management → Plugin market."))}</p>
            </div>
          </li>
          <li class="step">
            <span class="step-num">3</span>
            <div>
              <h3>${dualText(pair("浏览并安装", "Browse and install"))}</h3>
              <p>${dualText(pair("官方源已默认内置，可直接浏览安装；也可手动添加上方市场索引地址。", "The official source is built in — browse and install directly, or add the market index URL above manually."))}</p>
            </div>
          </li>
        </ol>

        <div class="hero-footer">
          <span class="hero-stat"><span class="lang lang-zh">共 <strong>${plugins.length}</strong> 个插件</span><span class="lang lang-en"><strong>${plugins.length}</strong> plugins</span></span>
          <span class="hero-stat"><span class="lang lang-zh">独立扩展 <strong>${standalonePlugins.length}</strong></span><span class="lang lang-en"><strong>${standalonePlugins.length}</strong> standalone</span></span>
          <span class="hero-stat"><span class="lang lang-zh">在线 <strong>${onlineCount}</strong> · 本地 <strong>${localCount}</strong></span><span class="lang lang-en"><strong>${onlineCount}</strong> online · <strong>${localCount}</strong> local</span></span>
          ${updatedAtHtml}
        </div>
      </section>

      <section class="catalog-section" aria-labelledby="catalog-title">
        <div class="catalog-head">
          <div>
            <h2 id="catalog-title">${dualText(pair("已收录插件", "Included plugins"))}</h2>
            <p class="catalog-sub">${dualText(pair(
              "独立扩展优先展示；支持按名称、ID、简介或标签搜索，并按在线 / 本地筛选。",
              "Standalone extensions come first; search by name, ID, description or tag and filter by online / local.",
            ))}</p>
          </div>
        </div>

        <div class="toolbar">
          <label class="search-box">
            <span class="sr-only"><span class="lang lang-zh">搜索插件</span><span class="lang lang-en">Search plugins</span></span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
            <input id="plugin-search" type="search" data-placeholder-zh="搜索插件名称、ID、简介或标签…" data-placeholder-en="Search plugin name, ID, description or tag…" placeholder="搜索插件名称、ID、简介或标签…" autocomplete="off" spellcheck="false">
          </label>
          <div class="filters" role="group" aria-label="Runtime filter / 运行方式筛选">
            <button type="button" class="filter-chip is-active" data-filter="all" aria-pressed="true">${dualText(pair("全部", "All"))}<span class="count">${plugins.length}</span></button>
            <button type="button" class="filter-chip" data-filter="online" aria-pressed="false">${dualText(pair("在线", "Online"))}<span class="count">${onlineCount}</span></button>
            <button type="button" class="filter-chip" data-filter="local" aria-pressed="false">${dualText(pair("本地", "Local"))}<span class="count">${localCount}</span></button>
          </div>
          <span class="result-count" aria-live="polite"><span id="visible-count">${plugins.length}</span> / ${plugins.length}</span>
        </div>

        ${standaloneHtml}
        ${builtinHtml}

        <div id="empty-state" class="empty-state" hidden>${dualText(pair("没有匹配的插件，试试更换关键词或筛选条件。", "No matching plugins. Try a different keyword or filter."))}</div>
      </section>
    </main>

    <footer class="footer">
      <span>${dualText(pair("说点啥（BiBi Keyboard）官方插件市场 · 静态页面由 build:market 生成", "BiBi Keyboard Official Plugin Market · static page generated by build:market"))}</span>
      <span class="footer-links"><a href="${escapeHtml(repoUrl)}" target="_blank" rel="noopener noreferrer">GitHub</a> · <a href="market-index.json">market-index.json</a></span>
    </footer>
  </div>
  <script>
    (function () {
      var root = document.documentElement;
      var titleZh = "说点啥（BiBi Keyboard）官方插件市场";
      var titleEn = "BiBi Keyboard Official Plugin Market";
      var langButtons = Array.prototype.slice.call(document.querySelectorAll("[data-lang-switch]"));
      var copyButtons = Array.prototype.slice.call(document.querySelectorAll(".copy-btn"));
      var searchInput = document.getElementById("plugin-search");
      var filterButtons = Array.prototype.slice.call(document.querySelectorAll("[data-filter]"));
      var cards = Array.prototype.slice.call(document.querySelectorAll(".plugin-card"));
      var groups = Array.prototype.slice.call(document.querySelectorAll(".catalog-group"));
      var emptyState = document.getElementById("empty-state");
      var visibleCount = document.getElementById("visible-count");
      var currentFilter = "all";

      function detectLang() {
        try {
          var saved = window.localStorage.getItem("bibi-market-lang");
          if (saved === "zh-CN" || saved === "en") return saved;
        } catch (error) {}
        return (navigator.language || "zh-CN").toLowerCase().indexOf("zh") === 0 ? "zh-CN" : "en";
      }

      function applyLang(lang) {
        root.setAttribute("lang", lang === "zh-CN" ? "zh-CN" : "en");
        root.setAttribute("data-lang", lang);
        try {
          window.localStorage.setItem("bibi-market-lang", lang);
        } catch (error) {}
        langButtons.forEach(function (button) {
          var active = button.getAttribute("data-lang-switch") === lang;
          button.classList.toggle("is-active", active);
          button.setAttribute("aria-pressed", active ? "true" : "false");
        });
        if (searchInput) {
          var placeholder = lang === "zh-CN"
            ? searchInput.getAttribute("data-placeholder-zh")
            : searchInput.getAttribute("data-placeholder-en");
          if (placeholder) searchInput.setAttribute("placeholder", placeholder);
        }
        document.title = lang === "zh-CN" ? titleZh : titleEn;
      }

      function applyFilters() {
        var query = (searchInput && searchInput.value ? searchInput.value : "").trim().toLowerCase();
        var shown = 0;
        cards.forEach(function (card) {
          var runtime = card.getAttribute("data-runtime") || "";
          var text = card.getAttribute("data-search") || "";
          var matchesFilter = currentFilter === "all" || runtime === currentFilter;
          var matchesSearch = query.length === 0 || text.indexOf(query) !== -1;
          var visible = matchesFilter && matchesSearch;
          card.hidden = !visible;
          if (visible) shown += 1;
        });
        groups.forEach(function (group) {
          group.hidden = group.querySelector(".plugin-card:not([hidden])") === null;
        });
        if (emptyState) emptyState.hidden = shown !== 0;
        if (visibleCount) visibleCount.textContent = String(shown);
      }

      function legacyCopy(text) {
        var area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        var ok = false;
        try {
          ok = document.execCommand("copy");
        } catch (error) {}
        document.body.removeChild(area);
        if (!ok) throw new Error("copy failed");
      }

      function copyText(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          return navigator.clipboard.writeText(text).catch(function () {
            legacyCopy(text);
          });
        }
        return Promise.resolve().then(function () {
          legacyCopy(text);
        });
      }

      var copyTimers = new WeakMap();

      function showCopyFeedback(button, ok) {
        var labelZh = button.querySelector(".copy-label-zh");
        var labelEn = button.querySelector(".copy-label-en");
        if (!button.getAttribute("data-original-zh")) {
          button.setAttribute("data-original-zh", labelZh ? labelZh.textContent : "");
          button.setAttribute("data-original-en", labelEn ? labelEn.textContent : "");
        }
        var previous = copyTimers.get(button);
        if (previous) window.clearTimeout(previous);
        if (labelZh) labelZh.textContent = ok ? "已复制" : "复制失败";
        if (labelEn) labelEn.textContent = ok ? "Copied" : "Copy failed";
        button.classList.toggle("is-copied", ok);
        var timer = window.setTimeout(function () {
          if (labelZh) labelZh.textContent = button.getAttribute("data-original-zh") || "";
          if (labelEn) labelEn.textContent = button.getAttribute("data-original-en") || "";
          button.classList.remove("is-copied");
        }, 1800);
        copyTimers.set(button, timer);
      }

      langButtons.forEach(function (button) {
        button.addEventListener("click", function () {
          applyLang(button.getAttribute("data-lang-switch"));
        });
      });

      filterButtons.forEach(function (button) {
        button.addEventListener("click", function () {
          currentFilter = button.getAttribute("data-filter") || "all";
          filterButtons.forEach(function (item) {
            var active = item === button;
            item.classList.toggle("is-active", active);
            item.setAttribute("aria-pressed", active ? "true" : "false");
          });
          applyFilters();
        });
      });

      if (searchInput) searchInput.addEventListener("input", applyFilters);

      copyButtons.forEach(function (button) {
        button.addEventListener("click", function () {
          var value = button.getAttribute("data-copy") || "";
          copyText(value).then(function () {
            showCopyFeedback(button, true);
          }, function () {
            showCopyFeedback(button, false);
          });
        });
      });

      applyLang(detectLang());
      applyFilters();
    })();
  </script>
</body>
</html>
`;
}
