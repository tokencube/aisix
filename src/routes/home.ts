import { Hono } from 'hono';
import { getModelRegistry } from '../lib/model-registry.js';

export const homeRoutes = new Hono();

const POPULAR_MODELS = [
  'deepseek-v4-pro',
  'deepseek-v4-flash',
  'deepseek-v4-chat',
  'moonshotai/kimi-k2-0905',
  'openai/gpt-4o',
  'openai/gpt-4.1',
  'anthropic/claude-sonnet-4-20250514',
  'anthropic/claude-haiku-4-20250514',
  'google/gemini-2.5-pro',
  'google/gemini-2.5-flash',
  'meta-llama/llama-4-maverick',
  'mistral/mistral-large',
];

const CSS = /* css */ `
:root {
  --bg: #fafafa; --surface: #ffffff; --border: #e5e5e5;
  --text: #171717; --text-dim: #666666; --text-faint: #999999;
  --accent: #171717; --accent-hover: #404040;
  --green: #0c8c3a; --red: #e00;
  --shadow: 0 1px 3px rgba(0,0,0,0.04), 0 1px 2px rgba(0,0,0,0.03);
  --radius: 5px;
}
* { box-sizing:border-box; margin:0; padding:0; }
body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', sans-serif; background:var(--bg); color:var(--text); line-height:1.6; -webkit-font-smoothing:antialiased; }
header { border-bottom:1px solid var(--border); padding:16px 32px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; background:var(--surface); }
header h1 { font-size:18px; font-weight:600; letter-spacing:-0.3px; }
header span { font-size:13px; color:var(--text-dim); }
.container { max-width:1120px; margin:0 auto; padding:32px 24px; }
section { margin-bottom:48px; }
section h2 { font-size:16px; font-weight:600; margin-bottom:14px; letter-spacing:-0.2px; }
.card { background:var(--surface); border:1px solid var(--border); border-radius:var(--radius); padding:24px; box-shadow:var(--shadow); }

/* Combobox */
.combobox { position:relative; }
.combobox input { width:100%; padding:9px 12px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:var(--radius); font-size:14px; font-family:inherit; transition:border-color 0.15s; }
.combobox input:focus { border-color:var(--accent); outline:none; box-shadow:0 0 0 2px rgba(0,0,0,0.06); }
.combobox-dropdown { position:absolute; top:100%; left:0; right:0; max-height:280px; overflow-y:auto; background:var(--surface); border:1px solid var(--accent); border-top:0; border-radius:0 0 var(--radius) var(--radius); z-index:10; display:none; box-shadow:0 8px 24px rgba(0,0,0,0.10); }
.combobox-dropdown.open { display:block; }
.combobox-dropdown .section-label { padding:6px 12px; font-size:11px; text-transform:uppercase; letter-spacing:0.4px; color:var(--text-faint); border-bottom:1px solid var(--border); background:#fafafa; }
.combobox-option { padding:8px 12px; cursor:pointer; font-size:13px; border-bottom:1px solid #f5f5f5; display:flex; justify-content:space-between; align-items:center; }
.combobox-option:last-child { border-bottom:0; }
.combobox-option:hover, .combobox-option.active { background:#f5f5f5; }
.combobox-option .provider-tag { font-size:11px; color:var(--text-faint); }

/* Table controls */
.table-controls { display:flex; gap:12px; margin-bottom:16px; flex-wrap:wrap; align-items:center; }
.table-controls input { padding:8px 12px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:var(--radius); font-size:13px; min-width:240px; }
.table-controls input:focus { border-color:var(--accent); outline:none; }
.table-controls select { padding:8px 12px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:var(--radius); font-size:13px; }
.table-controls .page-info { font-size:13px; color:var(--text-dim); }

/* Pagination */
.pagination { display:flex; gap:4px; margin-top:16px; align-items:center; }
.pagination button { padding:6px 12px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:var(--radius); font-size:12px; cursor:pointer; transition:all 0.1s; }
.pagination button:hover { background:#f5f5f5; border-color:#ccc; }
.pagination button.active { background:var(--accent); color:#fff; border-color:var(--accent); }
.pagination button:disabled { opacity:0.25; cursor:default; }
.pagination .ellipsis { padding:6px 4px; color:var(--text-faint); font-size:12px; }

/* Model Table */
.table-wrap { overflow-x:auto; background:var(--surface); border:1px solid var(--border); border-radius:var(--radius); box-shadow:var(--shadow); }
table { width:100%; border-collapse:collapse; }
th, td { text-align:left; padding:10px 14px; border-bottom:1px solid #f5f5f5; font-size:13px; }
th { color:var(--text-dim); font-weight:500; font-size:11px; text-transform:uppercase; letter-spacing:0.4px; background:#fafafa; }
tr:last-child td { border-bottom:0; }
tr:hover td { background:#fafafa; }
.model-name { font-weight:600; color:var(--text); }
.badge { display:inline-block; padding:2px 7px; border-radius:3px; font-size:11px; font-weight:500; }
.badge-reasoning { background:#ecfdf3; color:#0c8c3a; }
.badge-vision { background:#f0f4ff; color:#3451b2; }
.badge-tools { background:#fef7ed; color:#b25e00; }

/* Playground */
.playground { display:grid; grid-template-columns:1fr 1fr; gap:20px; }
@media (max-width:768px) { .playground { grid-template-columns:1fr; } }
textarea, input[type=text], input[type=password], input[type=email], select { width:100%; padding:9px 12px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:var(--radius); font-size:14px; font-family:inherit; transition:border-color 0.15s; }
textarea:focus, input[type=text]:focus, input[type=password]:focus, input[type=email]:focus, select:focus { border-color:var(--accent); outline:none; box-shadow:0 0 0 2px rgba(0,0,0,0.06); }
textarea { resize:vertical; min-height:100px; }
label { display:block; font-size:12px; font-weight:500; color:var(--text-dim); margin-bottom:4px; text-transform:uppercase; letter-spacing:0.3px; }
.form-group { margin-bottom:16px; }
.row { display:flex; gap:12px; align-items:center; }
button, .btn { padding:9px 18px; background:var(--accent); color:#fff; border:none; border-radius:var(--radius); font-size:13px; font-weight:500; cursor:pointer; transition:background 0.15s; letter-spacing:-0.1px; }
button:hover { background:var(--accent-hover); }
.response-box { margin-top:16px; padding:14px; background:#fafafa; border:1px solid var(--border); border-radius:var(--radius); font-size:13px; white-space:pre-wrap; word-break:break-word; max-height:500px; overflow-y:auto; }
.response-box.error { border-color:var(--red); color:var(--red); background:#fff5f5; }
.checkbox-label { display:flex; align-items:center; gap:8px; font-size:13px; cursor:pointer; color:var(--text-dim); }
.checkbox-label input[type=checkbox] { width:auto; accent-color:var(--accent); }

/* Auth */
.auth-grid { display:grid; grid-template-columns:1fr 1fr; gap:24px; }
@media (max-width:768px) { .auth-grid { grid-template-columns:1fr; } }
.tabs { display:flex; gap:0; margin-bottom:20px; border-bottom:1px solid var(--border); }
.tab { padding:8px 16px; cursor:pointer; font-size:13px; font-weight:500; color:var(--text-dim); border-bottom:2px solid transparent; transition:all 0.15s; }
.tab.active { color:var(--text); border-bottom-color:var(--accent); }
.msg { font-size:13px; margin-top:8px; }
.msg.ok { color:var(--green); }
.msg.err { color:var(--red); }

/* Links */
a { color:var(--text); text-decoration:underline; text-underline-offset:2px; }
a:hover { color:var(--accent-hover); }

/* Footer */
footer { text-align:center; padding:32px 24px; color:var(--text-faint); font-size:12px; border-top:1px solid var(--border); margin-top:48px; }
`;

