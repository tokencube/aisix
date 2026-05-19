import { Hono } from 'hono';
import { config } from '../config.js';

export const adminPageRoutes = new Hono();

function renderAdminPage(): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Admin — ZeroRouter</title><style>
:root {
  --bg:#0a0a0b; --surface:#131316; --border:#222226;
  --text:#e4e4e7; --text-dim:#8f8f93; --text-faint:#5c5c61;
  --accent:#fafafa; --accent-hover:#fff;
  --green:#22c55e; --red:#ef4444; --amber:#f59e0b;
  --radius:6px;
}
* { box-sizing:border-box; margin:0; padding:0; }
body { font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif; background:var(--bg); color:var(--text); line-height:1.5; -webkit-font-smoothing:antialiased; }
.container { max-width:1200px; margin:0 auto; padding:24px; }

.login-box { max-width:400px; margin:80px auto; background:var(--surface); border:1px solid var(--border); border-radius:8px; padding:32px; }
.login-box h1 { font-size:20px; margin-bottom:24px; text-align:center; }
.login-box input { width:100%; padding:10px 12px; background:var(--bg); color:var(--text); border:1px solid var(--border); border-radius:var(--radius); font-size:14px; margin-bottom:12px; }
.login-box input:focus { border-color:var(--accent); outline:none; }
.login-box button { width:100%; padding:10px; background:var(--accent); color:var(--bg); border:none; border-radius:var(--radius); font-size:14px; font-weight:600; cursor:pointer; }
.login-box button:hover { background:var(--accent-hover); }
.login-box .err { color:var(--red); font-size:13px; margin-top:8px; text-align:center; }

.dashboard { display:none; }
.dashboard.visible { display:block; }

header { display:flex; align-items:center; justify-content:space-between; padding-bottom:20px; border-bottom:1px solid var(--border); margin-bottom:24px; }
header h1 { font-size:18px; font-weight:600; }
header .signout { padding:6px 14px; font-size:12px; background:none; border:1px solid var(--border); border-radius:var(--radius); color:var(--text-dim); cursor:pointer; }
header .signout:hover { background:var(--surface); color:var(--text); }

.tabs { display:flex; gap:0; margin-bottom:24px; border-bottom:1px solid var(--border); }
.tab { padding:8px 18px; font-size:13px; font-weight:500; color:var(--text-dim); cursor:pointer; border-bottom:2px solid transparent; transition:all 0.15s; background:none; border-top:none; border-left:none; border-right:none; }
.tab:hover { color:var(--text); }
.tab.active { color:var(--text); border-bottom-color:var(--accent); }
.tab-panel { display:none; }
.tab-panel.active { display:block; }

.stats-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:12px; margin-bottom:24px; }
@media (max-width:768px) { .stats-grid { grid-template-columns:repeat(2,1fr); } }
.stat-card { background:var(--surface); border:1px solid var(--border); border-radius:var(--radius); padding:16px; }
.stat-card .stat-value { font-size:22px; font-weight:700; }
.stat-card .stat-label { font-size:11px; color:var(--text-faint); margin-top:2px; text-transform:uppercase; letter-spacing:0.4px; }

.table-wrap { overflow-x:auto; background:var(--surface); border:1px solid var(--border); border-radius:var(--radius); }
table { width:100%; border-collapse:collapse; }
th,td { text-align:left; padding:9px 14px; border-bottom:1px solid var(--border); font-size:13px; }
th { color:var(--text-dim); font-weight:500; font-size:11px; text-transform:uppercase; letter-spacing:0.4px; }
tr:last-child td { border-bottom:0; }
tr:hover td { background:rgba(255,255,255,0.02); }

