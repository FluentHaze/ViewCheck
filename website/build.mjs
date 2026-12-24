import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import { content } from './src/content.mjs';

const directory = dirname(fileURLToPath(import.meta.url));
const output = join(directory, 'dist');
const args = process.argv.slice(2);
const base = args.length === 0 ? '/' : args[0] === '--base' && args.length === 2 ? args[1] : '';
if (!/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(base)) throw new Error('Usage: node build.mjs [--base /ViewCheck/]');

const repo = 'https://github.com/FluentHaze/ViewCheck';
// Verified release metadata. Update all values only after checking the published page and assets.
// Missing or invalid metadata is a build error.
const verifiedRelease = Object.freeze({
  page: 'https://github.com/FluentHaze/ViewCheck/releases/tag/v0.1.3',
  dmg: 'https://github.com/FluentHaze/ViewCheck/releases/download/v0.1.3/ViewCheck-0.1.3-mac-arm64.dmg',
  zip: 'https://github.com/FluentHaze/ViewCheck/releases/download/v0.1.3/ViewCheck-0.1.3-mac-arm64.zip',
  intelDmg: 'https://github.com/FluentHaze/ViewCheck/releases/download/v0.1.3/ViewCheck-0.1.3-mac-x64.dmg',
  intelZip: 'https://github.com/FluentHaze/ViewCheck/releases/download/v0.1.3/ViewCheck-0.1.3-mac-x64.zip',
  setup: 'https://github.com/FluentHaze/ViewCheck/releases/download/v0.1.3/ViewCheck-Setup-0.1.3-x64.exe',
  portable: 'https://github.com/FluentHaze/ViewCheck/releases/download/v0.1.3/ViewCheck-0.1.3-win-x64.exe',
});
const release = verifiedRelease.page;
const downloadRoot = repo + '/releases/download/v0.1.3/';
if (verifiedRelease.setup !== downloadRoot + 'ViewCheck-Setup-0.1.3-x64.exe'
    || verifiedRelease.portable !== downloadRoot + 'ViewCheck-0.1.3-win-x64.exe') throw new Error('Invalid Windows verified release assets.');
if (release !== repo + '/releases/tag/v0.1.3') throw new Error('Awaiting verified v0.1.3 release URL.');
for (const [name, file] of Object.entries({dmg:'mac-arm64.dmg',zip:'mac-arm64.zip',intelDmg:'mac-x64.dmg',intelZip:'mac-x64.zip'})) {
  if (verifiedRelease[name] !== downloadRoot + 'ViewCheck-0.1.3-' + file) throw new Error('Invalid verified macOS asset: ' + name);
}
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const logo = '<span class="brandmark" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><rect width="32" height="32" rx="8" fill="#263fba"/><path d="M7.5 9a2 2 0 0 1 2-2H13m11.5 2a2 2 0 0 0-2-2H19M7.5 23a2 2 0 0 0 2 2H13m11.5-2a2 2 0 0 1-2 2H19" stroke="white" stroke-width="1.75" stroke-linecap="round"/><path d="m10.5 15.5 4 4.25 7.5-8" stroke="white" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span>View<span class="brand-accent">Check</span></span>';
const githubIcon = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .8a11.2 11.2 0 0 0-3.54 21.83c.56.1.76-.24.76-.54v-2.1c-3.1.68-3.76-1.32-3.76-1.32-.5-1.27-1.24-1.6-1.24-1.6-1.02-.7.08-.68.08-.68 1.13.08 1.73 1.16 1.73 1.16 1 .1.15 2.42 3.24 1.72.1-.73.4-1.23.71-1.51-2.48-.28-5.1-1.24-5.1-5.53 0-1.22.44-2.22 1.16-3.01-.12-.29-.5-1.42.11-2.96 0 0 .95-.3 3.08 1.15a10.7 10.7 0 0 1 5.61 0c2.13-1.45 3.07-1.15 3.07-1.15.62 1.54.24 2.67.12 2.96.72.79 1.16 1.79 1.16 3.01 0 4.3-2.62 5.24-5.12 5.5.4.35.76 1.03.76 2.08v3c0 .3.2.65.77.54A11.2 11.2 0 0 0 12 .8z"/></svg>';
const arrow = '<span aria-hidden="true">↗</span>';
const icons = {
  viewport:'<path d="M3 4h13v12H3zM7 20h7m-3.5-4v4M20 9h1v11h-4v-8"/><path d="M6 8h7M6 11h4"/>',
  diagnostics:'<circle cx="11" cy="11" r="7"/><path d="m16 16 4 4M11 8v3m0 3h.01"/>',
  compare:'<rect x="3" y="5" width="8" height="14" rx="1"/><rect x="13" y="5" width="8" height="14" rx="1"/><path d="M5 9h4m-4 3h2m8-3h4m-4 3h4m-4 3h2"/>',
  report:'<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 3h6m-6 3h4"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;

function head(lang, title, description) {
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)}</title><meta name="description" content="${escape(description)}">
<meta name="theme-color" content="#f8fafc"><meta property="og:type" content="website">
<meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}">
<link rel="icon" type="image/svg+xml" href="${base}favicon.svg"><link rel="stylesheet" href="${base}styles.css">
<link rel="alternate" hreflang="zh-CN" href="${base}"><link rel="alternate" hreflang="en" href="${base}en/"><link rel="alternate" hreflang="x-default" href="${base}">
</head>`;
}
function header(lang, c) {
  const home = lang === 'en' ? base + 'en/' : base;
  const other = lang === 'en' ? base : base + 'en/';
  return `<a class="skip" href="#main">${c.skip}</a>