const HTML_HEAD = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Router — AI Model Gateway</title><style>${CSS}</style></head><body>`;

const JS = /* js */ `
// ── Model data ──
const POPULAR = ${JSON.stringify(POPULAR_MODELS)};
let ALL_MODELS = {};
let modelIds = [];
let tableFilteredIds = [];
let pageSize = 50;
let currentPage = 1;
let modelsLoaded = false;

async function loadModels() {
  try {
    const r = await fetch('/v1/models');
    if (!r.ok) return;
    const body = await r.json();
    const map = {};
    const ids = [];
    for (const entry of body.data || []) {
      ids.push(entry.id);
      map[entry.id] = {
        provider: entry.owned_by || '',
        max_input_tokens: entry.context_length || 0,
        input_cost_per_token: parseFloat(entry.pricing?.prompt || '0') / 1e6,
        output_cost_per_token: parseFloat(entry.pricing?.completion || '0') / 1e6,
        supports_reasoning: entry.capabilities?.supports_reasoning || false,
        supports_vision: entry.capabilities?.supports_vision || false,
        supports_tools: entry.capabilities?.supports_function_calling || false,
      };
    }
    ALL_MODELS = map;
    modelIds = ids;
    modelsLoaded = true;
    filterTable();
    if (!document.getElementById('model-hidden').value) {
      const first = POPULAR.find(id => ALL_MODELS[id]);
      if (first) selectModel(first);
    }
  } catch {}
}

