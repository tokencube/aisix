import { Hono } from 'hono';
import { config } from '../config.js';
import { getModelRegistry } from '../lib/model-registry.js';
import { Lang, t, tCall, POPULAR_MODELS, SHARED_CSS, renderNav, renderAuthModal, renderSharedJS, renderModelDataJS, renderRichFooter } from './home_shared.js';

export const playgroundRoutes = new Hono();

function renderPlaygroundJS(lang: Lang): string {
  const jsT: Record<string, string> = {
    select_model: t(lang, 'select_model'),
    apikey_required: t(lang, 'apikey_required'),
    msg_required: t(lang, 'msg_required'),
    streaming: t(lang, 'streaming'),
    thinking: t(lang, 'thinking'),
    network_error: t(lang, 'network_error'),
    combo_popular: t(lang, 'combo_popular'),
    combo_more: t(lang, 'combo_more'),
    combo_matches: t(lang, 'combo_matches'),
    combo_no_results: t(lang, 'combo_no_results'),
    combo_loading: t(lang, 'combo_loading'),
  };
  return /* js */ `
// ── Combobox (playground variant) ──
let comboOpen = false;
let comboIdx = -1;

function initCombobox() {
  var input = document.getElementById('model-search');
  var dd = document.getElementById('combo-dropdown');
  input.addEventListener('focus', function() { filterCombobox(input.value); });
  input.addEventListener('input', function() { filterCombobox(input.value); });
  input.addEventListener('keydown', function(e) {
    var opts = dd.querySelectorAll('.combobox-option');
    if (e.key === 'ArrowDown') { e.preventDefault(); comboIdx = Math.min(comboIdx + 1, opts.length - 1); updateComboActive(opts); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); comboIdx = Math.max(comboIdx - 1, 0); updateComboActive(opts); }
    else if (e.key === 'Enter') { e.preventDefault(); if (comboIdx >= 0 && opts[comboIdx]) { opts[comboIdx].click(); } }
    else if (e.key === 'Escape') { closeCombobox(); }
  });
  document.addEventListener('click', function(e) { if (!input.parentElement.contains(e.target)) closeCombobox(); });
  // temperature slider live value
  var tempSlider = document.getElementById('temp-slider');
  if (tempSlider) {
    tempSlider.addEventListener('input', function() {
      document.getElementById('temp-val').textContent = parseFloat(tempSlider.value).toFixed(1);
    });
  }
}

function updateComboActive(opts) {
  opts.forEach(function(o,i) { o.classList.toggle('active', i === comboIdx); });
  var active = opts[comboIdx];
  if (active) active.scrollIntoView({ block: 'nearest' });
}

function filterCombobox(q) {
  var dd = document.getElementById('combo-dropdown');
  var T = ${JSON.stringify(jsT)};
  comboIdx = -1;
  if (!q || q.length === 0) {
    var popIds = POPULAR.filter(function(id) { return ALL_MODELS[id]; });
    var restIds = modelIds.filter(function(id) { return POPULAR.indexOf(id) === -1; }).slice(0, 30);
    if (popIds.length === 0 && restIds.length === 0 && !modelsLoaded) {
      dd.innerHTML = '<div class="combobox-option" style="color:var(--text-faint)">' + T.combo_loading + '</div>';
    } else {
      renderComboOptions(dd, popIds, T.combo_popular, restIds.length ? restIds : null, restIds.length ? (T.combo_more || '').replace(/\\d+/,'') + modelIds.length + ')' : '');
    }
    dd.classList.add('open'); comboOpen = true;
    return;
  }
  if (!modelsLoaded) {
    dd.innerHTML = '<div class="combobox-option" style="color:var(--text-faint)">' + T.combo_loading + '</div>';
    dd.classList.add('open'); comboOpen = true;
    return;
  }
  var lower = q.toLowerCase();
  var matches = modelIds.filter(function(id) {
    var m = ALL_MODELS[id];
    return id.toLowerCase().indexOf(lower) !== -1 || (m && (m.provider||'').toLowerCase().indexOf(lower) !== -1);
  });
  if (matches.length === 0) {
    dd.innerHTML = '<div class="combobox-option" style="color:var(--text-dim)">' + T.combo_no_results + '</div>';
    dd.classList.add('open'); comboOpen = true;
    return;
  }
  renderComboOptions(dd, matches.slice(0, 100), matches.length > 100 ? (T.combo_matches || '').replace(/\\d+/,'') + matches.length + ')' : '');
  dd.classList.add('open'); comboOpen = true;
}

function renderComboOptions(dd, popIds, popLabel, restIds, restLabel) {
  var html = '';
  if (popIds && popIds.length && popLabel) html += '<div class="section-label">' + popLabel + '</div>';
  if (popIds) popIds.forEach(function(id) {
    var m = ALL_MODELS[id] || {};
    html += '<div class="combobox-option" data-id="' + id + '" onclick="selectModel(\\'' + id + '\\')">'
      + '<span>' + id + '</span><span class="provider-tag">' + (m.provider || '') + '</span></div>';
  });
  if (restIds && restIds.length) {
    if (restLabel) html += '<div class="section-label">' + restLabel + '</div>';
    restIds.forEach(function(id) {
      var m = ALL_MODELS[id] || {};
      html += '<div class="combobox-option" data-id="' + id + '" onclick="selectModel(\\'' + id + '\\')">'
        + '<span>' + id + '</span><span class="provider-tag">' + (m.provider || '') + '</span></div>';
    });
  }
  dd.innerHTML = html;
}

function closeCombobox() {
  document.getElementById('combo-dropdown').classList.remove('open');
  comboOpen = false; comboIdx = -1;
}

function selectModel(id) {
  document.getElementById('model-search').value = id;
  document.getElementById('model-hidden').value = id;
  closeCombobox();
}

// ── Chat ──
async function sendChat() {
  var apikey = document.getElementById('api-key').value.trim();
  var model = document.getElementById('model-hidden').value.trim() || document.getElementById('model-search').value.trim();
  var msg = document.getElementById('chat-msg').value.trim();
  var systemMsg = document.getElementById('chat-system').value.trim();
  var stream = document.getElementById('stream-toggle').checked;
  var temp = parseFloat(document.getElementById('temp-slider').value) || 0.7;
  var el = document.getElementById('chat-response');
  var T = ${JSON.stringify(jsT)};
  if (!apikey) { el.textContent = T.apikey_required; el.className = 'response-box error'; el.style.display = 'block'; return; }
  if (!msg) { el.textContent = T.msg_required; el.className = 'response-box error'; el.style.display = 'block'; return; }
  if (!model) { el.textContent = T.select_model; el.className = 'response-box error'; el.style.display = 'block'; return; }

  el.textContent = stream ? T.streaming : T.thinking;
  el.className = 'response-box';
  el.style.display = 'block';

  var messages = [];
  if (systemMsg) messages.push({ role: 'system', content: systemMsg });
  messages.push({ role: 'user', content: msg });

  try {
    var r = await fetch('/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apikey },
      body: JSON.stringify({ model: model, messages: messages, temperature: temp, max_tokens: 2048, stream: stream })
    });
    if (!r.ok) {
      var d = await r.json().catch(function() { return {}; });
      el.textContent = JSON.stringify(d, null, 2);
      el.className = 'response-box error';
      return;
    }
    if (stream) {
      el.textContent = '';
      var reader = r.body.getReader();
      var decoder = new TextDecoder();
      var buf = '';
      while (true) {
        var chunk = await reader.read();
        if (chunk.done) break;
        buf += decoder.decode(chunk.value, { stream: true });
        var lines = buf.split('\\n');
        buf = lines.pop() || '';
        for (var i = 0; i < lines.length; i++) {
          var line = lines[i];
          if (line.indexOf('data: ') !== 0) continue;
          var data = line.slice(6);
          if (data === '[DONE]') { el.textContent += '\\n\\n[DONE]'; break; }
          try {
            var parsed = JSON.parse(data);
            var content = parsed.choices?.[0]?.delta?.content || '';
            if (content) el.textContent += content;
          } catch(e) {}
        }
      }
    } else {
      var resp = await r.json();
      el.textContent = resp.choices?.[0]?.message?.content || JSON.stringify(resp, null, 2);
    }
  } catch(e) { el.textContent = T.network_error + ': ' + e.message; el.className = 'response-box error'; }
}

// ── Init ──
function onModelsLoaded() {
  if (!document.getElementById('model-hidden').value) {
    var first = POPULAR.find(function(id) { return ALL_MODELS[id]; });
    if (first) selectModel(first);
  }
}

function clearError() {
  var el = document.getElementById('chat-response');
  el.style.display = 'none';
  el.className = 'response-box';
}

document.addEventListener('DOMContentLoaded', function() {
  initCombobox();
  loadModels();
  document.getElementById('api-key').addEventListener('input', clearError);
  document.getElementById('chat-msg').addEventListener('input', clearError);
  document.getElementById('model-search').addEventListener('input', clearError);
});
`;
}

