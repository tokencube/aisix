import { Hono } from 'hono';
import { config } from '../config.js';
import { getModelRegistry } from '../lib/model-registry.js';
import { Lang, t, tCall, SHARED_CSS, renderNav, renderAuthModal, renderSharedJS, renderModelDataJS, renderRichFooter } from './home_shared.js';

export const modelsPageRoutes = new Hono();

const BATCH_SIZE = 30;

function renderModelsJS(lang: Lang): string {
  const jsT: Record<string, string> = {
    badge_reasoning: t(lang, 'badge_reasoning'),
    badge_vision: t(lang, 'badge_vision'),
    badge_tools: t(lang, 'badge_tools'),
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

  return /* js */ `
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
var BATCH_SIZE = ${BATCH_SIZE};

function onModelsLoaded() {
  // Populate provider tree
  var provCounts = {};
  var provList = document.getElementById('provider-tree');
  modelIds.forEach(function(id) {
    var p = (ALL_MODELS[id] || {}).provider || 'Unknown';
    provCounts[p] = (provCounts[p] || 0) + 1;
  });
  var provs = Object.keys(provCounts).sort(function(a, b) {
    return provCounts[b] - provCounts[a];
  });
  if (provList) {
    var html = '<div class="provider-tree-item' + (filterProvider === '' ? ' active' : '') + '" data-prov="" onclick="selectProvider(\\'\\')"><span>${t(lang, 'filter_all')}</span><span class="provider-tree-count">' + modelIds.length + '</span></div>';
    html += provs.map(function(p) {
      return '<div class="provider-tree-item" data-prov="' + p.replace(/'/g, '&#39;') + '" onclick="selectProvider(\\'' + p.replace(/'/g, '\\\'') + '\\')">'
        + '<span>' + p + '</span><span class="provider-tree-count">' + provCounts[p] + '</span></div>';
    }).join('');
    provList.innerHTML = html;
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

function applyAll() {
  applyFilters();
}

function renderCards() {
  var T = ${JSON.stringify(jsT)};
  var end = Math.min(cardVisibleCount + BATCH_SIZE, cardFilteredIds.length);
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
  var cntEl = document.getElementById('result-count');
  if (cntEl) cntEl.textContent = cardVisibleCount + ' / ' + cardFilteredIds.length;

  // Load more button
  var moreEl = document.getElementById('load-more-wrap');
  if (moreEl) {
    moreEl.style.display = cardVisibleCount >= cardFilteredIds.length ? 'none' : '';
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

// ── Provider Tree ──
function selectProvider(prov) {
  if (filterProvider === prov) {
    filterProvider = '';
  } else {
    filterProvider = prov;
  }
  var items = document.querySelectorAll('#provider-tree .provider-tree-item');
  for (var i = 0; i < items.length; i++) {
    var dp = items[i].getAttribute('data-prov');
    if (dp === filterProvider) items[i].classList.add('active');
    else items[i].classList.remove('active');
  }
  applyAll();
}

// ── Capability Chips ──
function toggleCap(key) {
  if (key === 'reasoning') filterCapReasoning = !filterCapReasoning;
  if (key === 'vision') filterCapVision = !filterCapVision;
  if (key === 'tools') filterCapTools = !filterCapTools;
  if (key === 'streaming') filterCapStreaming = !filterCapStreaming;
  if (key === 'json') filterCapJson = !filterCapJson;
  if (key === 'function_calling') filterCapFunctionCalling = !filterCapFunctionCalling;
  updateCapChips();
  applyAll();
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
  applyAll();
}

function onFreeOnlyChange(el) {
  filterFreeOnly = el.checked;
  applyAll();
}

function onSearchInput(el) {
  filterSearch = el.value.toLowerCase();
  applyAll();
}

function onSortChange(el) {
  sortMode = el.value;
  applyAll();
}

function selectTab(tab) {
  filterModality = tab;
  var btns = document.querySelectorAll('#modality-tabs button');
  for (var i = 0; i < btns.length; i++) {
    btns[i].classList.toggle('active', btns[i].getAttribute('data-tab') === tab);
  }
  applyAll();
}

document.addEventListener('DOMContentLoaded', function() {
  initAuth();
  loadModels();
});
`;
}

function renderModelsPage(lang: Lang, _modelCount: number): string {
  const sidebarProv = t(lang, 'filter_provider');
  const sidebarCap = t(lang, 'filter_caps');
  const sidebarCtx = t(lang, 'filter_context_range');
  const sidebarPrice = t(lang, 'sidebar_pricing');
  const sidebarFree = t(lang, 'sidebar_free_only');
  const filterAny = t(lang, 'filter_any');

  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${t(lang, 'section_models')} — ZeroRouter</title><style>${SHARED_CSS}</style></head><body>${renderNav(lang, 'models')}
${renderAuthModal(lang, config.emailOtpEnabled)}

<div class="container">

  <div class="user-bar" id="user-bar">
    <span>${t(lang, 'logged_in_as')} <span class="user-email" id="user-bar-email"></span></span>
    <button class="signout-btn" onclick="signOut()">${t(lang, 'sign_out')}</button>
  </div>

  <section id="models-section">
    <h2>${t(lang, 'section_models')}</h2>

    <div class="layout">
      <!-- ── Left Sidebar ── -->
      <aside class="sidebar">
        <div class="sidebar-section">
          <h4>${sidebarProv}</h4>
          <div class="provider-tree" id="provider-tree"></div>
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

${renderRichFooter(lang, _modelCount)}
<script>${renderSharedJS(lang, config.emailOtpEnabled)}${renderModelDataJS()}${renderModelsJS(lang)}</script></body></html>`;
}

modelsPageRoutes.get('/models', (c) => {
  const qLang = c.req.query('lang');
  const lang: Lang = qLang === 'en' ? 'en' : 'zh';
  const models = getModelRegistry();
  const modelCount = Object.keys(models).length;
  return c.html(renderModelsPage(lang, modelCount));
});