// ── Combobox ──
let comboOpen = false;
let comboIdx = -1;

function initCombobox() {
  const input = document.getElementById('model-search');
  const dd = document.getElementById('combo-dropdown');
  input.addEventListener('focus', () => { filterCombobox(input.value); });
  input.addEventListener('input', () => { filterCombobox(input.value); });
  input.addEventListener('keydown', (e) => {
    const opts = dd.querySelectorAll('.combobox-option');
    if (e.key === 'ArrowDown') { e.preventDefault(); comboIdx = Math.min(comboIdx + 1, opts.length - 1); updateComboActive(opts); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); comboIdx = Math.max(comboIdx - 1, 0); updateComboActive(opts); }
    else if (e.key === 'Enter') { e.preventDefault(); if (comboIdx >= 0 && opts[comboIdx]) { opts[comboIdx].click(); } }
    else if (e.key === 'Escape') { closeCombobox(); }
  });
  document.addEventListener('click', (e) => { if (!input.parentElement.contains(e.target)) closeCombobox(); });
}

function updateComboActive(opts) {
  opts.forEach((o,i) => o.classList.toggle('active', i === comboIdx));
  const active = opts[comboIdx];
  if (active) active.scrollIntoView({ block: 'nearest' });
}

function filterCombobox(q) {
  const dd = document.getElementById('combo-dropdown');
  comboIdx = -1;
  if (!q || q.length === 0) {
    // Show popular models when empty
    const popIds = POPULAR.filter(id => ALL_MODELS[id]);
    const restIds = modelIds.filter(id => !POPULAR.includes(id)).slice(0, 30);
    if (popIds.length === 0 && restIds.length === 0 && !modelsLoaded) {
      dd.innerHTML = '<div class="combobox-option" style="color:var(--text-faint)">Loading models...</div>';
    } else {
      renderComboOptions(dd, popIds, 'Popular', restIds.length ? restIds : null, restIds.length ? 'More (' + modelIds.length.toLocaleString() + ' total)' : '');
    }
    dd.classList.add('open'); comboOpen = true;
    return;
  }
  if (!modelsLoaded) {
    dd.innerHTML = '<div class="combobox-option" style="color:var(--text-faint)">Loading models...</div>';
    dd.classList.add('open'); comboOpen = true;
    return;
  }
  const lower = q.toLowerCase();
  const matches = modelIds.filter(id => {
    const m = ALL_MODELS[id];
    return id.toLowerCase().includes(lower) || (m && (m.provider||'').toLowerCase().includes(lower));
  });
  if (matches.length === 0) {
    dd.innerHTML = '<div class="combobox-option" style="color:var(--text-dim)">No models found</div>';
    dd.classList.add('open'); comboOpen = true;
    return;
  }
  renderComboOptions(dd, matches.slice(0, 100), matches.length > 100 ? matches.length + ' matches (showing 100)' : '');
  dd.classList.add('open'); comboOpen = true;
}

function renderComboOptions(dd, popIds, popLabel, restIds, restLabel) {
  let html = '';
  if (popIds && popIds.length && popLabel) html += '<div class="section-label">' + popLabel + '</div>';
  if (popIds) popIds.forEach(id => {
    const m = ALL_MODELS[id] || {};
    html += '<div class="combobox-option" data-id="' + id + '" onclick="selectModel(\\'' + id + '\\')">'
      + '<span>' + id + '</span><span class="provider-tag">' + (m.provider || m.litellm_provider || '') + '</span></div>';
  });
  if (restIds && restIds.length) {
    if (restLabel) html += '<div class="section-label">' + restLabel + '</div>';
    restIds.forEach(id => {
      const m = ALL_MODELS[id] || {};
      html += '<div class="combobox-option" data-id="' + id + '" onclick="selectModel(\\'' + id + '\\')">'
        + '<span>' + id + '</span><span class="provider-tag">' + (m.provider || m.litellm_provider || '') + '</span></div>';
    });
  }
  dd.innerHTML = html;
}