.badge { display:inline-block; padding:2px 8px; border-radius:3px; font-size:11px; font-weight:500; }
.badge-active { background:#064e3b20; color:var(--green); }
.badge-pending { background:#78350f20; color:var(--amber); }
.badge-disabled { background:#7f1d1d20; color:var(--red); }

.btn-sm { padding:5px 12px; font-size:11px; font-weight:500; border-radius:4px; cursor:pointer; border:1px solid var(--border); transition:all 0.15s; }
.btn-activate { background:var(--green); color:#fff; border-color:var(--green); }
.btn-activate:hover { opacity:0.85; }
.btn-reject { background:none; color:var(--red); border-color:var(--red); }
.btn-reject:hover { background:var(--red); color:#fff; }
.btn-toggle { padding:4px 10px; font-size:11px; border-radius:4px; cursor:pointer; }
.btn-enable { background:var(--green); color:#fff; border:1px solid var(--green); }
.btn-enable:hover { opacity:0.85; }
.btn-disable { background:none; color:var(--amber); border:1px solid var(--amber); }
.btn-disable:hover { background:var(--amber); color:#fff; }

.msg { font-size:12px; padding:8px 12px; border-radius:var(--radius); margin-bottom:12px; display:none; }
.msg.ok { display:block; background:#064e3b20; color:var(--green); border:1px solid #064e3b40; }
.msg.err { display:block; background:#7f1d1d20; color:var(--red); border:1px solid #7f1d1d40; }

.health-grid { display:grid; grid-template-columns:repeat(2,1fr); gap:12px; }
@media (max-width:768px) { .health-grid { grid-template-columns:1fr; } }
.health-card { background:var(--surface); border:1px solid var(--border); border-radius:var(--radius); padding:16px; display:flex; align-items:center; gap:12px; }
.health-card .dot { width:10px; height:10px; border-radius:50%; flex-shrink:0; }
.health-card .dot.ok { background:var(--green); }
.health-card .dot.err { background:var(--red); }
.health-card .info { flex:1; }
.health-card .info .name { font-weight:600; font-size:13px; }
.health-card .info .detail { font-size:11px; color:var(--text-dim); }
.empty { text-align:center; padding:32px 16px; color:var(--text-faint); font-size:13px; }
</style></head><body>
<div class="login-box" id="login-box">
  <h1>Admin Login</h1>
  <form onsubmit="adminLogin(event)">
    <input type="email" id="login-email" placeholder="admin email" required>
    <input type="password" id="login-password" placeholder="password" required>
    <button type="submit">Sign In</button>
    <div class="err" id="login-err"></div>
  </form>
</div>

<div class="dashboard" id="dashboard">
  <div class="container">
    <header>
      <h1>ZeroRouter Admin</h1>
      <button class="signout" onclick="adminSignOut()">Sign Out</button>
    </header>

    <div class="tabs">
      <button class="tab active" onclick="switchTab('overview')">Overview</button>
      <button class="tab" onclick="switchTab('users')">Users</button>
      <button class="tab" onclick="switchTab('logs')">Logs</button>
      <button class="tab" onclick="switchTab('models')">Models</button>
      <button class="tab" onclick="switchTab('providers')">Providers</button>
      <button class="tab" onclick="switchTab('vouchers')">Vouchers</button>
      <button class="tab" onclick="switchTab('recharge')">Recharge</button>
      <button class="tab" onclick="switchTab('health')">Health</button>
    </div>

    <div class="msg" id="msg"></div>

    <div class="tab-panel active" id="tab-overview">
      <div class="stats-grid" id="stats-grid">
        <div class="stat-card"><div class="stat-value" id="stat-users">-</div><div class="stat-label">Total Users</div></div>
        <div class="stat-card"><div class="stat-value" id="stat-active">-</div><div class="stat-label">Active</div></div>
        <div class="stat-card"><div class="stat-value" id="stat-pending">-</div><div class="stat-label">Pending</div></div>
        <div class="stat-card"><div class="stat-value" id="stat-calls">-</div><div class="stat-label">Calls (24h)</div></div>
      </div>
    </div>

    <div class="tab-panel" id="tab-users">
      <div style="display:flex;gap:8px;margin-bottom:12px;">
        <button class="btn-sm" style="background:var(--surface);color:var(--text);border-color:var(--border)" onclick="loadUsers('pending')">Pending</button>
        <button class="btn-sm" style="background:var(--surface);color:var(--text);border-color:var(--border)" onclick="loadUsers('all')">All Users</button>
      </div>
      <div id="user-edit-modal" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:100;justify-content:center;align-items:center;">
        <div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:24px;min-width:360px;">
          <h3 style="margin-bottom:16px;">Edit User</h3>
          <input id="edit-agent-id" type="hidden">
          <label style="font-size:11px;color:var(--text-dim)">Display Name</label>
          <input id="edit-display-name" style="width:100%;margin-bottom:10px;">
          <label style="font-size:11px;color:var(--text-dim)">Email</label>
          <input id="edit-email" style="width:100%;margin-bottom:16px;">
          <div style="display:flex;gap:8px;justify-content:flex-end;">
            <button class="btn-sm btn-reject" onclick="document.getElementById('user-edit-modal').style.display='none'">Cancel</button>
            <button class="btn-sm btn-activate" onclick="saveUser()">Save</button>
          </div>
        </div>
      </div>
      <div class="table-wrap">
        <table><thead><tr><th>Email</th><th>Name</th><th>Agent ID</th><th>Status</th><th>Balance</th><th>Actions</th></tr></thead>
        <tbody id="users-body"><tr><td colspan="6" class="empty">Loading...</td></tr></tbody></table>
      </div>
    </div>

    <div class="tab-panel" id="tab-models">
      <div style="display:flex;gap:8px;margin-bottom:12px;">
        <button class="btn-sm btn-activate" onclick="showAddModel()">+ Add Custom</button>
      </div>
      <div id="model-add-modal" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:100;justify-content:center;align-items:center;">
        <div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:24px;min-width:420px;max-height:90vh;overflow-y:auto;">
          <h3 style="margin-bottom:16px;">Add / Edit Custom Model</h3>
          <label style="font-size:11px;color:var(--text-dim)">Model ID *</label>
          <input id="new-model-id" placeholder="e.g. my-custom-model" style="width:100%;margin-bottom:8px;">
          <label style="font-size:11px;color:var(--text-dim)">Provider *</label>
          <input id="new-model-provider" placeholder="e.g. cf-aigw" style="width:100%;margin-bottom:8px;">
          <label style="font-size:11px;color:var(--text-dim)">Upstream Model ID</label>
          <input id="new-model-upstream" placeholder="e.g. deepseek/deepseek-v4-pro" style="width:100%;margin-bottom:8px;">
          <label style="font-size:11px;color:var(--text-dim)">Display Name</label>
          <input id="new-model-display" placeholder="e.g. My Custom Model" style="width:100%;margin-bottom:8px;">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div><label style="font-size:11px;color:var(--text-dim)">Input $/token</label><input id="new-model-icost" type="number" step="0.00000001" placeholder="0" style="width:100%"></div>
            <div><label style="font-size:11px;color:var(--text-dim)">Output $/token</label><input id="new-model-ocost" type="number" step="0.00000001" placeholder="0" style="width:100%"></div>
            <div><label style="font-size:11px;color:var(--text-dim)">Max Input Tokens</label><input id="new-model-maxin" type="number" placeholder="4096" style="width:100%"></div>
            <div><label style="font-size:11px;color:var(--text-dim)">Max Output Tokens</label><input id="new-model-maxout" type="number" placeholder="4096" style="width:100%"></div>
          </div>
          <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">
            <button class="btn-sm btn-reject" onclick="document.getElementById('model-add-modal').style.display='none'">Cancel</button>
            <button class="btn-sm btn-activate" onclick="addCustomModel()">Save</button>
          </div>
        </div>
      </div>
      <div id="model-rename-modal" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:100;justify-content:center;align-items:center;">
        <div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:24px;min-width:360px;">
          <h3 style="margin-bottom:16px;">Rename Model</h3>
          <input id="rename-old-id" type="hidden">
          <label style="font-size:11px;color:var(--text-dim)">New Model ID *</label>
          <input id="rename-new-id" placeholder="e.g. my-model-v2" style="width:100%;margin-bottom:8px;">
          <label style="font-size:11px;color:var(--text-dim)">New Display Name</label>
          <input id="rename-display" placeholder="e.g. My Model V2" style="width:100%;margin-bottom:16px;">
          <div style="display:flex;gap:8px;justify-content:flex-end;">
            <button class="btn-sm btn-reject" onclick="document.getElementById('model-rename-modal').style.display='none'">Cancel</button>
            <button class="btn-sm btn-activate" onclick="renameModel()">Rename</button>
          </div>
        </div>
      </div>
      <div class="table-wrap">
        <table><thead><tr><th>Model</th><th>Provider</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody id="models-body"><tr><td colspan="4" class="empty">Loading...</td></tr></tbody></table>
      </div>
    </div>

    <div class="tab-panel" id="tab-providers">
      <div class="table-wrap">
        <table><thead><tr><th>Provider</th><th>Status</th><th>Last Error</th><th>Action</th></tr></thead>
        <tbody id="providers-body"><tr><td colspan="4" class="empty">Loading...</td></tr></tbody></table>
      </div>
    </div>

    <div class="tab-panel" id="tab-logs">
      <div class="stats-grid" id="log-totals" style="margin-bottom:16px;"></div>
      <h3 style="margin-bottom:8px;font-size:14px;">By Model (7 days)</h3>
      <div class="table-wrap" style="margin-bottom:16px;">
        <table><thead><tr><th>Model</th><th>Calls</th><th>Success</th><th>Errors</th><th>Avg Latency</th><th>Cost</th></tr></thead>
        <tbody id="logs-by-model"><tr><td colspan="6" class="empty">Loading...</td></tr></tbody></table>
      </div>
      <h3 style="margin-bottom:8px;font-size:14px;">Top Errors (7 days)</h3>
      <div class="table-wrap">
        <table><thead><tr><th>Model</th><th>Error</th><th>Count</th></tr></thead>
        <tbody id="logs-errors"><tr><td colspan="3" class="empty">Loading...</td></tr></tbody></table>
      </div>
    </div>

    <div class="tab-panel" id="tab-vouchers">
      <div style="display:flex;gap:8px;margin-bottom:12px;">
        <button class="btn-sm btn-activate" onclick="showGenerateVoucher()">+ Generate Voucher</button>
      </div>
      <div id="voucher-modal" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:100;justify-content:center;align-items:center;">
        <div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:24px;min-width:360px;">
          <h3 style="margin-bottom:16px;">Generate Voucher(s)</h3>
          <label style="font-size:11px;color:var(--text-dim)">Amount (cents)</label>
          <input id="vc-amount" type="number" value="1000" style="width:100%;margin-bottom:8px;">
          <label style="font-size:11px;color:var(--text-dim)">Count</label>
          <input id="vc-count" type="number" value="1" min="1" max="100" style="width:100%;margin-bottom:8px;">
          <label style="font-size:11px;color:var(--text-dim)">Max Uses (empty = unlimited)</label>
          <input id="vc-maxuses" type="number" placeholder="unlimited" style="width:100%;margin-bottom:8px;">
          <label style="font-size:11px;color:var(--text-dim)">Expires At (ISO date, optional)</label>
          <input id="vc-expires" type="text" placeholder="e.g. 2026-06-01" style="width:100%;margin-bottom:16px;">
          <div style="display:flex;gap:8px;justify-content:flex-end;">
            <button class="btn-sm btn-reject" onclick="document.getElementById('voucher-modal').style.display='none'">Cancel</button>
            <button class="btn-sm btn-activate" onclick="generateVouchers()">Generate</button>
          </div>
        </div>
      </div>
      <div class="table-wrap">
        <table><thead><tr><th>Code</th><th>Amount</th><th>Used</th><th>Max Uses</th><th>Expires</th><th>Created</th></tr></thead>
        <tbody id="vouchers-body"><tr><td colspan="6" class="empty">Loading...</td></tr></tbody></table>
      </div>
    </div>

    <div class="tab-panel" id="tab-recharge">
      <div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:24px;max-width:480px;">
        <h3 style="margin-bottom:16px;">Manual Recharge</h3>
        <label style="font-size:11px;color:var(--text-dim)">User (Agent ID or Email)</label>
        <input id="rc-agent" placeholder="u_xxxxx or user@example.com" style="width:100%;margin-bottom:8px;">
        <label style="font-size:11px;color:var(--text-dim)">Amount (cents) — e.g. 1000 = $10.00</label>
        <input id="rc-amount" type="number" min="1" placeholder="1000" style="width:100%;margin-bottom:8px;">
        <label style="font-size:11px;color:var(--text-dim)">Note</label>
        <input id="rc-note" placeholder="optional note" style="width:100%;margin-bottom:16px;">
        <button class="btn-sm btn-activate" onclick="doRecharge()">Recharge</button>
      </div>
      <div id="recharge-result" style="margin-top:12px;font-size:13px;"></div>
    </div>

    <div class="tab-panel" id="tab-health">
      <div class="health-grid" id="health-grid">
        <div class="health-card"><div class="dot" id="dot-db"></div><div class="info"><div class="name">ParadeDB</div><div class="detail" id="detail-db">-</div></div></div>
        <div class="health-card"><div class="dot" id="dot-redis"></div><div class="info"><div class="name">Redis</div><div class="detail" id="detail-redis">-</div></div></div>
      </div>
    </div>
  </div>
</div>

<script>
var SESSION = '';

function getToken() {
  return SESSION || localStorage.getItem('router-admin-session') || '';
}

function setToken(t) {
  SESSION = t;
  localStorage.setItem('router-admin-session', t);
}

function showMsg(text, cls) {
  var m = document.getElementById('msg');
  m.textContent = text; m.className = 'msg ' + cls;
  setTimeout(function() { m.className = 'msg'; }, 4000);
}

function switchTab(name) {
  document.querySelectorAll('.tab').forEach(function(t) { t.classList.remove('active'); });
  document.querySelectorAll('.tab-panel').forEach(function(p) { p.classList.remove('active'); });
  var tabs = document.querySelectorAll('.tab');
  for (var i=0; i<tabs.length; i++) {
    if (tabs[i].textContent.toLowerCase().indexOf(name) >= 0) tabs[i].classList.add('active');
  }
  var panel = document.getElementById('tab-'+name);
  if (panel) panel.classList.add('active');
  if (name === 'overview') loadStats();
  if (name === 'users') loadUsers('pending');
  if (name === 'logs') loadLogStats();
  if (name === 'models') loadModels();
  if (name === 'providers') loadProviders();
  if (name === 'vouchers') loadVouchers();
  if (name === 'health') loadHealth();
}

// ── Login ──
async function adminLogin(ev) {
  ev.preventDefault();
  var email = document.getElementById('login-email').value;
  var password = document.getElementById('login-password').value;
  var err = document.getElementById('login-err');
  err.textContent = '';

  try {
    var r = await fetch('/v1/auth/admin/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, password: password })
    });
    var d = await r.json();
    if (r.ok && d.data && d.data.token) {
      setToken(d.data.token);
      document.getElementById('login-box').style.display = 'none';
      document.getElementById('dashboard').classList.add('visible');
      loadStats();
    } else {
      err.textContent = d.error?.message || 'Login failed';
    }
  } catch(e) { err.textContent = 'Network error'; }
}

function adminSignOut() {
  setToken('');
  document.getElementById('login-box').style.display = '';
  document.getElementById('dashboard').classList.remove('visible');
}

// ── API helpers ──
async function api(path, opts) {
  opts = opts || {};
  opts.headers = opts.headers || {};
  opts.headers['Authorization'] = 'Bearer ' + getToken();
  return fetch(path, opts);
}

// ── Stats ──
async function loadStats() {
  try {
    var r = await api('/v1/admin/stats');
    var d = await r.json();
    if (d.data) {
      document.getElementById('stat-users').textContent = d.data.users.total || 0;
      document.getElementById('stat-active').textContent = d.data.users.active || 0;
      document.getElementById('stat-pending').textContent = d.data.users.pending || 0;
      document.getElementById('stat-calls').textContent = (d.data.calls_24h.total_24h || 0).toLocaleString();
    }
  } catch(e) {}
}

// ── Users ──
var usersMode = 'pending';
async function loadUsers(mode) {
  usersMode = mode || usersMode;
  var body = document.getElementById('users-body');
  try {
    var endpoint = usersMode === 'all' ? '/v1/admin/users/all' : '/v1/admin/users/pending';
    var r = await api(endpoint);
    var d = await r.json();
    var rows = d.data || [];
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="6" class="empty">No users found.</td></tr>';
      return;
    }
    body.innerHTML = rows.map(function(u) {
      var statusHtml = '';
      if (u.banned) statusHtml = '<span class="badge badge-disabled">Banned</span>';
      else if (!u.activated) statusHtml = '<span class="badge badge-pending">Pending</span>';
      else statusHtml = '<span class="badge badge-active">Active</span>';
      var actions = '';
      if (!u.activated) {
        actions += '<button class="btn-sm btn-activate" onclick="activateUser(\\''+u.agent_id+'\\')">Activate</button> ';
        actions += '<button class="btn-sm btn-reject" onclick="rejectUser(\\''+u.agent_id+'\\')">Reject</button> ';
      }
      if (u.banned) {
        actions += '<button class="btn-sm btn-activate" onclick="unbanUser(\\''+u.agent_id+'\\')">Unban</button> ';
      } else {
        actions += '<button class="btn-sm btn-reject" onclick="banUser(\\''+u.agent_id+'\\')">Ban</button> ';
      }
      actions += '<button class="btn-sm" style="color:var(--text-dim);border-color:var(--border)" onclick="editUser(\\''+u.agent_id+'\\',\\''+(u.display_name||'')+'\\',\\''+(u.email||'')+'\\')">Edit</button>';
      return '<tr>'
        + '<td>' + u.email + '</td>'
        + '<td>' + (u.display_name || '-') + '</td>'
        + '<td style="font-family:monospace;font-size:11px">' + u.agent_id + '</td>'
        + '<td>' + statusHtml + '</td>'
        + '<td>$' + (parseInt(u.balance_cents || 0) / 100).toFixed(2) + '</td>'
        + '<td>' + actions + '</td>'
        + '</tr>';
    }).join('');
  } catch(e) { body.innerHTML = '<tr><td colspan="6" class="empty">Failed to load.</td></tr>'; }
}

async function activateUser(id) {
  try {
    var r = await api('/v1/admin/users/activate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent_ids: [id] })
    });
    var d = await r.json();
    if (r.ok) { showMsg('User activated', 'ok'); loadUsers(usersMode); loadStats(); }
    else { showMsg(d.error?.message || 'Failed', 'err'); }
  } catch(e) { showMsg('Network error', 'err'); }
}

async function rejectUser(id) {
  if (!confirm('Delete this user?')) return;
  try {
    var r = await api('/v1/admin/users/reject', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent_ids: [id] })
    });
    var d = await r.json();
    if (r.ok) { showMsg('User rejected', 'ok'); loadUsers(usersMode); loadStats(); }
    else { showMsg(d.error?.message || 'Failed', 'err'); }
  } catch(e) { showMsg('Network error', 'err'); }
}

async function banUser(id) {
  if (!confirm('Ban this user? They will not be able to make API calls.')) return;
  try {
    var r = await api('/v1/admin/users/ban', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent_ids: [id] })
    });
    var d = await r.json();
    if (r.ok) { showMsg('User banned', 'ok'); loadUsers(usersMode); }
    else { showMsg(d.error?.message || 'Failed', 'err'); }
  } catch(e) { showMsg('Network error', 'err'); }
}