<header class="site-header" id="top"><div class="site-shell head-row">
<a class="brand" href="${home}" aria-label="ViewCheck">${logo}</a>
<nav aria-label="${lang === 'en' ? 'Main navigation' : '主导航'}">
<a href="${home}#workflow">${c.nav[0]}</a><a href="${home}#features">${c.nav[1]}</a><a href="${home}#start">${c.nav[2]}</a>
</nav><div class="header-actions"><a class="locale" href="${other}" hreflang="${lang === 'en' ? 'zh-CN' : 'en'}">${c.language}</a><a class="github" href="${repo}" aria-label="${escape(c.githubLabel)}">${githubIcon}<span>GitHub</span></a></div>
</div></header>`;
}
function visual(c) {
  return `<figure class="product-visual" aria-label="${escape(c.preview)}">
<div class="window">
  <div class="windowbar"><span class="traffic"><i></i><i></i><i></i></span><span class="window-title"><span class="window-mark">✓</span> ViewCheck</span><span class="window-tag">LOCAL</span></div>
  <div class="workbench">
    <aside class="workbench-side"><span class="side-caption">${c.previewProject}</span><span class="side-active"><i></i>${c.previewPage}</span><span class="side-line"></span><span class="side-caption">VIEWPORTS</span><span class="side-device"><b>▣</b> Desktop</span><span class="side-device"><b>▯</b> Mobile</span><span class="side-device"><b>□</b> Tablet</span></aside>
    <div class="workbench-main">
      <div class="workbench-head"><div><span class="workbench-label">${c.previewRun}</span><strong>${c.previewTop}</strong></div><span class="report-demo" aria-hidden="true">${c.previewExport} ↗</span></div>
      <div class="address-demo"><span aria-hidden="true">◎</span> ${c.previewLink}</div>
      <div class="mini-captures">
        <div class="capture"><div class="capture-label"><span>${c.previewBaseline}</span><span>390 × 844</span></div><div class="mock-page"><div class="mock-top"><i></i><span></span><span></span></div><div class="mock-hero"><b></b><b></b><i></i></div><div class="mock-content"><i></i><i></i><i></i></div></div></div>
        <div class="capture"><div class="capture-label"><span>${c.previewCurrent}</span><span>390 × 844</span></div><div class="mock-page"><div class="mock-top"><i></i><span></span><span></span></div><div class="mock-hero change"><b></b><b></b><i></i></div><div class="mock-content"><i></i><i></i><i></i></div><span class="diff-target"></span></div></div>
      </div>
      <div class="workbench-finding"><span class="finding-icon">!</span><div><span class="finding-heading">${c.previewIssues}</span><strong>${c.previewIssue}</strong><small>${c.previewIssueDetail}</small></div><span class="finding-badge">${c.previewIssueStatus}</span></div>
    </div>
  </div>