function closeCombobox() {
  document.getElementById('combo-dropdown').classList.remove('open');
  comboOpen = false; comboIdx = -1;
}

function selectModel(id) {
  const input = document.getElementById('model-search');
  input.value = id;
  document.getElementById('model-hidden').value = id;
  closeCombobox();
}

// ── Model Table ──
function initTable() {
  document.getElementById('table-search').addEventListener('input', filterTable);
  document.getElementById('page-size-sel').addEventListener('change', (e) => {
    pageSize = parseInt(e.target.value); currentPage = 1; renderTablePage();
  });
  filterTable();
}

function filterTable() {
  const q = document.getElementById('table-search').value.toLowerCase();
  tableFilteredIds = modelIds.filter(id => {
    if (!q) return true;
    const m = ALL_MODELS[id] || {};
    return id.toLowerCase().includes(q) || (m.provider||'').toLowerCase().includes(q) || (m.litellm_provider||'').toLowerCase().includes(q);
  });
  // Sort: popular first, then alphabetical
  const popSet = new Set(${JSON.stringify(POPULAR_MODELS)});
  tableFilteredIds.sort((a,b) => {
    const aPop = popSet.has(a) ? 0 : 1;
    const bPop = popSet.has(b) ? 0 : 1;
    if (aPop !== bPop) return aPop - bPop;
    return a.localeCompare(b);
  });
  currentPage = 1;
  renderTablePage();
}

function renderTablePage() {
  const total = tableFilteredIds.length;
  const pages = Math.ceil(total / pageSize);
  if (currentPage > pages) currentPage = Math.max(1, pages);
  const start = (currentPage - 1) * pageSize;
  const pageIds = tableFilteredIds.slice(start, start + pageSize);

  document.getElementById('table-body').innerHTML = pageIds.map(id => {
    const m = ALL_MODELS[id] || {};
    const caps = [];
    if (m.supports_reasoning) caps.push('<span class="badge badge-reasoning">reasoning</span>');
    if (m.supports_vision) caps.push('<span class="badge badge-vision">vision</span>');
    if (m.supports_tools || m.supports_function_calling) caps.push('<span class="badge badge-tools">tools</span>');
    const promptCost = (m.input_cost_per_token * 1e6).toFixed(2);
    const compCost = (m.output_cost_per_token * 1e6).toFixed(2);
    return '<tr><td><span class="model-name">' + id + '</span></td>'
      + '<td>' + (m.provider || m.litellm_provider || '-') + '</td>'
      + '<td>' + (m.max_input_tokens ? m.max_input_tokens.toLocaleString() : '-') + '</td>'
      + '<td>$' + promptCost + '/$' + compCost + '</td>'
      + '<td>' + (caps.join(' ') || '-') + '</td></tr>';
  }).join('');

  document.getElementById('page-info').textContent = 'Showing ' + (total > 0 ? start + 1 : 0) + '-' + Math.min(start + pageSize, total) + ' of ' + total.toLocaleString();
  renderPagination(pages);
}

function renderPagination(pages) {
  const el = document.getElementById('pagination');
  if (pages <= 1) { el.innerHTML = ''; return; }
  let html = '<button onclick="goPage(' + (currentPage - 1) + ')"' + (currentPage === 1 ? ' disabled' : '') + '>Prev</button>';
  for (let p = 1; p <= pages; p++) {
    if (pages > 12 && p > 3 && p < pages - 2 && p !== currentPage) {
      if (p === 4) html += '<span class="ellipsis">...</span>';
      continue;
    }
    html += '<button onclick="goPage(' + p + ')"' + (p === currentPage ? ' class="active"' : '') + '>' + p + '</button>';
  }
  html += '<button onclick="goPage(' + (currentPage + 1) + ')"' + (currentPage === pages ? ' disabled' : '') + '>Next</button>';
  el.innerHTML = html;
}

function goPage(p) {
  const pages = Math.ceil(tableFilteredIds.length / pageSize);
  if (p < 1 || p > pages) return;
  currentPage = p;
  renderTablePage();
}