async function unbanUser(id) {
  try {
    var r = await api('/v1/admin/users/unban', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent_ids: [id] })
    });
    var d = await r.json();
    if (r.ok) { showMsg('User unbanned', 'ok'); loadUsers(usersMode); }
    else { showMsg(d.error?.message || 'Failed', 'err'); }
  } catch(e) { showMsg('Network error', 'err'); }
}

function editUser(id, name, email) {
  document.getElementById('edit-agent-id').value = id;
  document.getElementById('edit-display-name').value = name;
  document.getElementById('edit-email').value = email;
  document.getElementById('user-edit-modal').style.display = 'flex';
}

async function saveUser() {
  var id = document.getElementById('edit-agent-id').value;
  var name = document.getElementById('edit-display-name').value.trim();
  var email = document.getElementById('edit-email').value.trim();
  var body = {};
  if (name) body.display_name = name;
  if (email) body.email = email;
  try {
    var r = await api('/v1/admin/users/' + id, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    var d = await r.json();
    if (r.ok) {
      document.getElementById('user-edit-modal').style.display = 'none';
      showMsg('User updated', 'ok');
      loadUsers(usersMode);
    } else { showMsg(d.error?.message || 'Failed', 'err'); }
  } catch(e) { showMsg('Network error', 'err'); }
}

// ── Models ──
var allModels = {};
async function loadModels() {
  var body = document.getElementById('models-body');
  try {
    var r = await fetch('/v1/models');
    var d = await r.json();
    var disabledR = await api('/v1/admin/models/disabled');
    var disabledD = await disabledR.json();
    var disabledModels = {};
    (disabledD.data?.models || []).forEach(function(m) { disabledModels[m] = true; });

    var rows = d.data || [];
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="4" class="empty">No models loaded.</td></tr>';
      return;
    }
    allModels = {};
    body.innerHTML = rows.map(function(m) {
      allModels[m.id] = m;
      var isDisabled = disabledModels[m.id];
      return '<tr>'
        + '<td style="font-weight:500">' + m.id + '</td>'
        + '<td>' + (m.owned_by || '-') + '</td>'
        + '<td><span class="badge ' + (isDisabled ? 'badge-disabled' : 'badge-active') + '">' + (isDisabled ? 'Disabled' : 'Active') + '</span></td>'
        + '<td>'
        + '<button class="btn-toggle ' + (isDisabled ? 'btn-enable' : 'btn-disable') + '" onclick="toggleModel(\\''+m.id+'\\', ' + isDisabled + ')">' + (isDisabled ? 'Enable' : 'Disable') + '</button> '
        + '<button class="btn-sm" style="color:var(--text-dim);border-color:var(--border);font-size:10px;" onclick="showRenameModel(\\''+m.id+'\\')">Rename</button>'
        + '</td>'
        + '</tr>';
    }).join('');
  } catch(e) { body.innerHTML = '<tr><td colspan="4" class="empty">Failed to load.</td></tr>'; }
}