function renderPlaygroundPage(lang: Lang, modelCount: number): string {
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${t(lang, 'section_playground')} — ${t(lang, 'title')}</title><style>${SHARED_CSS}</style></head><body>${renderNav(lang, 'playground')}
${renderAuthModal(lang, config.emailOtpEnabled)}

<div class="container">

  <section>
    <h2>${t(lang, 'section_playground')}</h2>
    <div class="playground">
      <div class="card">
        <div class="form-group"><label>${t(lang, 'label_apikey')}</label><input id="api-key" type="password" placeholder="${t(lang, 'apikey_placeholder')}"></div>
        <div class="form-group">
          <label>${t(lang, 'label_model')}</label>
          <div class="combobox">
            <input type="text" id="model-search" placeholder="${t(lang, 'model_search_placeholder')}" autocomplete="off">
            <input type="hidden" id="model-hidden" value="">
            <div class="combobox-dropdown" id="combo-dropdown"></div>
          </div>
        </div>
        <div class="form-group"><label>${lang === 'zh' ? '系统提示' : 'System Prompt'}</label><textarea id="chat-system" placeholder="${lang === 'zh' ? '可选：设置助手行为...' : 'Optional: set AI behavior...'}" style="min-height:56px"></textarea></div>
        <div class="form-group"><label>${t(lang, 'label_message')}</label><textarea id="chat-msg" placeholder="${t(lang, 'chat_placeholder')}"></textarea></div>
        <div class="row" style="align-items:center;flex-wrap:wrap">
          <label style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:500;color:var(--text-dim);text-transform:uppercase;letter-spacing:0.3px;white-space:nowrap">${lang === 'zh' ? '温度' : 'Temp'} <span id="temp-val">0.7</span></label>
          <input type="range" id="temp-slider" min="0" max="2" step="0.1" value="0.7" style="flex:0 0 100px;accent-color:var(--accent);height:4px">
          <label class="checkbox-label"><input type="checkbox" id="stream-toggle" checked> ${t(lang, 'stream_toggle')}</label>
          <button onclick="sendChat()">${t(lang, 'send_button')}</button>
        </div>
        <div id="chat-response" class="response-box" style="display:none"></div>
      </div>
      <div class="card" style="font-size:13px;color:var(--text-dim)">
        <p style="margin-bottom:12px"><strong style="color:var(--text)">${t(lang, 'quick_start_title')}</strong></p>
        <p>${t(lang, 'quick_step1')}</p>
        <p>${t(lang, 'quick_step2')}</p>
        <p>${t(lang, 'quick_step3')}</p>
        <p style="margin-top:12px;padding:10px;background:var(--bg);border-radius:var(--radius);font-family:monospace;font-size:12px;word-break:break-all">
          curl -X POST https://router.zmail.bot/v1/chat/completions \\<br>
          &nbsp;&nbsp;-H "Authorization: Bearer YOUR_KEY" \\<br>
          &nbsp;&nbsp;-H "Content-Type: application/json" \\<br>
          &nbsp;&nbsp;-d '{"model":"deepseek-v4-pro","messages":[{"role":"system","content":"You are helpful."},{"role":"user","content":"hello"}],"temperature":0.7}'
        </p>
        <p style="margin-top:12px">${t(lang, 'quick_note')}</p>
        <p style="margin-top:4px"><a href="/v1/me">GET /v1/me</a> &middot; <a href="/v1/apikeys">GET /v1/apikeys</a> &middot; <a href="/v1/logs">GET /v1/logs</a></p>
        <p style="margin-top:8px;font-size:12px">${t(lang, 'rate_limit_note')}</p>
      </div>
    </div>
  </section>

</div>

${renderRichFooter(lang, modelCount)}
<script>${renderSharedJS(lang, config.emailOtpEnabled)}${renderModelDataJS()}${renderPlaygroundJS(lang)}</script></body></html>`;
}

playgroundRoutes.get('/playground', (c) => {
  const qLang = c.req.query('lang');
  const lang: Lang = qLang === 'en' ? 'en' : 'zh';
  const models = getModelRegistry();
  return c.html(renderPlaygroundPage(lang, Object.keys(models).length));
});