// ── Chat ──
async function sendChat() {
  const apikey = document.getElementById('api-key').value.trim();
  const model = document.getElementById('model-hidden').value.trim() || document.getElementById('model-search').value.trim();
  const msg = document.getElementById('chat-msg').value.trim();
  const stream = document.getElementById('stream-toggle').checked;
  const el = document.getElementById('chat-response');
  if (!apikey || !msg) { el.textContent = 'API Key and message are required.'; el.className = 'response-box error'; el.style.display = 'block'; return; }
  if (!model) { el.textContent = 'Please select a model.'; el.className = 'response-box error'; el.style.display = 'block'; return; }

  el.textContent = stream ? 'Streaming...' : 'Thinking...';
  el.className = 'response-box';
  el.style.display = 'block';

  try {
    const r = await fetch('/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apikey },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: msg }], temperature: 0.7, max_tokens: 1024, stream })
    });
    if (!r.ok) {
      const d = await r.json().catch(() => ({}));
      el.textContent = JSON.stringify(d, null, 2);
      el.className = 'response-box error';
      return;
    }
    if (stream) {
      el.textContent = '';
      const reader = r.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\\n');
        buf = lines.pop() || '';
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const data = line.slice(6);
          if (data === '[DONE]') { el.textContent += '\\n\\n[DONE]'; break; }
          try {
            const chunk = JSON.parse(data);
            const content = chunk.choices?.[0]?.delta?.content || '';
            if (content) el.textContent += content;
          } catch {}
        }
      }
    } else {
      const d = await r.json();
      el.textContent = d.choices?.[0]?.message?.content || JSON.stringify(d, null, 2);
    }
  } catch (e) { el.textContent = 'Network error: ' + e.message; el.className = 'response-box error'; }
}