async function toggleModel(id, currentlyDisabled) {
  var endpoint = currentlyDisabled ? '/v1/admin/models/enable' : '/v1/admin/models/disable';
  try {
    var r = await api(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ models: [id] })
    });
    var d = await r.json();
    if (r.ok) { showMsg('Model ' + (currentlyDisabled ? 'enabled' : 'disabled'), 'ok'); loadModels(); }
    else { showMsg(d.error?.message || 'Failed', 'err'); }
  } catch(e) { showMsg('Network error', 'err'); }
}

function showAddModel() {
  document.getElementById('new-model-id').value = '';
  document.getElementById('new-model-provider').value = 'cf-aigw';
  document.getElementById('new-model-upstream').value = '';
  document.getElementById('new-model-display').value = '';
  document.getElementById('new-model-icost').value = '';
  document.getElementById('new-model-ocost').value = '';
  document.getElementById('new-model-maxin').value = '';
  document.getElementById('new-model-maxout').value = '';
  document.getElementById('model-add-modal').style.display = 'flex';
}

async function addCustomModel() {
  var id = document.getElementById('new-model-id').value.trim();
  var provider = document.getElementById('new-model-provider').value.trim();
  if (!id || !provider) { showMsg('Model ID and Provider are required', 'err'); return; }
  var body = { id: id, provider: provider };
  var upstream = document.getElementById('new-model-upstream').value.trim();
  var display = document.getElementById('new-model-display').value.trim();
  var icost = document.getElementById('new-model-icost').value;
  var ocost = document.getElementById('new-model-ocost').value;
  var maxin = document.getElementById('new-model-maxin').value;
  var maxout = document.getElementById('new-model-maxout').value;
  if (upstream) body.upstream_model_id = upstream;
  if (display) body.display_name = display;
  if (icost) body.input_cost_per_token = parseFloat(icost);
  if (ocost) body.output_cost_per_token = parseFloat(ocost);
  if (maxin) body.max_input_tokens = parseInt(maxin);
  if (maxout) body.max_output_tokens = parseInt(maxout);
  try {
    var r = await api('/v1/admin/models/custom', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    var d = await r.json();
    if (r.ok) {
      document.getElementById('model-add-modal').style.display = 'none';
      showMsg('Model added: ' + id, 'ok');
      loadModels();
    } else { showMsg(d.error?.message || 'Failed', 'err'); }
  } catch(e) { showMsg('Network error', 'err'); }
}

function showRenameModel(id) {
  document.getElementById('rename-old-id').value = id;
  document.getElementById('rename-new-id').value = '';
  document.getElementById('rename-display').value = '';
  document.getElementById('model-rename-modal').style.display = 'flex';
}

async function renameModel() {
  var oldId = document.getElementById('rename-old-id').value;
  var newId = document.getElementById('rename-new-id').value.trim();
  if (!newId) { showMsg('New model ID is required', 'err'); return; }
  var body = { old_id: oldId, new_id: newId };
  var display = document.getElementById('rename-display').value.trim();
  if (display) body.display_name = display;
  try {
    var r = await api('/v1/admin/models/rename', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    var d = await r.json();
    if (r.ok) {
      document.getElementById('model-rename-modal').style.display = 'none';
      showMsg('Model renamed: ' + oldId + ' → ' + newId, 'ok');
      loadModels();
    } else { showMsg(d.error?.message || 'Failed', 'err'); }
  } catch(e) { showMsg('Network error', 'err'); }
}

// ── Providers ──
async function loadProviders() {
  var body = document.getElementById('providers-body');
  try {
    var [pr, dr] = await Promise.all([
      api('/v1/admin/providers'),
      api('/v1/admin/models/disabled')
    ]);
    var pd = await pr.json();
    var dd = await dr.json();
    var disabledProviders = {};
    (dd.data?.providers || []).forEach(function(p) { disabledProviders[p] = true; });

    var rows = pd.data || [];
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="4" class="empty">No provider data.</td></tr>';
      return;
    }
    body.innerHTML = rows.map(function(p) {
      var isDisabled = disabledProviders[p.provider] || !p.enabled;
      return '<tr>'
        + '<td style="font-weight:500">' + p.provider + '</td>'
        + '<td><span class="badge ' + (isDisabled ? 'badge-disabled' : 'badge-active') + '">' + (isDisabled ? 'Disabled' : 'Active') + '</span></td>'
        + '<td style="font-size:11px;color:var(--text-dim)">' + (p.last_error || '-') + '</td>'
        + '<td><button class="btn-toggle ' + (isDisabled ? 'btn-enable' : 'btn-disable') + '" onclick="toggleProvider(\\''+p.provider+'\\', ' + isDisabled + ')">' + (isDisabled ? 'Enable' : 'Disable') + '</button></td>'
        + '</tr>';
    }).join('');
  } catch(e) { body.innerHTML = '<tr><td colspan="4" class="empty">Failed to load.</td></tr>'; }
}

async function toggleProvider(name, currentlyDisabled) {
  var endpoint = currentlyDisabled ? '/v1/admin/providers/enable' : '/v1/admin/providers/disable';
  try {
    var r = await api(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ providers: [name] })
    });
    var d = await r.json();
    if (r.ok) { showMsg('Provider ' + (currentlyDisabled ? 'enabled' : 'disabled'), 'ok'); loadProviders(); }
    else { showMsg(d.error?.message || 'Failed', 'err'); }
  } catch(e) { showMsg('Network error', 'err'); }
}

