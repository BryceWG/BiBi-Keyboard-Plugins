// Minimal GitHub Pages redirect stub. The official plugin market lives at bibi.brycewg.com/plugins/.

const MARKET_HOME_URL = "https://bibi.brycewg.com/plugins/";
const MARKET_INDEX_URL = "./market-index.json";
const REPO_URL = "https://github.com/BryceWG/BiBi-Keyboard-Plugins";

export function renderMarketHomepage() {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="refresh" content="0; url=${MARKET_HOME_URL}">
  <link rel="canonical" href="${MARKET_HOME_URL}">
  <title>BiBi Keyboard 插件市场</title>
  <script>window.location.replace("${MARKET_HOME_URL}");</script>
  <style>
    body { margin: 0; font: 15px/1.7 system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; color: #142033; background: #f7f9fe; }
    main { max-width: 38rem; margin: 16vh auto 0; padding: 0 1.5rem; }
    h1 { font-size: 1.35rem; }
    a { color: #2563eb; }
    .fallback { color: #5d6e86; }
  </style>
</head>
<body>
  <main>
    <h1>BiBi Keyboard 插件市场</h1>
    <p>正在前往官网插件市场…</p>
    <noscript>
      <p>无法自动跳转时，请使用以下链接：</p>
      <ul>
        <li><a href="${MARKET_HOME_URL}">前往官网插件市场</a></li>
        <li><a href="${MARKET_INDEX_URL}">市场索引</a></li>
        <li><a href="${REPO_URL}">GitHub 仓库</a></li>
      </ul>
    </noscript>
    <p class="fallback">
      <a href="${MARKET_HOME_URL}">前往官网插件市场</a> ·
      <a href="${MARKET_INDEX_URL}">市场索引</a> ·
      <a href="${REPO_URL}">GitHub 仓库</a>
    </p>
  </main>
</body>
</html>
`;
}
