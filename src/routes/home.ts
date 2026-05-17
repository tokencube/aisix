import { Hono } from 'hono';
import { getModelRegistry } from '../lib/model-registry.js';
import { Lang, T, t, tCall, POPULAR_MODELS, SHARED_CSS, renderNav, renderAuthModal, renderSharedJS, renderModelDataJS, renderRichFooter } from './home_shared.js';

export const homeRoutes = new Hono();

// Top providers for the provider wall
const TOP_PROVIDERS = [
  'DeepSeek', 'Anthropic', 'OpenAI', 'Google', 'Meta', 'Mistral', 'Moonshot',
  'Qwen', 'xAI', 'Cohere', 'AI21', 'Nous', '01.AI',
];

function renderHomeJS(lang: Lang): string {
  const jsT: Record<string, string> = {
    prev: t(lang, 'prev'),
    next: t(lang, 'next'),
    badge_reasoning: t(lang, 'badge_reasoning'),
    badge_vision: t(lang, 'badge_vision'),
    badge_tools: t(lang, 'badge_tools'),
    copied: lang === 'zh' ? '已复制' : 'Copied',
    copy: 'Copy',
  };
  return /* js */ `
// ── Model Table ──
let pageSize = 50;
let currentPage = 1;
let tableFilteredIds = [];

function initTable() {
  document.getElementById('table-search').addEventListener('input', filterTable);
  document.getElementById('page-size-sel').addEventListener('change', function(e) {
    pageSize = parseInt(e.target.value); currentPage = 1; renderTablePage();
  });
  if (modelsLoaded) filterTable();
}

function onModelsLoaded() {
  filterTable();
}

function filterTable() {
  if (!modelsLoaded) return;
  const q = document.getElementById('table-search').value.toLowerCase();
  tableFilteredIds = modelIds.filter(function(id) {
    if (!q) return true;
    var m = ALL_MODELS[id] || {};
    return id.toLowerCase().indexOf(q) !== -1 || (m.provider||'').toLowerCase().indexOf(q) !== -1;
  });
  var popSet = {};
  POPULAR.forEach(function(id) { popSet[id] = true; });
  tableFilteredIds.sort(function(a,b) {
    var aPop = popSet[a] ? 0 : 1;
    var bPop = popSet[b] ? 0 : 1;
    if (aPop !== bPop) return aPop - bPop;
    return a < b ? -1 : a > b ? 1 : 0;
  });
  currentPage = 1;
  renderTablePage();
}

function copyModelId(id) {
  navigator.clipboard.writeText(id).then(function() {
    var btn = document.getElementById('copy-' + id.replace(/[^a-zA-Z0-9-]/g,'_'));
    if (btn) { btn.textContent = '${jsT.copied}'; setTimeout(function() { btn.textContent = '${jsT.copy}'; }, 1500); }
  }).catch(function() {});
}

function renderTablePage() {
  var total = tableFilteredIds.length;
  var pages = Math.ceil(total / pageSize) || 1;
  if (currentPage > pages) currentPage = pages;
  var start = (currentPage - 1) * pageSize;
  var pageIds = tableFilteredIds.slice(start, start + pageSize);
  var T = ${JSON.stringify(jsT)};

  document.getElementById('table-body').innerHTML = pageIds.map(function(id) {
    var m = ALL_MODELS[id] || {};
    var caps = [];
    if (m.supports_reasoning) caps.push('<span class="badge badge-reasoning">' + T.badge_reasoning + '</span>');
    if (m.supports_vision) caps.push('<span class="badge badge-vision">' + T.badge_vision + '</span>');
    if (m.supports_tools) caps.push('<span class="badge badge-tools">' + T.badge_tools + '</span>');
    var promptCost = (m.input_cost_per_token * 1e6).toFixed(2);
    var compCost = (m.output_cost_per_token * 1e6).toFixed(2);
    var safeId = id.replace(/[^a-zA-Z0-9-]/g, '_');
    return '<tr><td style="position:relative"><span class="model-name">' + id + '</span><button class="copy-btn" id="copy-' + safeId + '" onclick="copyModelId(\\'' + id + '\\')">Copy</button></td>'
      + '<td>' + (m.provider || '-') + '</td>'
      + '<td>' + (m.max_input_tokens ? m.max_input_tokens.toLocaleString() : '-') + '</td>'
      + '<td>$' + promptCost + '/$' + compCost + '</td>'
      + '<td>' + (caps.join(' ') || '-') + '</td></tr>';
  }).join('');

  var end = Math.min(start + pageSize, total);
  var infoFn = ${JSON.stringify(T[lang].page_info)};
  document.getElementById('page-info').textContent = typeof infoFn === 'function' ? infoFn(start+1, end, total) : ('Showing ' + (start+1) + '-' + end + ' of ' + total.toLocaleString());

  renderPagination(pages);
}

function renderPagination(pages) {
  var el = document.getElementById('pagination');
  if (pages <= 1) { el.innerHTML = ''; return; }
  var html = '<button onclick="goPage(' + (currentPage - 1) + ')"' + (currentPage === 1 ? ' disabled' : '') + '>' + ${JSON.stringify(jsT.prev)} + '</button>';
  for (var p = 1; p <= pages; p++) {
    if (pages > 12 && p > 3 && p < pages - 2 && p !== currentPage) {
      if (p === 4) html += '<span class="ellipsis">...</span>';
      continue;
    }
    html += '<button onclick="goPage(' + p + ')"' + (p === currentPage ? ' class="active"' : '') + '>' + p + '</button>';
  }
  html += '<button onclick="goPage(' + (currentPage + 1) + ')"' + (currentPage === pages ? ' disabled' : '') + '>' + ${JSON.stringify(jsT.next)} + '</button>';
  el.innerHTML = html;
}

function goPage(p) {
  var pages = Math.ceil(tableFilteredIds.length / pageSize) || 1;
  if (p < 1 || p > pages) return;
  currentPage = p;
  renderTablePage();
  document.getElementById('models-section').scrollIntoView({ behavior: 'smooth' });
}

document.addEventListener('DOMContentLoaded', function() {
  initTable();
  loadModels();
});
`;
}