// ── Logs ──
async function loadLogStats() {
  try {
    var r = await api('/v1/admin/logs/stats');
    var d = await r.json();
    var data = d.data;
    if (!data) return;

    // Totals
    var totals = data.totals || {};
    var grid = document.getElementById('log-totals');
    grid.innerHTML = '<div class="stat-card"><div class="stat-value">'+(totals.total_calls||0).toLocaleString()+'</div><div class="stat-label">Calls (7d)</div></div>'
      + '<div class="stat-card"><div class="stat-value">'+(totals.unique_users||0)+'</div><div class="stat-label">Unique Users</div></div>'
      + '<div class="stat-card"><div class="stat-value">'+(totals.unique_models||0)+'</div><div class="stat-label">Unique Models</div></div>'
      + '<div class="stat-card"><div class="stat-value">$'+(Number(totals.total_cost_usd||0).toFixed(4))+'</div><div class="stat-label">Total Cost (7d)</div></div>';

    // By model
    var bmBody = document.getElementById('logs-by-model');
    var bmRows = data.by_model || [];
    if (!bmRows.length) {
      bmBody.innerHTML = '<tr><td colspan="6" class="empty">No data</td></tr>';
    } else {
      bmBody.innerHTML = bmRows.map(function(r) {
        return '<tr>'
          + '<td style="font-weight:500">'+r.model+'</td>'
          + '<td>'+r.calls.toLocaleString()+'</td>'
          + '<td>'+r.success.toLocaleString()+'</td>'
          + '<td><span style="color:'+(r.errors>0?'var(--red)':'var(--green)')+'">'+r.errors+'</span></td>'
          + '<td>'+Number(r.avg_latency_ms||0)+'ms</td>'
          + '<td>$'+Number(r.total_cost_usd||0).toFixed(6)+'</td>'
          + '</tr>';
      }).join('');
    }

    // Top errors
    var errBody = document.getElementById('logs-errors');
    var errRows = data.top_errors || [];
    if (!errRows.length) {
      errBody.innerHTML = '<tr><td colspan="3" class="empty">No errors</td></tr>';
    } else {
      errBody.innerHTML = errRows.map(function(r) {
        return '<tr>'
          + '<td>'+r.model+'</td>'
          + '<td style="font-size:11px;color:var(--red)">'+(r.error_message||'').substring(0,120)+'</td>'
          + '<td>'+r.count+'</td>'
          + '</tr>';
      }).join('');
    }
  } catch(e) { console.error('loadLogStats', e); }
}

