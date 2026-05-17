import { Hono } from 'hono';
import { getModelRegistry } from '../lib/model-registry.js';

export const homeRoutes = new Hono();

const CSS = /* css */ `
:root {
  --bg: #0d1117; --surface: #161b22; --border: #30363d;
  --text: #e6edf3; --text-dim: #8b949e;
  --accent: #58a6ff; --green: #3fb950; --red: #f85149;
  --radius: 6px;
}
* { box-sizing:border-box; margin:0; padding:0; }
body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background:var(--bg); color:var(--text); line-height:1.5; }
header { border-bottom:1px solid var(--border); padding:16px 24px; display:flex; align-items:center; justify-content:space-between; }
header h1 { font-size:20px; font-weight:600; }
header span { font-size:13px; color:var(--text-dim); }
.container { max-width:1200px; margin:0 auto; padding:24px; }
section { margin-bottom:40px; }
section h2 { font-size:18px; font-weight:600; margin-bottom:16px; }
.card { background:var(--surface); border:1px solid var(--border); border-radius:var(--radius); padding:20px; }

/* Model Table */
table { width:100%; border-collapse:collapse; }
th, td { text-align:left; padding:10px 12px; border-bottom:1px solid var(--border); font-size:14px; }
th { color:var(--text-dim); font-weight:500; font-size:12px; text-transform:uppercase; letter-spacing:0.5px; }
tr:hover td { background: rgba(88,166,255,0.04); }
.model-name { font-weight:600; color:var(--accent); }
.badge { display:inline-block; padding:2px 6px; border-radius:3px; font-size:11px; font-weight:500; }
.badge-reasoning { background:rgba(63,185,80,0.15); color:var(--green); }
.badge-vision { background:rgba(88,166,255,0.15); color:var(--accent); }

/* Playground */
.playground { display:grid; grid-template-columns:1fr 1fr; gap:20px; }
@media (max-width:768px) { .playground { grid-template-columns:1fr; } }
textarea, input, select { width:100%; padding:10px 12px; background:var(--bg); color:var(--text); border:1px solid var(--border); border-radius:var(--radius); font-size:14px; font-family:inherit; }
textarea { resize:vertical; min-height:100px; }
label { display:block; font-size:13px; color:var(--text-dim); margin-bottom:4px; }
.form-group { margin-bottom:14px; }
button { padding:10px 20px; background:var(--accent); color:#fff; border:none; border-radius:var(--radius); font-size:14px; font-weight:500; cursor:pointer; }
button:hover { opacity:0.9; }
.response-box { margin-top:16px; padding:14px; background:var(--bg); border:1px solid var(--border); border-radius:var(--radius); font-size:13px; white-space:pre-wrap; word-break:break-word; max-height:400px; overflow-y:auto; }
.response-box.error { border-color:var(--red); color:var(--red); }

/* Auth */
.auth-grid { display:grid; grid-template-columns:1fr 1fr; gap:20px; }
@media (max-width:768px) { .auth-grid { grid-template-columns:1fr; } }
.tabs { display:flex; gap:0; margin-bottom:16px; border-bottom:1px solid var(--border); }
.tab { padding:8px 16px; cursor:pointer; font-size:14px; color:var(--text-dim); border-bottom:2px solid transparent; transition:all 0.15s; }
.tab.active { color:var(--text); border-bottom-color:var(--accent); }
.msg { font-size:13px; margin-top:8px; }
.msg.ok { color:var(--green); }
.msg.err { color:var(--red); }

/* Footer */
footer { text-align:center; padding:32px 24px; color:var(--text-dim); font-size:12px; border-top:1px solid var(--border); }
`;

const HTML_HEAD = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Router — AI Model Gateway</title><style>${CSS}</style></head><body>`;

const JS = /* js */ `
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
async function sendChat() {
  const apikey=document.getElementById('api-key').value.trim();
  const model=document.getElementById('model-select').value;
  const msg=document.getElementById('chat-msg').value.trim();
  const el=document.getElementById('chat-response');
  if(!apikey||!msg){el.textContent='API Key and message are required.';el.className='response-box error';return;}
  el.textContent='Thinking...'; el.className='response-box';
  try {
    const r=await fetch('/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+apikey},body:JSON.stringify({model,messages:[{role:'user',content:msg}],temperature:0.7,max_tokens:1024,stream:false})});
    const d=await r.json();
    if(r.ok){el.textContent=d.choices?.[0]?.message?.content||JSON.stringify(d,null,2);el.className='response-box';}
    else {el.textContent=JSON.stringify(d,null,2);el.className='response-box error';}
  } catch(e) {el.textContent='Network error: '+e.message;el.className='response-box error';}
}
`;

const HTML_FOOT = `<footer><p>Router &mdash; AI Model Gateway &middot; OpenAI-compatible API</p></footer><script>${JS}</script></body></html>`;

function renderPage(models: Record<string, unknown>) {
  const modelRows = Object.entries(models)
    .sort(([, a], [, b]) => {
      const pa = ((a as any).input_cost_per_token ?? 0) + ((a as any).output_cost_per_token ?? 0);
      const pb = ((b as any).input_cost_per_token ?? 0) + ((b as any).output_cost_per_token ?? 0);
      return pa - pb;
    })
    .map(([id, m]: [string, any]) => {
      const caps: string[] = [];
      if (m.supports_reasoning) caps.push('<span class="badge badge-reasoning">reasoning</span>');
      if (m.supports_vision) caps.push('<span class="badge badge-vision">vision</span>');
      const promptCost = (m.input_cost_per_token * 1e6).toFixed(2);
      const compCost = (m.output_cost_per_token * 1e6).toFixed(2);
      return `<tr>
        <td><span class="model-name">${id}</span></td>
        <td>${m.provider || m.litellm_provider || '-'}</td>
        <td>${m.max_input_tokens?.toLocaleString() || '-'}</td>
        <td>$${promptCost}/$${compCost}</td>
        <td>${caps.join(' ') || '-'}</td>
      </tr>`;
    }).join('');

  // Build model options for select
  const modelOpts = Object.keys(models)
    .sort()
    .map(id => `<option value="${id}">${id}</option>`)
    .join('');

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
        <div class="form-group"><label>Model</label><select id="model-select">${modelOpts}</select></div>
        <div class="form-group"><label>Message</label><textarea id="chat-msg" placeholder="Hello, who are you?"></textarea></div>
        <button onclick="sendChat()">Send</button>
        <div id="chat-response" class="response-box" style="display:none"></div>
      </div>
      <div class="card" style="font-size:13px;color:var(--text-dim)">
        <p style="margin-bottom:12px"><strong style="color:var(--text)">Quick Start</strong></p>
        <p>1. Create an API key below (OTP login)</p>
        <p>2. Paste it in the API Key field</p>
        <p>3. Pick a model and send a message</p>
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
    <div style="overflow-x:auto">
      <table>
        <thead><tr><th>Model</th><th>Provider</th><th>Context</th><th>Pricing (in/out per 1M)</th><th>Features</th></tr></thead>
        <tbody>${modelRows}</tbody>
      </table>
    </div>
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
${HTML_FOOT}`;
}

homeRoutes.get('/', (c) => {
  const models = getModelRegistry();
  const html = renderPage(models);
  return c.html(html);
});