</div><figcaption><span class="signal"></span>${c.preview}</figcaption>
</figure>`;
}
function story(lang, c) {
  const zh = lang === 'zh-CN';
  const labels = zh ? ['多端截图', '定位问题', '交给 Codex'] : ['Capture', 'Diagnose', 'Handoff to Codex'];
  const captions = zh ? ['相同地址，不同视口。', '发现差异，定位溢出。', '把证据整理成下一次修改。'] : ['One URL, multiple viewports.', 'Find the change and locate overflow.', 'Turn evidence into the next fix.'];
  const panel = (i, body) => `<div class="story-panel" data-story-panel="${i}"><p class="demo-kicker">0${i+1} / 03 · ${labels[i]}</p><h3>${captions[i]}</h3>${body}</div>`;
  const screen = (label, size) => `<div class="demo-screen"><div class="demo-screen-top"><i></i><i></i><i></i><b>${label}</b></div><div class="demo-screen-body"><span></span><span></span><span></span><div><i></i><i></i><i></i></div></div><small>${size}</small></div>`;
  return `<div class="scroll-story" data-scroll-story>
    <ol class="steps story-steps">${c.steps.map((s,i)=>`<li id="workflow-${i+1}" data-story-step="${i}"><div class="step-index">0${i+1}</div><h3>${s.title}</h3><p>${s.text}</p></li>`).join('')}</ol>
    <figure class="story-visual" aria-label="${escape(c.preview)}">
      <div class="story-window"><div class="story-toolbar"><span class="window-mark">✓</span><strong>ViewCheck</strong><span class="demo-local">LOCAL · DEMO</span></div>
      <div class="story-controls" role="group" aria-label="${zh?'演示步骤':'Demo steps'}" hidden>${labels.map((label,i)=>`<button type="button" data-story-button="${i}" aria-pressed="${i===0}">${label}</button>`).join('')}</div>
      ${panel(0,`<div class="demo-address">◎ localhost:5173</div><div class="demo-devices">${screen('Desktop','1440 × 900')}${screen('Tablet','768 × 1024')}${screen('Mobile','390 × 844')}</div>`)}
      ${panel(1,`<div class="demo-compare"><div class="demo-diff">${screen(c.previewBaseline,'390 × 844')}</div><div class="demo-diff changed">${screen(c.previewCurrent,'390 × 844')}<span class="demo-diff-marker" aria-hidden="true"></span></div></div><div class="demo-finding"><span>!</span><div><strong>${c.previewIssue}</strong><small>430 px / 390 px</small></div></div>`)}
      ${panel(2,`<div class="demo-report"><span>REPORT.md</span><code># Visual QA<br><br>URL: localhost:5173<br>Viewport: 390 × 844<br><br>- Horizontal overflow<br>- Baseline / current screenshot<br>- Reproduction steps</code></div><div class="demo-report-ready"><span>✓</span> ${zh?'Markdown 报告 · 本地导出':'Markdown report · Local export'}</div>`)}
      <div class="story-meter" aria-hidden="true"><i></i></div></div>
      <figcaption>${c.preview}</figcaption>
    </figure>
  </div>`;
}
function home(lang, c) {
  return `${head(lang,c.title,c.description)}<body><div class="page-progress" aria-hidden="true"></div>${header(lang,c)}