// ── Vouchers ──
async function loadVouchers() {
  var body = document.getElementById('vouchers-body');
  try {
    var r = await api('/v1/admin/vouchers');
    var d = await r.json();
    var rows = d.data || [];
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="6" class="empty">No vouchers.</td></tr>';
      return;
    }
    body.innerHTML = rows.map(function(v) {
      var expires = v.expires_at ? new Date(v.expires_at).toLocaleDateString() : 'Never';
      var used = v.used_count + (v.max_uses ? ' / '+v.max_uses : '');
      return '<tr>'
        + '<td style="font-family:monospace;font-weight:500">'+v.code+'</td>'
        + '<td>$'+(parseInt(v.amount_cents||0)/100).toFixed(2)+'</td>'
        + '<td>'+used+'</td>'
        + '<td>'+(v.max_uses||'Unlimited')+'</td>'
        + '<td>'+expires+'</td>'
        + '<td>'+new Date(v.created_at).toLocaleDateString()+'</td>'
        + '</tr>';
    }).join('');
  } catch(e) { body.innerHTML = '<tr><td colspan="6" class="empty">Failed to load.</td></tr>'; }
}

function showGenerateVoucher() {
  document.getElementById('vc-amount').value = '1000';
  document.getElementById('vc-count').value = '1';
  document.getElementById('vc-maxuses').value = '';
  document.getElementById('vc-expires').value = '';
  document.getElementById('voucher-modal').style.display = 'flex';
}