// ── OTP Auth ──
function switchTab(el, tab) {
  el.parentElement.querySelectorAll('.tab').forEach(t=>t.classList.remove('active'));
  el.classList.add('active');
  document.getElementById('tab-login').style.display = tab==='login'?'block':'none';
  document.getElementById('tab-register').style.display = tab==='register'?'block':'none';
}
async function sendOtp(ev) {
  ev.preventDefault();
  const form=ev.target, email=form.email.value;
  if(!email) return;
  const el=form.querySelector('.msg');
  el.textContent='Sending...'; el.className='msg';
  try {
    const r=await fetch('/v1/auth/otp/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email})});
    const d=await r.json();
    if(r.ok){el.textContent='Code sent! Check your email.';el.className='msg ok';form.querySelector('.otp-group').style.display='block';}
    else {el.textContent=d.error?.message||'Failed';el.className='msg err';}
  } catch(e) {el.textContent='Network error';el.className='msg err';}
}
async function verifyOtp(ev) {
  ev.preventDefault();
  const form=ev.target, email=form.email.value, code=form.code.value;
  if(!email||!code) return;
  const el=form.querySelector('.msg');
  el.textContent='Verifying...'; el.className='msg';
  try {
    const r=await fetch('/v1/auth/otp/verify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,code})});
    const d=await r.json();
    if(r.ok){el.textContent='Logged in! Session: '+d.token?.slice(0,20)+'...';el.className='msg ok';}
    else {el.textContent=d.error?.message||'Verification failed';el.className='msg err';}
  } catch(e) {el.textContent='Network error';el.className='msg err';}
}

// ── Init on load ──
document.addEventListener('DOMContentLoaded', () => {
  initCombobox();
  initTable();
  loadModels();
});
`;

const HTML_FOOT = `<footer><p>Router &mdash; AI Model Gateway &middot; OpenAI-compatible API</p></footer><script>${JS}</script></body></html>`;

function renderPage(models: Record<string, unknown>) {
  const modelCount = Object.keys(models).length;

  return `${HTML_HEAD}
<header>
  <h1>Router</h1>
  <span>AI Model Gateway · ${modelCount} models · OpenAI-compatible</span>
</header>

<div class="container">
  <!-- Playground -->
  <section>
    <h2>Playground</h2>
    <div class="playground">
      <div class="card">
        <div class="form-group"><label>API Key</label><input id="api-key" type="password" placeholder="zb_... or your API key"></div>
        <div class="form-group">
          <label>Model</label>
          <div class="combobox">
            <input type="text" id="model-search" placeholder="Search models..." autocomplete="off">
            <input type="hidden" id="model-hidden" value="">
            <div class="combobox-dropdown" id="combo-dropdown"></div>
          </div>
        </div>
        <div class="form-group"><label>Message</label><textarea id="chat-msg" placeholder="Hello, who are you?"></textarea></div>
        <div class="row">
          <label class="checkbox-label"><input type="checkbox" id="stream-toggle"> Stream response</label>
          <button onclick="sendChat()">Send</button>
        </div>
        <div id="chat-response" class="response-box" style="display:none"></div>
      </div>
      <div class="card" style="font-size:13px;color:var(--text-dim)">
        <p style="margin-bottom:12px"><strong style="color:var(--text)">Quick Start</strong></p>
        <p>1. Create an API key below (OTP login)</p>
        <p>2. Paste it in the API Key field</p>
        <p>3. Search or pick a model</p>
        <p>4. Type a message and Send</p>
        <p style="margin-top:12px;padding:10px;background:var(--bg);border-radius:var(--radius);font-family:monospace;font-size:12px;word-break:break-all">
          curl -X POST https://router.zmail.bot/v1/chat/completions \\<br>
          &nbsp;&nbsp;-H "Authorization: Bearer YOUR_KEY" \\<br>
          &nbsp;&nbsp;-H "Content-Type: application/json" \\<br>
          &nbsp;&nbsp;-d '{"model":"deepseek-v4-pro","messages":[{"role":"user","content":"hello"}]}'
        </p>
      </div>
    </div>
  </section>

  <!-- Models -->
  <section>
    <h2>Models</h2>
    <div class="table-controls">
      <input type="text" id="table-search" placeholder="Search models by name or provider...">
      <span class="page-info" id="page-info"></span>
      <select id="page-size-sel">
        <option value="25">25/page</option>
        <option value="50" selected>50/page</option>
        <option value="100">100/page</option>
       </select>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Model</th><th>Provider</th><th>Context</th><th>Pricing (in/out per 1M)</th><th>Features</th></tr></thead>
        <tbody id="table-body"></tbody>
      </table>
    </div>
    <div class="pagination" id="pagination"></div>
  </section>

  <!-- Auth -->
  <section>
    <h2>Get an API Key</h2>
    <div class="auth-grid">
      <div class="card">
        <div class="tabs">
          <span class="tab active" onclick="switchTab(this,'login')">Sign In</span>
          <span class="tab" onclick="switchTab(this,'register')">Register</span>
        </div>
        <div id="tab-login">
          <form onsubmit="sendOtp(event)">
            <div class="form-group"><label>Email</label><input name="email" type="email" placeholder="you@example.com" required></div>
            <div class="form-group otp-group" style="display:none"><label>OTP Code</label><input name="code" type="text" placeholder="6-digit code" maxlength="6"></div>
            <button type="submit">Send Code</button>
            <div class="msg"></div>
          </form>
          <div style="margin-top:14px;font-size:12px;color:var(--text-dim)">After receiving the code, press "Send Code" again with the code filled in.</div>
        </div>
        <div id="tab-register" style="display:none">
          <form onsubmit="verifyOtp(event)">
            <div class="form-group"><label>Email</label><input name="email" type="email" placeholder="you@example.com" required></div>
            <div class="form-group otp-group" style="display:block"><label>OTP Code</label><input name="code" type="text" placeholder="6-digit code" maxlength="6" required></div>
            <button type="submit">Register &amp; Sign In</button>
            <div class="msg"></div>
          </form>
        </div>
      </div>
      <div class="card" style="font-size:13px;color:var(--text-dim)">
        <p><strong style="color:var(--text)">API Key Usage</strong></p>
        <p style="margin-top:8px">Use your API key in the Authorization header:</p>
        <p style="margin-top:4px;padding:8px;background:var(--bg);border-radius:var(--radius);font-family:monospace;font-size:12px">Authorization: Bearer zb_abcdef...</p>
        <p style="margin-top:12px">Manage keys, check balance, and view logs at:</p>
        <p style="margin-top:4px"><a href="/v1/me" style="color:var(--accent)">GET /v1/me</a> · <a href="/v1/apikeys" style="color:var(--accent)">GET /v1/apikeys</a> · <a href="/v1/logs" style="color:var(--accent)">GET /v1/logs</a></p>
        <p style="margin-top:12px">Rate limit: 1,000 calls/day per API key.</p>
      </div>
    </div>
  </section>
</div>

<script>ALL_MODELS = {}; modelIds = [];</script>
${HTML_FOOT}`;
}

homeRoutes.get('/', (c) => {
  const models = getModelRegistry();
  const html = renderPage(models);
  return c.html(html);
});
