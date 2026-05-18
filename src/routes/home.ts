import { Hono } from 'hono';
import { config } from '../config.js';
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
  const T_apikeys = {
    createBtn: t(lang, 'apikey_create_btn'),
    label: t(lang, 'apikey_create_label'),
    placeholder: t(lang, 'apikey_create_label_placeholder'),
    noKeys: t(lang, 'apikey_no_keys'),
    revokeBtn: t(lang, 'apikey_revoke_btn'),
    revokeConfirm: t(lang, 'apikey_revoke_confirm'),
    revoking: t(lang, 'apikey_revoking'),
    createdTitle: t(lang, 'apikey_created_title'),
    createdNote: t(lang, 'apikey_created_note'),
    copyKey: t(lang, 'apikey_copy_key'),
    keyLabel: t(lang, 'apikey_key_label'),
    keyCreated: t(lang, 'apikey_key_created'),
    keyLastUsed: t(lang, 'apikey_key_last_used'),
    keyScopes: t(lang, 'apikey_key_scopes'),
    creating: t(lang, 'apikey_creating'),
    copied: lang === 'zh' ? '已复制' : 'Copied',
  };
  const T_logs = {
    noData: t(lang, 'log_no_data'),
    thTime: t(lang, 'log_th_time'),
    thModel: t(lang, 'log_th_model'),
    thTokens: t(lang, 'log_th_tokens'),
    thCost: t(lang, 'log_th_cost'),
    thLatency: t(lang, 'log_th_latency'),
    thStatus: t(lang, 'log_th_status'),
    statusSuccess: t(lang, 'log_status_success'),
    statusError: t(lang, 'log_status_error'),
  };
  return /* js */ `
// ── Hero CTA ──
function heroCtaClick() {
  if (isLoggedIn()) {
    document.getElementById('apikeys-section').scrollIntoView({ behavior: 'smooth' });
  } else {
    openModal('login');
  }
}

// ── Model Table ──
let pageSize = 20;
let currentPage = 1;
let tableFilteredIds = [];
let sortMode = 'default';
let filterReasoning = false;
let filterVision = false;
let filterTools = false;
let filterProvider = '';
let filterContextMin = 0;

function initTable() {
  document.getElementById('table-search').addEventListener('input', filterTable);
  document.getElementById('page-size-sel').addEventListener('change', function(e) {
    pageSize = parseInt(e.target.value); currentPage = 1; renderTablePage();
  });
  var sortSel = document.getElementById('sort-sel');
  if (sortSel) sortSel.addEventListener('change', function(e) { sortMode = e.target.value; filterTable(); });
  document.querySelectorAll('.filter-chip').forEach(function(el) {
    el.addEventListener('click', function() {
      var key = this.dataset.filter;
      if (key === 'reasoning') { filterReasoning = !filterReasoning; this.classList.toggle('active', filterReasoning); }
      if (key === 'vision') { filterVision = !filterVision; this.classList.toggle('active', filterVision); }
      if (key === 'tools') { filterTools = !filterTools; this.classList.toggle('active', filterTools); }
      filterTable();
    });
  });
  var provSel = document.getElementById('provider-filter');
  if (provSel) provSel.addEventListener('change', function(e) { filterProvider = e.target.value; filterTable(); });
  var ctxMin = document.getElementById('context-min');
  if (ctxMin) ctxMin.addEventListener('input', function() { filterContextMin = parseInt(this.value) || 0; filterTable(); });
  if (modelsLoaded) filterTable();
}

function onModelsLoaded() {
  var provSel = document.getElementById('provider-filter');
  if (provSel && provSel.options.length <= 1) {
    var provs = {};
    modelIds.forEach(function(id) { var p = (ALL_MODELS[id]||{}).provider; if (p) provs[p] = true; });
    Object.keys(provs).sort().forEach(function(p) {
      var opt = document.createElement('option'); opt.value = p; opt.textContent = p; provSel.appendChild(opt);
    });
  }
  filterTable();
}

function applyFilters() {
  if (!modelsLoaded) return;
  var q = document.getElementById('table-search').value.toLowerCase();
  tableFilteredIds = modelIds.filter(function(id) {
    var m = ALL_MODELS[id] || {};
    if (q && id.toLowerCase().indexOf(q) === -1 && (m.provider||'').toLowerCase().indexOf(q) === -1) return false;
    if (filterReasoning && !m.supports_reasoning) return false;
    if (filterVision && !m.supports_vision) return false;
    if (filterTools && !m.supports_tools) return false;
    if (filterProvider && m.provider !== filterProvider) return false;
    if (filterContextMin > 0 && m.max_input_tokens < filterContextMin) return false;
    return true;
  });
  applySort();
}

function applySort() {
  var popSet = {};
  POPULAR.forEach(function(id) { popSet[id] = true; });
  if (sortMode === 'default') {
    tableFilteredIds.sort(function(a,b) {
      var aPop = popSet[a] ? 0 : 1, bPop = popSet[b] ? 0 : 1;
      if (aPop !== bPop) return aPop - bPop;
      var aCalls = (ALL_MODELS[a]||{}).total_calls || 0, bCalls = (ALL_MODELS[b]||{}).total_calls || 0;
      return bCalls - aCalls || (a < b ? -1 : a > b ? 1 : 0);
    });
  } else if (sortMode === 'newest') {
    tableFilteredIds.sort(function(a,b) {
      var aD = (ALL_MODELS[a]||{}).created || 0, bD = (ALL_MODELS[b]||{}).created || 0;
      if (aD !== bD) return bD - aD;
      var aPop = popSet[a] ? 0 : 1, bPop = popSet[b] ? 0 : 1;
      return aPop - bPop || (a < b ? -1 : a > b ? 1 : 0);
    });
  } else if (sortMode === 'name') {
    tableFilteredIds.sort(function(a,b) { return a < b ? -1 : a > b ? 1 : 0; });
  } else if (sortMode === 'price') {
    tableFilteredIds.sort(function(a,b) {
      var aM = ALL_MODELS[a] || {}, bM = ALL_MODELS[b] || {};
      var aP = aM.input_cost_per_token + aM.output_cost_per_token;
      var bP = bM.input_cost_per_token + bM.output_cost_per_token;
      return aP - bP || (a < b ? -1 : a > b ? 1 : 0);
    });
  } else if (sortMode === 'context') {
    tableFilteredIds.sort(function(a,b) {
      var aC = (ALL_MODELS[a]||{}).max_input_tokens || 0, bC = (ALL_MODELS[b]||{}).max_input_tokens || 0;
      return bC - aC || (a < b ? -1 : a > b ? 1 : 0);
    });
  }
}

function filterTable() {
  applyFilters();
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

// ── API Key Management ──
function onAuthReady() {
  loadApiKeys();
  loadLogs();
}
function onSignOut() {
  var list = document.getElementById('apikey-list');
  if (list) list.innerHTML = '<div class="empty">' + ${JSON.stringify(T_apikeys.noKeys)} + '</div>';
  var logBody = document.getElementById('log-body');
  if (logBody) logBody.innerHTML = '<tr><td colspan="6" class="empty">' + ${JSON.stringify(T_logs.noData)} + '</td></tr>';
}

function loadApiKeys() {
  var token = getSessionToken();
  if (!token) return;
  fetch('/v1/apikeys', { headers: { 'Authorization': 'Bearer ' + token } }).then(function(r) { return r.json(); }).then(function(d) {
    var list = document.getElementById('apikey-list');
    if (!list) return;
    if (!d.data || !d.data.length) {
      list.innerHTML = '<div class="empty">' + ${JSON.stringify(T_apikeys.noKeys)} + '</div>';
      return;
    }
    list.innerHTML = d.data.map(function(k) {
      var lastUsed = k.last_used_at ? new Date(k.last_used_at).toLocaleString() : '-';
      var created = new Date(k.created_at).toLocaleDateString();
      return '<div class="apikey-card">'
        + '<div class="key-info"><div class="key-prefix">' + k.key_prefix + '...</div>'
        + '<div class="key-meta">' + ${JSON.stringify(T_apikeys.keyLabel)} + ': ' + k.label + ' | ' + ${JSON.stringify(T_apikeys.keyCreated)} + ': ' + created + ' | ' + ${JSON.stringify(T_apikeys.keyLastUsed)} + ': ' + lastUsed + '</div></div>'
        + '<div class="key-actions"><button class="btn-revoke" onclick="revokeKey(\\'' + k.key_id + '\\', this)">' + ${JSON.stringify(T_apikeys.revokeBtn)} + '</button></div></div>';
    }).join('');
  }).catch(function() {});
}

function createApiKey() {
  var token = getSessionToken();
  var label = document.getElementById('new-key-label').value || (${JSON.stringify(T_apikeys.placeholder)});
  var el = document.getElementById('create-key-status');
  el.textContent = ${JSON.stringify(T_apikeys.creating)}; el.className = 'msg';
  fetch('/v1/apikeys', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
    body: JSON.stringify({ label: label })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (d.data && d.data.apikey) {
      var reveal = document.getElementById('apikey-reveal');
      reveal.style.display = 'block';
      document.getElementById('reveal-key-text').textContent = d.data.apikey;
      document.getElementById('new-key-label').value = '';
      el.textContent = ''; el.className = 'msg';
      loadApiKeys();
    } else {
      el.textContent = (d.error && d.error.message) || 'Failed'; el.className = 'msg err';
    }
  }).catch(function() { el.textContent = ${JSON.stringify(t(lang, 'network_error'))}; el.className = 'msg err'; });
}

function copyRevealedKey() {
  var text = document.getElementById('reveal-key-text').textContent;
  navigator.clipboard.writeText(text).then(function() {
    var btn = document.getElementById('reveal-copy-btn');
    btn.textContent = ${JSON.stringify(T_apikeys.copied)};
    setTimeout(function() { btn.textContent = ${JSON.stringify(T_apikeys.copyKey)}; }, 1500);
  }).catch(function() {});
}

function dismissReveal() {
  document.getElementById('apikey-reveal').style.display = 'none';
}

function revokeKey(keyId, btn) {
  if (!confirm(${JSON.stringify(T_apikeys.revokeConfirm)})) return;
  var token = getSessionToken();
  btn.disabled = true; btn.textContent = ${JSON.stringify(T_apikeys.revoking)};
  fetch('/v1/apikeys/' + keyId, { method: 'DELETE', headers: { 'Authorization': 'Bearer ' + token } }).then(function(r) { return r.json(); }).then(function() {
    loadApiKeys();
  }).catch(function() {}).finally(function() { btn.disabled = false; });
}

// ── LLM Logs ──
function loadLogs() {
  var token = getSessionToken();
  if (!token) return;
  fetch('/v1/logs?limit=30', { headers: { 'Authorization': 'Bearer ' + token } }).then(function(r) { return r.json(); }).then(function(d) {
    var body = document.getElementById('log-body');
    if (!body) return;
    if (!d.data || !d.data.length) {
      body.innerHTML = '<tr><td colspan="6" class="empty">' + ${JSON.stringify(T_logs.noData)} + '</td></tr>';
      return;
    }
    var T = ${JSON.stringify(T_logs)};
    body.innerHTML = d.data.map(function(l) {
      var statusClass = l.status === 'success' ? 'log-status-success' : 'log-status-error';
      var cost = parseFloat(l.cost_usd || 0).toFixed(6);
      return '<tr>'
        + '<td>' + new Date(l.created_at).toLocaleString() + '</td>'
        + '<td>' + l.model + '</td>'
        + '<td>' + (l.total_tokens || 0).toLocaleString() + '</td>'
        + '<td>$' + cost + '</td>'
        + '<td>' + (l.latency_ms || 0) + 'ms</td>'
        + '<td class="' + statusClass + '">' + (l.status === 'success' ? T.statusSuccess : T.statusError) + '</td>'
        + '</tr>';
    }).join('');
  }).catch(function() {});
}

document.addEventListener('DOMContentLoaded', function() {
  initTable();
  loadModels();
});
`;
}