<main id="main">
<section class="hero site-shell"><div class="hero-copy"><p class="badge"><span></span>${c.badge}</p>
<h1>${c.headline[0]}<br><span>${c.headline[1]}</span></h1><p class="hero-description">${c.heroCopy}</p>
<div class="hero-actions"><a class="button primary" href="#start">${c.primary} <span aria-hidden="true">→</span></a><a class="button secondary" href="#workflow">${c.secondary}</a></div>
<ul class="hero-notes">${c.heroNotes.map(n=>`<li><span aria-hidden="true">✓</span>${n}</li>`).join('')}</ul>
</div>${visual(c)}<a class="scroll-cue" href="#workflow"><span aria-hidden="true">↓</span> ${lang==='en'?'Scroll to explore':'滚动探索工作流程'}</a></section>
<section class="flow-section" id="workflow"><div class="site-shell section-inner"><div class="section-heading"><p class="eyebrow">${c.flowEyebrow}</p><h2>${c.flowTitle}</h2><p>${c.flowCopy}</p></div>
${story(lang,c)}</div></section>
<section class="features-section" id="features"><div class="site-shell section-inner"><div class="section-heading"><p class="eyebrow">${c.capabilitiesEyebrow}</p><h2>${c.capabilitiesTitle}</h2><p>${c.capabilitiesCopy}</p></div>
<div class="feature-grid">${c.features.map(s=>`<article class="feature"><div class="feature-icon">${icon(s.icon)}</div><h3>${s.title}</h3><p>${s.text}</p></article>`).join('')}</div>
<aside class="localbox"><div class="local-icon"><svg viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 4 30 9v9c0 7-7 12-12 14C13 30 6 25 6 18V9z" stroke-linejoin="round"/><path d="m12 18 4 4 8-8" stroke-linecap="round" stroke-linejoin="round"/></svg></div><div><h3>${c.localTitle}</h3><p>${c.localCopy}</p><p class="note">${c.localNote}</p></div></aside>
</div></section>
<section id="start" class="start-section"><div class="site-shell section-inner start-grid"><div class="start-copy"><p class="eyebrow">${c.gettingEyebrow}</p><h2>${c.gettingTitle}</h2><p>${c.gettingCopy}</p><div class="platform-downloads"><div class="platform-download"><h3>${c.macLabel}</h3><p>${c.macNote}</p><div class="start-actions"><a href="${escape(verifiedRelease.dmg)}" class="button primary">${c.downloadDmg} ${arrow}</a><a href="${escape(verifiedRelease.zip)}" class="button secondary">${c.downloadZip} ${arrow}</a></div></div><div class="platform-download"><h3>${c.intelLabel}</h3><p>${c.intelNote}</p><div class="start-actions"><a href="${escape(verifiedRelease.intelDmg)}" class="button primary">${c.downloadIntelDmg} ${arrow}</a><a href="${escape(verifiedRelease.intelZip)}" class="button secondary">${c.downloadIntelZip} ${arrow}</a></div></div><div class="platform-download"><h3>${c.windowsLabel}</h3><p>${c.windowsNote}</p><div class="start-actions"><a href="${escape(verifiedRelease.setup)}" class="button primary">${c.downloadSetup} ${arrow}</a><a href="${escape(verifiedRelease.portable)}" class="button secondary">${c.downloadPortable} ${arrow}</a></div></div></div><div class="release-links"><a href="${escape(release)}">${c.releaseButton} ${arrow}</a><a href="${repo}">${c.repoButton} ${arrow}</a></div><div class="release-guide"><p><strong>${c.installTitle}</strong> ${c.installCopy}</p><p><strong>${c.securityTitle}</strong> ${c.securityCopy}</p><p><strong>${c.updateTitle}</strong> ${c.updateCopy}</p></div></div><div class="buildbox"><div class="code-head"><span>${c.buildLabel}</span><span class="code-shell">TERMINAL</span></div><pre><code>${c.commands.map(escape).join('\n')}</code></pre><p>${c.buildCopy}</p></div></div></section>
<section class="faq-section"><div class="site-shell section-inner faq-grid"><h2>${c.faqTitle}</h2><div class="faq-list">${c.questions.map(x=>`<details><summary>${x.q}<span aria-hidden="true">+</span></summary><p>${x.a}</p></details>`).join('')}</div></div></section>
</main><footer><div class="site-shell footer-inner"><div><a class="brand" href="#top">${logo}</a><p>${c.footer}</p></div><div class="footer-links"><a href="${repo}">GitHub</a><a href="#top">${c.backTop} ↑</a><span>${c.copyright}</span></div></div></footer><script src="${base}motion.js" defer></script></body></html>\n`;
}

await rm(output, { recursive: true, force: true });
await mkdir(join(output,'en'), { recursive: true });
await Promise.all([
  writeFile(join(output,'index.html'), home('zh-CN',content['zh-CN'])),
  writeFile(join(output,'en','index.html'), home('en',content.en)),
  writeFile(join(output,'404.html'), `${head('zh-CN', '404 · ViewCheck', content['zh-CN'].errorText)}<body class="error-page"><main><a class="brand" href="${base}">${logo}</a><p class="eyebrow">404</p><h1>${content['zh-CN'].errorTitle}</h1><p>${content['zh-CN'].errorText}</p><a class="button primary" href="${base}">${content['zh-CN'].errorLink} →</a></main></body></html>\n`),
  writeFile(join(output,'motion.js'), await readFile(join(directory,'src','motion.js'))),
  writeFile(join(output,'styles.css'), await readFile(join(directory,'src','styles.css'))),
  writeFile(join(output,'favicon.svg'), await readFile(join(directory,'src','favicon.svg'))),
  writeFile(join(output,'.nojekyll'), ''),
  writeFile(join(output,'robots.txt'), 'User-agent: *\nAllow: /\n')
]);
console.log(`ViewCheck website built for base ${base}: ${output}`);