function renderRichFooter(lang: Lang, modelCount: number): string {
  const fp = lang === 'zh' ? '产品' : 'Product';
  const fa = lang === 'zh' ? 'API' : 'API';
  const fc = lang === 'zh' ? '关于' : 'About';
  const fl = lang === 'zh' ? '法律' : 'Legal';
  const end = tCall(lang, 'footer', modelCount);
  return /* html */ `
<footer>
  <div class="footer-grid">
    <div class="footer-col"><h4>${fp}</h4><a href="/">${t(lang, 'nav_models')}</a><a href="/playground">${t(lang, 'nav_playground')}</a><a href="/rankings">${t(lang, 'nav_rankings')}</a><a href="/billing">${t(lang, 'nav_billing')}</a></div>
    <div class="footer-col"><h4>${fa}</h4><a href="/docs">${t(lang, 'nav_docs')}</a><a href="/v1/models">GET /v1/models</a><a href="/v1/me">GET /v1/me</a><a href="/v1/apikeys">GET /v1/apikeys</a></div>
    <div class="footer-col"><h4>${fc}</h4><a href="https://github.com/tokencube/zero" target="_blank">GitHub</a><a href="mailto:zero@zmail.bot">zero@zmail.bot</a></div>
    <div class="footer-col"><h4>${fl}</h4><a href="https://zmail.bot" target="_blank">zmail.bot</a></div>
  </div>
  <div class="footer-bottom">${end}</div>
</footer>`;
}

function renderHomePage(lang: Lang, modelCount: number, providerCount: number): string {
  const heroCtaStart = lang === 'zh' ? '免费开始' : 'Get Started Free';
  const heroCtaModels = lang === 'zh' ? '浏览模型' : 'Explore Models';
  const ctxLabel = lang === 'zh' ? '最大上下文' : 'Max Context';
  const freeLabel = lang === 'zh' ? '免费模型' : 'Free Models';

  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t(lang, 'title')}</title><style>${SHARED_CSS}</style></head><body>${renderNav(lang, 'models')}
${renderAuthModal(lang)}

<div class="hero">
  <h1>${t(lang, 'hero_title')}</h1>
  <p>${tCall(lang, 'hero_desc', modelCount)}</p>
  <div class="hero-cta">
    <a href="/playground" class="btn btn-primary">${heroCtaStart}</a>
    <a href="#models-section" class="btn btn-outline">${heroCtaModels}</a>
  </div>
</div>

<div class="container">

  <section>
    <div class="stats-bar">
      <div class="stat-item"><div class="stat-number">${modelCount.toLocaleString()}</div><div class="stat-desc">${lang === 'zh' ? '模型' : 'Models'}</div></div>
      <div class="stat-item"><div class="stat-number">${providerCount}</div><div class="stat-desc">${lang === 'zh' ? '提供商' : 'Providers'}</div></div>
      <div class="stat-item"><div class="stat-number">1M</div><div class="stat-desc">${ctxLabel}</div></div>
      <div class="stat-item"><div class="stat-number">Free</div><div class="stat-desc">${freeLabel}</div></div>
    </div>
    <div class="provider-wall">
      ${TOP_PROVIDERS.map(p => `<span>${p}</span>`).join('')}
    </div>
  </section>

  <section id="models-section">
    <h2>${t(lang, 'section_models')}</h2>
    <div class="table-controls">
      <input type="text" id="table-search" placeholder="${t(lang, 'search_placeholder')}">
      <span class="page-info" id="page-info"></span>
      <select id="page-size-sel">
        <option value="25">25${t(lang, 'page_size')}</option>
        <option value="50" selected>50${t(lang, 'page_size')}</option>
        <option value="100">100${t(lang, 'page_size')}</option>
      </select>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>${t(lang, 'th_model')}</th><th>${t(lang, 'th_provider')}</th><th>${t(lang, 'th_context')}</th><th>${t(lang, 'th_pricing')}</th><th>${t(lang, 'th_features')}</th></tr></thead>
        <tbody id="table-body"></tbody>
      </table>
    </div>
    <div class="pagination" id="pagination"></div>
  </section>

</div>

${renderRichFooter(lang, modelCount)}
<script>${renderSharedJS(lang)}${renderModelDataJS()}${renderHomeJS(lang)}</script></body></html>`;
}

homeRoutes.get('/', (c) => {
  const qLang = c.req.query('lang');
  const lang: Lang = qLang === 'en' ? 'en' : 'zh';
  const models = getModelRegistry();
  const modelCount = Object.keys(models).length;
  const providers = new Set<string>();
  for (const m of Object.values(models)) {
    const p = (m as any).owned_by || (m as any).provider || '';
    if (p) providers.add(p);
  }
  return c.html(renderHomePage(lang, modelCount, providers.size));
});
