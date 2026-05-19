import { Hono } from 'hono';
import { config } from '../config.js';
import { getModelRegistry } from '../lib/model-registry.js';
import { Lang, T, t, tCall, POPULAR_MODELS, SHARED_CSS, renderNav, renderAuthModal, renderSharedJS, renderModelDataJS, renderRichFooter } from './home_shared.js';

export const homeRoutes = new Hono();

const TOP_PROVIDERS = [
  'DeepSeek', 'Anthropic', 'OpenAI', 'Google', 'Meta', 'Mistral', 'Moonshot',
  'Qwen', 'xAI', 'Cohere', 'AI21', 'Nous', '01.AI',
];

const BATCH_SIZE = 30;

function renderHomeJS(lang: Lang): string {
  const jsT: Record<string, string> = {
    badge_reasoning: t(lang, 'badge_reasoning'),
    badge_vision: t(lang, 'badge_vision'),
    badge_tools: t(lang, 'badge_tools'),
    copied: lang === 'zh' ? '已复制' : 'Copied',
    copy: 'Copy',
    model_card_context: t(lang, 'model_card_context'),
    model_card_chat: t(lang, 'model_card_chat'),
    model_card_copy: t(lang, 'model_card_copy'),
    model_card_copied: t(lang, 'model_card_copied'),
    load_more: t(lang, 'load_more'),
    tab_all: t(lang, 'tab_all'),
    tab_text: t(lang, 'tab_text'),
    tab_image: t(lang, 'tab_image'),
    tab_audio: t(lang, 'tab_audio'),
    tab_video: t(lang, 'tab_video'),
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

// ── Model Cards ──
var cardFilteredIds = [];
var cardVisibleCount = 0;
var sortMode = 'default';
var filterProvider = '';
var filterSearch = '';
var filterCapReasoning = false;
var filterCapVision = false;
var filterCapTools = false;
var filterCapStreaming = false;
var filterCapJson = false;
var filterCapFunctionCalling = false;
var filterContextMin = 0;
var filterFreeOnly = false;
var filterModality = 'all';

function onModelsLoaded() {
  // Populate sidebar provider list
  var provCounts = {};
  var provList = document.getElementById('provider-list');
  modelIds.forEach(function(id) {
    var p = (ALL_MODELS[id] || {}).provider || 'Unknown';
    provCounts[p] = (provCounts[p] || 0) + 1;
  });
  var provs = Object.keys(provCounts).sort();
  if (provList) {
    provList.innerHTML = provs.map(function(p) {
      return '<div class="provider-opt" data-prov="' + p.replace(/'/g, '&#39;') + '" onclick="toggleProvider(\\'' + p.replace(/'/g, '\\\'') + '\\')">'
        + '<span>' + p + '</span><span class="prov-count">' + provCounts[p] + '</span></div>';
    }).join('');
  }
  // Populate modality tab counts
  updateTabCounts();
  applyFilters();
}

function updateTabCounts() {
  var counts = { all: modelIds.length, text: 0, image: 0, audio: 0, video: 0 };
  modelIds.forEach(function(id) {
    var m = ALL_MODELS[id] || {};
    var im = m.input_modalities || [];
    if (im.length === 0 || im.indexOf('text') !== -1) counts.text++;
    if (im.indexOf('image') !== -1) counts.image++;
    if (im.indexOf('audio') !== -1) counts.audio++;
    if (im.indexOf('video') !== -1) counts.video++;
  });
  ['all','text','image','audio','video'].forEach(function(k) {
    var el = document.getElementById('tab-count-' + k);
    if (el) el.textContent = counts[k];
  });
}

function applyFilters() {
  if (!modelsLoaded) return;
  var q = filterSearch;
  var selProv = filterProvider;
  cardFilteredIds = modelIds.filter(function(id) {
    var m = ALL_MODELS[id] || {};
    if (q && id.toLowerCase().indexOf(q) === -1 && (m.provider || '').toLowerCase().indexOf(q) === -1) return false;
    if (selProv && m.provider !== selProv) return false;
    if (filterCapReasoning && !m.supports_reasoning) return false;
    if (filterCapVision && !m.supports_vision) return false;
    if (filterCapTools && !m.supports_tools) return false;
    if (filterCapStreaming && !m.supports_streaming) return false;
    if (filterCapJson && !m.supports_json_mode) return false;
    if (filterCapFunctionCalling && !m.supports_function_calling) return false;
    if (filterContextMin > 0 && (m.max_input_tokens || 0) < filterContextMin) return false;
    if (filterFreeOnly && (m.input_cost_per_token || 0) + (m.output_cost_per_token || 0) > 0) return false;
    var im = m.input_modalities || [];
    if (filterModality === 'text' && im.indexOf('text') === -1 && im.length > 0) return false;
    if (filterModality === 'image' && im.indexOf('image') === -1) return false;
    if (filterModality === 'audio' && im.indexOf('audio') === -1) return false;
    if (filterModality === 'video' && im.indexOf('video') === -1) return false;
    return true;
  });
  applySort();
}

function applySort() {
  var popSet = {};
  POPULAR.forEach(function(id) { popSet[id] = true; });
  if (sortMode === 'default') {
    cardFilteredIds.sort(function(a, b) {
      var aPop = popSet[a] ? 0 : 1, bPop = popSet[b] ? 0 : 1;
      if (aPop !== bPop) return aPop - bPop;
      var aCalls = (ALL_MODELS[a] || {}).total_calls || 0, bCalls = (ALL_MODELS[b] || {}).total_calls || 0;
      return bCalls - aCalls || (a < b ? -1 : a > b ? 1 : 0);
    });
  } else if (sortMode === 'newest') {
    cardFilteredIds.sort(function(a,b) {
      var aD = (ALL_MODELS[a] || {}).created || 0, bD = (ALL_MODELS[b] || {}).created || 0;
      return bD - aD || (a < b ? -1 : a > b ? 1 : 0);
    });
  } else if (sortMode === 'name') {
    cardFilteredIds.sort(function(a,b) { return a < b ? -1 : a > b ? 1 : 0; });
  } else if (sortMode === 'price') {
    cardFilteredIds.sort(function(a,b) {
      var aM = ALL_MODELS[a] || {}, bM = ALL_MODELS[b] || {};
      var aP = (aM.input_cost_per_token || 0) + (aM.output_cost_per_token || 0);
      var bP = (bM.input_cost_per_token || 0) + (bM.output_cost_per_token || 0);
      return aP - bP || (a < b ? -1 : a > b ? 1 : 0);
    });
  } else if (sortMode === 'context') {
    cardFilteredIds.sort(function(a,b) {
      var aC = (ALL_MODELS[a] || {}).max_input_tokens || 0, bC = (ALL_MODELS[b] || {}).max_input_tokens || 0;
      return bC - aC || (a < b ? -1 : a > b ? 1 : 0);
    });
  }
  cardVisibleCount = 0;
  renderCards();
}

function filterCards() {
  applyFilters();
}

function renderCards() {
  var T = ${JSON.stringify(jsT)};
  var end = Math.min(cardVisibleCount + ${BATCH_SIZE}, cardFilteredIds.length);
  var batch = cardFilteredIds.slice(cardVisibleCount, end);
  var grid = document.getElementById('model-grid');
  var popSet = {};
  POPULAR.forEach(function(id) { popSet[id] = true; });

  var html = batch.map(function(id) {
    var m = ALL_MODELS[id] || {};
    var prov = m.provider || '';
    var provInit = prov.charAt(0).toUpperCase();
    var ctx = m.max_input_tokens ? (m.max_input_tokens >= 1000 ? Math.round(m.max_input_tokens / 1000) + 'k' : m.max_input_tokens) : '-';
    var inPrice = m.input_cost_per_token ? (m.input_cost_per_token * 1e6).toFixed(2) : '0';
    var outPrice = m.output_cost_per_token ? (m.output_cost_per_token * 1e6).toFixed(2) : '0';
    var free = inPrice === '0.00' && outPrice === '0.00';
    var priceStr = free ? 'Free' : '$' + inPrice + '/$' + outPrice;
    var desc = m.description || '';
    var caps = [];
    if (m.supports_reasoning) caps.push('<span class="badge badge-reasoning">' + T.badge_reasoning + '</span>');
    if (m.supports_vision) caps.push('<span class="badge badge-vision">' + T.badge_vision + '</span>');
    if (m.supports_tools) caps.push('<span class="badge badge-tools">' + T.badge_tools + '</span>');
    var safeId = id.replace(/'/g, '\\\'');
    return '<div class="model-card">'
      + '<a href="/model/' + encodeURIComponent(id) + '" style="text-decoration:none;color:inherit;display:flex;flex-direction:column;flex:1">'
      + '<div class="card-top"><div class="prov-icon">' + provInit + '</div><span class="model-name">' + id + '</span></div>'
      + (desc ? '<div class="card-desc">' + desc.replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</div>' : '<div class="card-desc" style="visibility:hidden">-</div>')
      + '<div class="card-meta"><span>' + T.model_card_context + ': <b class="meta-val">' + ctx + '</b></span><span><b class="meta-val">' + priceStr + '</b>/1M</span></div>'
      + (caps.length ? '<div class="card-badges">' + caps.join('') + '</div>' : '')
      + '</a>'
      + '<div class="card-actions">'
      + '<button class="btn-chat" onclick="event.stopPropagation();window.location.href=\\'/playground?model=' + encodeURIComponent(id) + '\\'">' + T.model_card_chat + '</button>'
      + '<button class="btn-copy" id="copy-btn-' + safeId.replace(/[^a-zA-Z0-9-]/g, '_') + '" onclick="event.stopPropagation();copyModelId(\\'' + safeId + '\\', this)">' + T.model_card_copy + '</button>'
      + '</div></div>';
  }).join('');

  if (cardVisibleCount === 0) {
    grid.innerHTML = html;
  } else {
    grid.insertAdjacentHTML('beforeend', html);
  }
  cardVisibleCount = end;

  // Result count
  var infoFn = ${JSON.stringify(T[lang].showing_results)};
  var cntEl = document.getElementById('result-count');
  if (cntEl) cntEl.textContent = typeof infoFn === 'function' ? infoFn(cardVisibleCount, cardFilteredIds.length) : (cardVisibleCount + ' / ' + cardFilteredIds.length);

  // Load more button
  var moreEl = document.getElementById('load-more-wrap');
  if (moreEl) {
    if (cardVisibleCount >= cardFilteredIds.length) {
      moreEl.style.display = 'none';
    } else {
      moreEl.style.display = '';
    }
  }
}

function loadMore() {
  renderCards();
}

function copyModelId(id, btn) {
  navigator.clipboard.writeText(id).then(function() {
    btn.textContent = ${JSON.stringify(jsT.model_card_copied)};
    setTimeout(function() { btn.textContent = ${JSON.stringify(jsT.model_card_copy)}; }, 1500);
  }).catch(function() {});
}

// ── Sidebar Filters ──
function toggleProvider(prov) {
  if (filterProvider === prov) {
    filterProvider = '';
  } else {
    filterProvider = prov;
  }
  // Update active states
  var opts = document.querySelectorAll('#provider-list .provider-opt');
  for (var i = 0; i < opts.length; i++) {
    var p = opts[i].getAttribute('data-prov');
    if (p === filterProvider) opts[i].classList.add('active');
    else opts[i].classList.remove('active');
  }
  filterCards();
}

function toggleCap(key) {
  if (key === 'reasoning') filterCapReasoning = !filterCapReasoning;
  if (key === 'vision') filterCapVision = !filterCapVision;
  if (key === 'tools') filterCapTools = !filterCapTools;
  if (key === 'streaming') filterCapStreaming = !filterCapStreaming;
  if (key === 'json') filterCapJson = !filterCapJson;
  if (key === 'function_calling') filterCapFunctionCalling = !filterCapFunctionCalling;
  updateCapChips();
  filterCards();
}

function updateCapChips() {
  var map = { reasoning: filterCapReasoning, vision: filterCapVision, tools: filterCapTools,
    streaming: filterCapStreaming, json: filterCapJson, function_calling: filterCapFunctionCalling };
  var chips = document.querySelectorAll('#cap-chips .chip');
  for (var i = 0; i < chips.length; i++) {
    var k = chips[i].getAttribute('data-cap');
    if (map[k]) chips[i].classList.add('active');
    else chips[i].classList.remove('active');
  }
}

function onContextMinChange(el) {
  filterContextMin = parseInt(el.value) || 0;
  filterCards();
}

function onFreeOnlyChange(el) {
  filterFreeOnly = el.checked;
  filterCards();
}

// ── Content Header ──
function onSearchInput(el) {
  filterSearch = el.value.toLowerCase();
  filterCards();
}

function onSortChange(el) {
  sortMode = el.value;
  filterCards();
}

// ── Modality Tabs ──
function selectTab(tab) {
  filterModality = tab;
  var btns = document.querySelectorAll('#modality-tabs button');
  for (var i = 0; i < btns.length; i++) {
    btns[i].classList.toggle('active', btns[i].getAttribute('data-tab') === tab);
  }
  filterCards();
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

function dismissReveal() { document.getElementById('apikey-reveal').style.display = 'none'; }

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
  loadModels();
});
`;
}

function renderHomePage(lang: Lang, modelCount: number, providerCount: number): string {
  const heroCtaGetApi = lang === 'zh' ? '获取密钥' : 'Get API';
  const heroCtaModels = lang === 'zh' ? '浏览模型' : 'Explore Models';
  const ctxLabel = lang === 'zh' ? '最大上下文' : 'Max Context';
  const freeLabel = lang === 'zh' ? '免费模型' : 'Free Models';
  const sidebarProv = t(lang, 'sidebar_providers');
  const sidebarCap = t(lang, 'sidebar_capabilities');
  const sidebarCtx = t(lang, 'sidebar_context');
  const sidebarPrice = t(lang, 'sidebar_pricing');
  const sidebarFree = t(lang, 'sidebar_free_only');
  const filterAny = t(lang, 'filter_any');

  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${t(lang, 'title')}</title><style>${SHARED_CSS}</style></head><body>${renderNav(lang, 'models')}
${renderAuthModal(lang, config.emailOtpEnabled)}

<div class="hero">
  <h1>${t(lang, 'hero_title')}</h1>
  <p>${tCall(lang, 'hero_desc', modelCount)}</p>
  <div class="hero-cta">
    <a href="javascript:void(0)" class="btn btn-primary" onclick="heroCtaClick()">${heroCtaGetApi}</a>
    <a href="#model-grid" class="btn btn-outline">${heroCtaModels}</a>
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

    <div class="layout">
      <!-- ── Left Sidebar ── -->
      <aside class="sidebar">
        <div class="sidebar-section">
          <h4>${sidebarProv}</h4>
          <div id="provider-list"></div>
        </div>
        <div class="sidebar-section">
          <h4>${sidebarCap}</h4>
          <div class="chip-row" id="cap-chips">
            <span class="chip" data-cap="reasoning" onclick="toggleCap('reasoning')">${t(lang, 'badge_reasoning')}</span>
            <span class="chip" data-cap="vision" onclick="toggleCap('vision')">${t(lang, 'badge_vision')}</span>
            <span class="chip" data-cap="tools" onclick="toggleCap('tools')">${t(lang, 'badge_tools')}</span>
            <span class="chip" data-cap="streaming" onclick="toggleCap('streaming')">${t(lang, 'badge_streaming')}</span>
            <span class="chip" data-cap="json" onclick="toggleCap('json')">${t(lang, 'badge_json')}</span>
            <span class="chip" data-cap="function_calling" onclick="toggleCap('function_calling')">${t(lang, 'badge_function_calling')}</span>
          </div>
        </div>
        <div class="sidebar-section">
          <h4>${sidebarCtx}</h4>
          <div class="sidebar-range">
            <input type="number" placeholder="${filterAny}" min="0" step="1000" oninput="onContextMinChange(this)">
          </div>
        </div>
        <div class="sidebar-section">
          <h4>${sidebarPrice}</h4>
          <label class="checkbox-label">
            <input type="checkbox" onchange="onFreeOnlyChange(this)"> ${sidebarFree}
          </label>
        </div>
      </aside>

      <!-- ── Right Content ── -->
      <div class="content-area">
        <div class="content-header">
          <input type="text" class="search-input" placeholder="${t(lang, 'search_placeholder')}" oninput="onSearchInput(this)">
          <select onchange="onSortChange(this)">
            <option value="default">${t(lang, 'sort_default')}</option>
            <option value="newest">${t(lang, 'sort_newest')}</option>
            <option value="name">${t(lang, 'sort_name')}</option>
            <option value="price">${t(lang, 'sort_price')}</option>
            <option value="context">${t(lang, 'sort_context')}</option>
          </select>
          <span class="result-count" id="result-count"></span>
        </div>

        <div class="tabs-bar" id="modality-tabs">
          <button class="active" data-tab="all" onclick="selectTab('all')">${t(lang, 'tab_all')}<span class="tab-count" id="tab-count-all"></span></button>
          <button data-tab="text" onclick="selectTab('text')">${t(lang, 'tab_text')}<span class="tab-count" id="tab-count-text"></span></button>
          <button data-tab="image" onclick="selectTab('image')">${t(lang, 'tab_image')}<span class="tab-count" id="tab-count-image"></span></button>
          <button data-tab="audio" onclick="selectTab('audio')">${t(lang, 'tab_audio')}<span class="tab-count" id="tab-count-audio"></span></button>
          <button data-tab="video" onclick="selectTab('video')">${t(lang, 'tab_video')}<span class="tab-count" id="tab-count-video"></span></button>
        </div>

        <div class="model-grid" id="model-grid"></div>

        <div class="load-more-wrap" id="load-more-wrap" style="display:none">
          <button onclick="loadMore()">${t(lang, 'load_more')}</button>
        </div>
      </div>
    </div>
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
    const p = (m as any).litellm_provider || (m as any).provider || '';
    if (p) providers.add(p);
  }
  return c.html(renderHomePage(lang, modelCount, providers.size));
});