async function generateVouchers() {
  var body = {
    amount_cents: parseInt(document.getElementById('vc-amount').value) || 1000,
    count: parseInt(document.getElementById('vc-count').value) || 1
  };
  var maxuses = document.getElementById('vc-maxuses').value;
  var expires = document.getElementById('vc-expires').value;
  if (maxuses) body.max_uses = parseInt(maxuses);
  if (expires) body.expires_at = expires;
  try {
    var r = await api('/v1/admin/vouchers/generate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    var d = await r.json();
    if (r.ok) {
      document.getElementById('voucher-modal').style.display = 'none';
      showMsg(d.data.codes.length + ' voucher(s) generated: ' + d.data.codes.join(', '), 'ok');
      loadVouchers();
    } else { showMsg(d.error?.message || 'Failed', 'err'); }
  } catch(e) { showMsg('Network error', 'err'); }
}

// ── Recharge ──
async function doRecharge() {
  var agent = document.getElementById('rc-agent').value.trim();
  var amount = parseInt(document.getElementById('rc-amount').value);
  var note = document.getElementById('rc-note').value.trim();
  if (!agent || !amount || amount <= 0) {
    document.getElementById('recharge-result').innerHTML = '<span style="color:var(--red)">Enter a valid agent ID and amount.</span>';
    return;
  }
  var body = { agent_id: agent, amount_cents: amount };
  if (note) body.note = note;
  try {
    var r = await api('/v1/admin/recharge', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    var d = await r.json();
    if (r.ok) {
      var result = document.getElementById('recharge-result');
      result.innerHTML = '<span style="color:var(--green)">Recharged ' + agent + ' +$' + (amount/100).toFixed(2) + ' (new balance: $' + (d.data.balance_after_cents/100).toFixed(2) + ')</span>';
      document.getElementById('rc-agent').value = '';
      document.getElementById('rc-amount').value = '';
      document.getElementById('rc-note').value = '';
    } else {
      document.getElementById('recharge-result').innerHTML = '<span style="color:var(--red)">' + (d.error?.message || 'Failed') + '</span>';
    }
  } catch(e) {
    document.getElementById('recharge-result').innerHTML = '<span style="color:var(--red)">Network error</span>';
  }
}

// ── Health ──
async function loadHealth() {
  try {
    var r = await api('/v1/admin/health');
    var d = await r.json();
    var checks = d.checks || {};

    function setDot(id, ok) {
      var dot = document.getElementById('dot-'+id);
      dot.className = 'dot ' + (ok ? 'ok' : 'err');
    }
    function setDetail(id, text) {
      document.getElementById('detail-'+id).textContent = text;
    }

    if (checks.paradedb) {
      setDot('db', checks.paradedb.ok);
      setDetail('db', checks.paradedb.ok ? ('OK — ' + checks.paradedb.latency_ms + 'ms') : checks.paradedb.error);
    } else {
      setDot('db', false); setDetail('db', 'Not checked');
    }

    if (checks.redis) {
      setDot('redis', checks.redis.ok);
      setDetail('redis', checks.redis.ok ? ('OK — ' + checks.redis.latency_ms + 'ms') : checks.redis.error);
    } else {
      setDot('redis', false); setDetail('redis', 'Not checked');
    }

    // Provider health
    var grid = document.getElementById('health-grid');
    Object.keys(checks).forEach(function(k) {
      if (k.startsWith('provider:')) {
        var name = k.slice(9);
        var existing = document.getElementById('dot-prov-'+name);
        if (existing) {
          var dotEl = document.getElementById('dot-prov-'+name);
          dotEl.className = 'dot ' + (checks[k].ok ? 'ok' : 'err');
          document.getElementById('detail-prov-'+name).textContent = checks[k].ok ? 'OK' : (checks[k].error || 'Error');
        } else {
          var div = document.createElement('div');
          div.className = 'health-card';
          div.innerHTML = '<div class="dot '+(checks[k].ok?'ok':'err')+'" id="dot-prov-'+name+'"></div><div class="info"><div class="name">'+name+'</div><div class="detail" id="detail-prov-'+name+'">'+(checks[k].ok?'OK':(checks[k].error||'Error'))+'</div></div>';
          grid.appendChild(div);
        }
      }
    });
  } catch(e) {
    document.getElementById('detail-db').textContent = 'Failed to load';
    document.getElementById('detail-redis').textContent = 'Failed to load';
  }
}

// Init
(function() {
  var tok = getToken();
  if (tok) {
    document.getElementById('login-box').style.display = 'none';
    document.getElementById('dashboard').classList.add('visible');
    loadStats();
  }
})();
</script>
</body></html>`;
}

adminPageRoutes.get('/admin', (c) => {
  return c.html(renderAdminPage());
});