function renderHomePage(lang: Lang, modelCount: number, providerCount: number): string {
  const heroCtaGetApi = lang === 'zh' ? '获得 API' : 'Get API';
  const heroCtaModels = lang === 'zh' ? '浏览模型' : 'Explore Models';
  const ctxLabel = lang === 'zh' ? '最大上下文' : 'Max Context';
  const freeLabel = lang === 'zh' ? '免费模型' : 'Free Models';

  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t(lang, 'title')}</title><style>${SHARED_CSS}</style></head><body>${renderNav(lang, 'models')}
${renderAuthModal(lang, config.emailOtpEnabled)}

<div class="hero">
  <h1>${t(lang, 'hero_title')}</h1>
  <p>${tCall(lang, 'hero_desc', modelCount)}</p>
  <div class="hero-cta">
    <a href="javascript:void(0)" class="btn btn-primary" onclick="heroCtaClick()">${heroCtaGetApi}</a>
    <a href="#models-section" class="btn btn-outline">${heroCtaModels}</a>
  </div>
</div>

<div class="container">

  <div class="user-bar" id="user-bar">
    <span>${t(lang, 'logged_in_as')} <span class="user-email" id="user-bar-email"></span></span>
    <button class="signout-btn" onclick="signOut()">${t(lang, 'sign_out')}</button>
  </div>

  <section id="apikeys-section" class="auth-gated">
    <h2>${t(lang, 'section_apikeys')}</h2>
    <div class="card">
      <div class="apikey-create">
        <div class="form-group"><div id="create-key-status" class="msg"></div><label>${t(lang, 'apikey_create_label')}</label><input id="new-key-label" type="text" placeholder="${t(lang, 'apikey_create_label_placeholder')}" maxlength="128"></div>
        <button onclick="createApiKey()">${t(lang, 'apikey_create_btn')}</button>
      </div>
      <div class="apikey-reveal" id="apikey-reveal" style="display:none">
        <div class="reveal-title">${t(lang, 'apikey_created_title')}</div>
        <div class="reveal-key" id="reveal-key-text"></div>
        <div class="reveal-note">${t(lang, 'apikey_created_note')}</div>
        <button class="reveal-copy" id="reveal-copy-btn" onclick="copyRevealedKey()">${t(lang, 'apikey_copy_key')}</button>
        <button class="reveal-copy" style="background:none;border:1px solid var(--border);color:var(--text-dim);margin-left:8px" onclick="dismissReveal()">${lang === 'zh' ? '关闭' : 'Dismiss'}</button>
      </div>
      <div class="apikey-list" id="apikey-list">
        <div class="empty">${t(lang, 'apikey_no_keys')}</div>
      </div>
    </div>
  </section>

  <section id="logs-section" class="auth-gated">
    <h2>${t(lang, 'section_logs')}</h2>
    <div class="log-table-wrap">
      <table class="log-table">
        <thead><tr><th>${t(lang, 'log_th_time')}</th><th>${t(lang, 'log_th_model')}</th><th>${t(lang, 'log_th_tokens')}</th><th>${t(lang, 'log_th_cost')}</th><th>${t(lang, 'log_th_latency')}</th><th>${t(lang, 'log_th_status')}</th></tr></thead>
        <tbody id="log-body"><tr><td colspan="6" class="empty">${t(lang, 'log_no_data')}</td></tr></tbody>
      </table>
    </div>
  </section>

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
      <select id="sort-sel">
        <option value="default">${t(lang, 'sort_default')}</option>
        <option value="newest">${t(lang, 'sort_newest')}</option>
        <option value="name">${t(lang, 'sort_name')}</option>
        <option value="price">${t(lang, 'sort_price')}</option>
        <option value="context">${t(lang, 'sort_context')}</option>
      </select>
      <span class="page-info" id="page-info"></span>
      <select id="page-size-sel">
        <option value="20" selected>20${t(lang, 'page_size')}</option>
        <option value="50">50${t(lang, 'page_size')}</option>
        <option value="100">100${t(lang, 'page_size')}</option>
      </select>
    </div>
    <div class="filter-bar" style="margin-bottom:12px">
      <span class="filter-label">${t(lang, 'filter_caps')}:</span>
      <button class="filter-chip" data-filter="reasoning">${t(lang, 'filter_reasoning')}</button>
      <button class="filter-chip" data-filter="vision">${t(lang, 'filter_vision')}</button>
      <button class="filter-chip" data-filter="tools">${t(lang, 'filter_tools')}</button>
      <span class="filter-label" style="margin-left:8px">${t(lang, 'filter_provider')}:</span>
      <select id="provider-filter">
        <option value="">${t(lang, 'filter_all')}</option>
      </select>
      <span class="filter-label" style="margin-left:8px">${t(lang, 'filter_context_range')}:</span>
      <input type="number" id="context-min" placeholder="${t(lang, 'filter_any')}" min="0" step="1000">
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
<script>${renderSharedJS(lang, config.emailOtpEnabled)}${renderModelDataJS()}${renderHomeJS(lang)}</script></body></html>`;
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
