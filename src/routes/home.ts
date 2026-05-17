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

type Lang = 'zh' | 'en';

const T: Record<Lang, Record<string, string | ((...args: any[]) => string)>> = {
  zh: {
    title: 'ZeroRouter — AI 模型网关',
    nav_models: '模型',
    nav_playground: '试验场',
    nav_rankings: '排行榜',
    nav_docs: '文档',
    nav_signin: '登录',
    nav_signup: '注册',
    nav_billing: '计费',
    lang_toggle: 'EN',
    hero_title: 'AI 模型网关',
    hero_desc: (n: number) => `${n.toLocaleString()} 个模型。一个 API。兼容 OpenAI。通过统一端点路由到 DeepSeek、Anthropic、OpenAI、Google、Meta 等。`,
    section_models: '模型',
    search_placeholder: '按名称或提供商搜索模型...',
    page_size: '/页',
    th_model: '模型',
    th_provider: '提供商',
    th_context: '上下文',
    th_pricing: '价格 (输入/输出 每百万)',
    th_features: '特性',
    badge_reasoning: '推理',
    badge_vision: '视觉',
    badge_tools: '工具',
    page_info: (start: number, end: number, total: number) => `显示 ${start}-${end} / 共 ${total.toLocaleString()}`,
    prev: '上一页',
    next: '下一页',
    section_rankings: '模型排行榜',
    rank_summary: (models: number, calls: number, cost: string) => `${models} 个模型 · ${calls.toLocaleString()} 次调用 · 总计 $${cost}（7 天）`,
    loading_rankings: '正在加载排行榜...',
    no_data_rankings: '暂无使用数据 — 调用 API 后即可查看排行榜。',
    failed_rankings: '加载排行榜失败',
    th_rank: '#',
    th_calls: '调用次数',
    th_success: '成功率',
    th_latency: '延迟',
    th_cost: '费用',
    section_playground: '试验场',
    label_apikey: 'API 密钥',
    label_model: '模型',
    label_message: '消息',
    stream_toggle: '流式响应',
    send_button: '发送',
    apikey_placeholder: 'zb_... 或你的 API 密钥',
    model_search_placeholder: '搜索模型...',
    chat_placeholder: '你好，你是谁？',
    quick_start_title: '快速开始',
    quick_step1: '1. 创建 API 密钥（邮箱验证码）',
    quick_step2: '2. 从上方下拉菜单选择模型',
    quick_step3: '3. 输入消息并发送',
    quick_note: '管理密钥、查看用量和日志：',
    rate_limit_note: '速率限制：每个 API 密钥每天 1,000 次调用。',
    modal_signin: '登录',
    modal_signup: '注册',
    label_email: '邮箱',
    label_otp: '验证码',
    email_placeholder: 'you@example.com',
    otp_placeholder: '6 位验证码',
    send_code: '发送验证码',
    register_signin: '注册并登录',
    otp_hint: '收到验证码后填入，再次点击发送验证码。',
    sending: '发送中...',
    verifying: '验证中...',
    code_sent: '验证码已发送！请查看邮箱。',
    login_success: (token: string) => `登录成功！会话：${token}...`,
    network_error: '网络错误',
    select_model: '请选择一个模型。',
    fill_required: 'API 密钥和消息不能为空。',
    streaming: '流式输出中...',
    thinking: '思考中...',
    footer: (n: number) => `Router — AI 模型网关 · 兼容 OpenAI API · ${n.toLocaleString()} 个模型`,
    combo_loading: '正在加载模型...',
    combo_no_results: '未找到匹配模型',
    combo_popular: '热门',
    combo_more: (n: number) => `更多（共 ${n.toLocaleString()} 个）`,
    combo_matches: (n: number) => `${n} 个匹配（显示前 100 个）`,
    section_billing: '费用',
    bill_balance: '余额',
    bill_topup: '充值',
    bill_usage_30d: '30 天用量',
    bill_cost_trend: '费用趋势 (USD)',
    bill_token_trend: 'Token 用量趋势',
    bill_total_cost: '总费用',
    bill_total_tokens: '总 Token',
    bill_total_calls: '总调用',
    bill_error_rate: '错误率',
    bill_loading: '正在加载计费数据...',
    bill_need_login: '登录后查看计费信息。',
  },
  en: {
    title: 'ZeroRouter — AI Model Gateway',
    nav_models: 'Models',
    nav_playground: 'Playground',
    nav_rankings: 'Rankings',
    nav_docs: 'Docs',
    nav_signin: 'Sign In',
    nav_signup: 'Sign Up',
    lang_toggle: '中',
    hero_title: 'AI Model Gateway',
    hero_desc: (n: number) => `${n.toLocaleString()} models. One API. OpenAI-compatible. Route to DeepSeek, Anthropic, OpenAI, Google, Meta — through a single endpoint.`,
    section_models: 'Models',
    search_placeholder: 'Search models by name or provider...',
    page_size: '/page',
    th_model: 'Model',
    th_provider: 'Provider',
    th_context: 'Context',
    th_pricing: 'Pricing (in/out per 1M)',
    th_features: 'Features',
    badge_reasoning: 'reasoning',
    badge_vision: 'vision',
    badge_tools: 'tools',
    page_info: (start: number, end: number, total: number) => `Showing ${start}-${end} of ${total.toLocaleString()}`,
    prev: 'Prev',
    next: 'Next',
    section_rankings: 'Model Rankings',
    rank_summary: (models: number, calls: number, cost: string) => `${models} models · ${calls.toLocaleString()} calls · $${cost} total cost (7 days)`,
    loading_rankings: 'Loading rankings...',
    no_data_rankings: 'No usage data yet. Make some API calls to see rankings.',
    failed_rankings: 'Failed to load rankings',
    th_rank: '#',
    th_calls: 'Calls',
    th_success: 'Success',
    th_latency: 'Latency',
    th_cost: 'Cost',
    section_playground: 'Playground',
    label_apikey: 'API Key',
    label_model: 'Model',
    label_message: 'Message',
    stream_toggle: 'Stream response',
    send_button: 'Send',
    apikey_placeholder: 'zb_... or your API key',
    model_search_placeholder: 'Search models...',
    chat_placeholder: 'Hello, who are you?',
    quick_start_title: 'Quick Start',
    quick_step1: '1. Create an API key (email OTP)',
    quick_step2: '2. Pick a model from the dropdown above',
    quick_step3: '3. Type a message and Send',
    quick_note: 'Manage keys, check usage, and view logs:',
    rate_limit_note: 'Rate limit: 1,000 calls/day per API key.',
    modal_signin: 'Sign In',
    modal_signup: 'Sign Up',
    label_email: 'Email',
    label_otp: 'OTP Code',
    email_placeholder: 'you@example.com',
    otp_placeholder: '6-digit code',
    send_code: 'Send Code',
    register_signin: 'Register & Sign In',
    otp_hint: 'After receiving the code, fill it in and press "Send Code" again.',
    sending: 'Sending...',
    verifying: 'Verifying...',
    code_sent: 'Code sent! Check your email.',
    login_success: (token: string) => `Logged in! Session: ${token}...`,
    network_error: 'Network error',
    select_model: 'Please select a model.',
    fill_required: 'API Key and message are required.',
    streaming: 'Streaming...',
    thinking: 'Thinking...',
    footer: (n: number) => `Router — AI Model Gateway · OpenAI-compatible API · ${n.toLocaleString()} models`,
    combo_loading: 'Loading models...',
    combo_no_results: 'No models found',
    combo_popular: 'Popular',
    combo_more: (n: number) => `More (${n.toLocaleString()} total)`,
    combo_matches: (n: number) => `${n} matches (showing 100)`,
    section_billing: 'Billing',
    bill_balance: 'Balance',
    bill_topup: 'Top Up',
    bill_usage_30d: '30-Day Usage',
    bill_cost_trend: 'Cost Trend (USD)',
    bill_token_trend: 'Token Usage Trend',
    bill_total_cost: 'Total Cost',
    bill_total_tokens: 'Total Tokens',
    bill_total_calls: 'Total Calls',
    bill_error_rate: 'Error Rate',
    bill_loading: 'Loading billing data...',
    bill_need_login: 'Sign in to view billing information.',
  },
};

function t(lang: Lang, key: string): string {
  const v = T[lang][key] ?? T.en[key] ?? key;
  return typeof v === 'function' ? v() : v;
}
function tCall(lang: Lang, key: string, ...args: any[]): string {
  const v = T[lang][key] ?? T.en[key];
  return typeof v === 'function' ? v(...args) : String(v ?? key);
}

const CSS = /* css */ `
:root {
  --bg: #fafafa; --surface: #ffffff; --border: #e5e5e5;
  --text: #171717; --text-dim: #666666; --text-faint: #999999;
  --accent: #171717; --accent-hover: #404040;
  --green: #0c8c3a; --red: #e00;
  --shadow: 0 1px 3px rgba(0,0,0,0.04), 0 1px 2px rgba(0,0,0,0.03);
  --radius: 6px;
  --nav-h: 52px;
}
* { box-sizing:border-box; margin:0; padding:0; }
html { scroll-behavior:smooth; scroll-padding-top:60px; }
body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', sans-serif; background:var(--bg); color:var(--text); line-height:1.6; -webkit-font-smoothing:antialiased; padding-top:var(--nav-h); }

/* ── Nav ── */
nav { position:fixed; top:0; left:0; right:0; z-index:100; height:var(--nav-h); background:var(--surface); border-bottom:1px solid var(--border); display:flex; align-items:center; justify-content:space-between; padding:0 24px; }
nav .nav-brand { display:flex; align-items:center; gap:8px; font-weight:700; font-size:15px; color:var(--text); text-decoration:none; letter-spacing:-0.3px; }
nav .nav-brand svg { width:20px; height:20px; }
nav .nav-links { display:flex; align-items:center; gap:4px; }
nav .nav-links a { padding:6px 12px; font-size:13px; color:var(--text-dim); text-decoration:none; border-radius:var(--radius); transition:all 0.15s; }
nav .nav-links a:hover, nav .nav-links a.active { color:var(--text); background:#f5f5f5; }
nav .nav-actions { display:flex; align-items:center; gap:8px; }
nav .btn-sm { padding:6px 14px; font-size:12px; font-weight:500; border-radius:var(--radius); cursor:pointer; transition:all 0.15s; border:1px solid var(--border); background:var(--surface); color:var(--text); }
nav .btn-sm:hover { background:#f5f5f5; }
nav .btn-sm.primary { background:var(--accent); color:#fff; border-color:var(--accent); }
nav .btn-sm.primary:hover { background:var(--accent-hover); }
nav .lang-btn { padding:4px 10px; font-size:12px; font-weight:600; cursor:pointer; border:1px solid var(--border); border-radius:var(--radius); background:var(--surface); color:var(--text-dim); transition:all 0.15s; }
nav .lang-btn:hover { background:#f5f5f5; color:var(--text); }
@media (max-width:640px) { nav .nav-links { display:none; } }

/* ── Layout ── */
.container { max-width:1120px; margin:0 auto; padding:24px; }
section { margin-bottom:56px; }
section h2 { font-size:16px; font-weight:600; margin-bottom:14px; letter-spacing:-0.2px; }
.card { background:var(--surface); border:1px solid var(--border); border-radius:var(--radius); padding:24px; box-shadow:var(--shadow); }

/* ── Hero ── */
.hero { text-align:center; padding:48px 24px 36px; }
.hero h1 { font-size:28px; font-weight:700; letter-spacing:-0.5px; margin-bottom:8px; }
.hero p { font-size:15px; color:var(--text-dim); max-width:540px; margin:0 auto; }

/* ── Combobox ── */
.combobox { position:relative; }
.combobox input { width:100%; padding:9px 12px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:var(--radius); font-size:14px; font-family:inherit; transition:border-color 0.15s; }
.combobox input:focus { border-color:var(--accent); outline:none; box-shadow:0 0 0 2px rgba(0,0,0,0.06); }
.combobox-dropdown { position:absolute; top:100%; left:0; right:0; max-height:280px; overflow-y:auto; background:var(--surface); border:1px solid var(--accent); border-top:0; border-radius:0 0 var(--radius) var(--radius); z-index:20; display:none; box-shadow:0 8px 24px rgba(0,0,0,0.10); }
.combobox-dropdown.open { display:block; }
.combobox-dropdown .section-label { padding:6px 12px; font-size:11px; text-transform:uppercase; letter-spacing:0.4px; color:var(--text-faint); border-bottom:1px solid var(--border); background:#fafafa; }
.combobox-option { padding:8px 12px; cursor:pointer; font-size:13px; border-bottom:1px solid #f5f5f5; display:flex; justify-content:space-between; align-items:center; }
.combobox-option:last-child { border-bottom:0; }
.combobox-option:hover, .combobox-option.active { background:#f5f5f5; }
.combobox-option .provider-tag { font-size:11px; color:var(--text-faint); }

/* ── Table controls ── */
.table-controls { display:flex; gap:12px; margin-bottom:16px; flex-wrap:wrap; align-items:center; }
.table-controls input { padding:8px 12px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:var(--radius); font-size:13px; min-width:240px; }
.table-controls input:focus { border-color:var(--accent); outline:none; }
.table-controls select { padding:8px 12px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:var(--radius); font-size:13px; }
.table-controls .page-info { font-size:13px; color:var(--text-dim); }

/* ── Pagination ── */
.pagination { display:flex; gap:4px; margin-top:16px; align-items:center; }
.pagination button { padding:6px 12px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:var(--radius); font-size:12px; cursor:pointer; transition:all 0.1s; }
.pagination button:hover { background:#f5f5f5; border-color:#ccc; }
.pagination button.active { background:var(--accent); color:#fff; border-color:var(--accent); }
.pagination button:disabled { opacity:0.25; cursor:default; }
.pagination .ellipsis { padding:6px 4px; color:var(--text-faint); font-size:12px; }

/* ── Tables (shared) ── */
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
.badge-success { background:#ecfdf3; color:#0c8c3a; }
.badge-warn { background:#fef7ed; color:#b25e00; }

/* ── Playground ── */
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

/* ── Modal ── */
.modal-overlay { display:none; position:fixed; inset:0; z-index:200; background:rgba(0,0,0,0.4); align-items:center; justify-content:center; }
.modal-overlay.open { display:flex; }
.modal-box { background:var(--surface); border-radius:8px; padding:32px; width:100%; max-width:420px; box-shadow:0 16px 48px rgba(0,0,0,0.15); position:relative; }
.modal-box .close-btn { position:absolute; top:12px; right:12px; width:28px; height:28px; border:none; background:none; cursor:pointer; display:flex; align-items:center; justify-content:center; border-radius:4px; color:var(--text-dim); font-size:18px; padding:0; }
.modal-box .close-btn:hover { background:#f5f5f5; color:var(--text); }
.modal-box h2 { font-size:18px; margin-bottom:20px; }
.tabs { display:flex; gap:0; margin-bottom:20px; border-bottom:1px solid var(--border); }
.tab { padding:8px 16px; cursor:pointer; font-size:13px; font-weight:500; color:var(--text-dim); border-bottom:2px solid transparent; transition:all 0.15s; background:none; border-top:none; border-left:none; border-right:none; }
.tab.active { color:var(--text); border-bottom-color:var(--accent); }
.msg { font-size:13px; margin-top:8px; }
.msg.ok { color:var(--green); }
.msg.err { color:var(--red); }

/* ── Links ── */
a { color:var(--text); text-decoration:underline; text-underline-offset:2px; }
a:hover { color:var(--accent-hover); }

/* ── Footer ── */
footer { text-align:center; padding:24px; color:var(--text-faint); font-size:12px; border-top:1px solid var(--border); margin-top:48px; }

/* ── Empty state ── */
.empty { text-align:center; padding:32px 16px; color:var(--text-faint); font-size:13px; }

/* ── Ranking bar chart ── */
.rank-bar { display:inline-block; height:8px; border-radius:4px; background:var(--accent); vertical-align:middle; margin-right:6px; }

	/* Billing */
	.billing-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:12px; margin-bottom:20px; }
	@media (max-width:640px) { .billing-grid { grid-template-columns:repeat(2,1fr); } }
	.billing-stat { background:var(--surface); border:1px solid var(--border); border-radius:var(--radius); padding:16px; text-align:center; }
	.stat-value { font-size:20px; font-weight:700; color:var(--text); letter-spacing:-0.3px; }
	.stat-label { font-size:11px; color:var(--text-faint); margin-top:4px; text-transform:uppercase; letter-spacing:0.4px; }
	.billing-charts { display:grid; grid-template-columns:1fr 1fr; gap:20px; }
	@media (max-width:768px) { .billing-charts { grid-template-columns:1fr; } }
	.billing-chart { background:var(--surface); border:1px solid var(--border); border-radius:var(--radius); padding:16px; }
	.billing-chart h3 { font-size:13px; font-weight:500; color:var(--text-dim); margin-bottom:8px; }
	.billing-chart svg { width:100%; height:auto; display:block; }
	#billing-empty { display:none; }
`;

function renderNav(lang: Lang): string {
  return /* html */ `
<nav>
  <a href="/" class="nav-brand">
    <svg viewBox="0 0 20 20" fill="none"><rect x="2" y="2" width="7" height="7" rx="1.5" fill="currentColor"/><rect x="11" y="2" width="7" height="7" rx="1.5" fill="currentColor" opacity="0.6"/><rect x="2" y="11" width="7" height="7" rx="1.5" fill="currentColor" opacity="0.3"/><rect x="11" y="11" width="7" height="7" rx="1.5" fill="currentColor" opacity="0.8"/></svg>
    Router
  </a>
  <div class="nav-links">
    <a href="#models" class="active">${t(lang, 'nav_models')}</a>
    <a href="#playground">${t(lang, 'nav_playground')}</a>
    <a href="#rankings">${t(lang, 'nav_rankings')}</a>
    <a href="#billing">${t(lang, 'nav_billing')}</a>
	    <a href="/docs">${t(lang, 'nav_docs')}</a>
  </div>
  <div class="nav-actions">
    <button class="lang-btn" onclick="toggleLang()" title="${lang === 'zh' ? 'Switch to English' : '切换到中文'}">${t(lang, 'lang_toggle')}</button>
    <button class="btn-sm" onclick="openModal('login')">${t(lang, 'nav_signin')}</button>
    <button class="btn-sm primary" onclick="openModal('register')">${t(lang, 'nav_signup')}</button>
  </div>
</nav>`;
}

function renderJS(lang: Lang, modelCount: number): string {
  // Embed translations for JS use (only strings needed client-side)
  const jsT: Record<string, string> = {};
  const jsKeys = [
    'loading_rankings', 'no_data_rankings', 'failed_rankings',
    'combo_loading', 'combo_no_results', 'combo_popular',
    'badge_reasoning', 'badge_vision', 'badge_tools',
    'prev', 'next', 'th_rank', 'th_model', 'th_provider',
    'th_calls', 'th_success', 'th_latency', 'th_cost',
    'sending', 'verifying', 'code_sent', 'network_error',
    'select_model', 'fill_required', 'streaming', 'thinking', 'page_size',
    'bill_need_login', 'bill_loading',
  ];
  for (const k of jsKeys) {
    jsT[k] = String(T[lang][k] ?? '');
  }

  return /* js */ `
// ── Translation helpers ──
const T = ${JSON.stringify(jsT)};
const Tf = ${JSON.stringify({
    rank_summary: T[lang].rank_summary,
    combo_more: T[lang].combo_more,
    combo_matches: T[lang].combo_matches,
    page_info: T[lang].page_info,
    login_success: T[lang].login_success,
  })};
function tf(key, ...args) {
  const fn = Tf[key];
  return typeof fn === 'function' ? fn(...args) : (T[key] || key);
}
const LANG = '${lang}';

function toggleLang() {
  const next = LANG === 'zh' ? 'en' : 'zh';
  localStorage.setItem('router-lang', next);
  window.location.search = '?lang=' + next;
}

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
    const popIds = POPULAR.filter(id => ALL_MODELS[id]);
    const restIds = modelIds.filter(id => !POPULAR.includes(id)).slice(0, 30);
    if (popIds.length === 0 && restIds.length === 0 && !modelsLoaded) {
      dd.innerHTML = '<div class="combobox-option" style="color:var(--text-faint)">' + T.combo_loading + '</div>';
    } else {
      renderComboOptions(dd, popIds, T.combo_popular, restIds.length ? restIds : null, restIds.length ? tf('combo_more', modelIds.length) : '');
    }
    dd.classList.add('open'); comboOpen = true;
    return;
  }
  if (!modelsLoaded) {
    dd.innerHTML = '<div class="combobox-option" style="color:var(--text-faint)">' + T.combo_loading + '</div>';
    dd.classList.add('open'); comboOpen = true;
    return;
  }
  const lower = q.toLowerCase();
  const matches = modelIds.filter(id => {
    const m = ALL_MODELS[id];
    return id.toLowerCase().includes(lower) || (m && (m.provider||'').toLowerCase().includes(lower));
  });
  if (matches.length === 0) {
    dd.innerHTML = '<div class="combobox-option" style="color:var(--text-dim)">' + T.combo_no_results + '</div>';
    dd.classList.add('open'); comboOpen = true;
    return;
  }
  renderComboOptions(dd, matches.slice(0, 100), matches.length > 100 ? tf('combo_matches', matches.length) : '');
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
  document.getElementById('model-search').value = id;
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
    if (m.supports_reasoning) caps.push('<span class="badge badge-reasoning">' + T.badge_reasoning + '</span>');
    if (m.supports_vision) caps.push('<span class="badge badge-vision">' + T.badge_vision + '</span>');
    if (m.supports_tools || m.supports_function_calling) caps.push('<span class="badge badge-tools">' + T.badge_tools + '</span>');
    const promptCost = (m.input_cost_per_token * 1e6).toFixed(2);
    const compCost = (m.output_cost_per_token * 1e6).toFixed(2);
    return '<tr><td><span class="model-name">' + id + '</span></td>'
      + '<td>' + (m.provider || m.litellm_provider || '-') + '</td>'
      + '<td>' + (m.max_input_tokens ? m.max_input_tokens.toLocaleString() : '-') + '</td>'
      + '<td>$' + promptCost + '/$' + compCost + '</td>'
      + '<td>' + (caps.join(' ') || '-') + '</td></tr>';
  }).join('');

  document.getElementById('page-info').textContent = tf('page_info', start + 1, Math.min(start + pageSize, total), total);
  renderPagination(pages);
}

function renderPagination(pages) {
  const el = document.getElementById('pagination');
  if (pages <= 1) { el.innerHTML = ''; return; }
  let html = '<button onclick="goPage(' + (currentPage - 1) + ')"' + (currentPage === 1 ? ' disabled' : '') + '>' + T.prev + '</button>';
  for (let p = 1; p <= pages; p++) {
    if (pages > 12 && p > 3 && p < pages - 2 && p !== currentPage) {
      if (p === 4) html += '<span class="ellipsis">...</span>';
      continue;
    }
    html += '<button onclick="goPage(' + p + ')"' + (p === currentPage ? ' class="active"' : '') + '>' + p + '</button>';
  }
  html += '<button onclick="goPage(' + (currentPage + 1) + ')"' + (currentPage === pages ? ' disabled' : '') + '>' + T.next + '</button>';
  el.innerHTML = html;
}

function goPage(p) {
  const pages = Math.ceil(tableFilteredIds.length / pageSize);
  if (p < 1 || p > pages) return;
  currentPage = p;
  renderTablePage();
}

// ── Rankings ──
async function loadRankings() {
  try {
    const r = await fetch('/rankings');
    if (!r.ok) { document.getElementById('rankings-body').innerHTML = '<tr><td colspan="7" class="empty">' + T.no_data_rankings + '</td></tr>'; return; }
    const body = await r.json();
    const rows = body.data || [];
    if (rows.length === 0) {
      document.getElementById('rankings-body').innerHTML = '<tr><td colspan="7" class="empty">' + T.no_data_rankings + '</td></tr>';
      return;
    }
    const maxCalls = rows[0]?.total_calls || 1;
    document.getElementById('rankings-body').innerHTML = rows.map((row, i) => {
      const pct = Math.round(row.total_calls / maxCalls * 100);
      const sr = Number(row.success_rate);
      const srClass = sr >= 95 ? 'badge-success' : (sr >= 80 ? 'badge-warn' : 'badge');
      const cost = Number(row.total_cost_usd);
      const latency = Number(row.avg_latency_ms);
      return '<tr>'
        + '<td style="font-weight:600">#' + (i + 1) + '</td>'
        + '<td><span class="model-name">' + row.model + '</span></td>'
        + '<td>' + (row.provider || '-') + '</td>'
        + '<td>' + row.total_calls.toLocaleString() + ' <span class="rank-bar" style="width:' + pct + 'px"></span></td>'
        + '<td><span class="badge ' + srClass + '">' + sr + '%</span></td>'
        + '<td>' + latency + 'ms</td>'
        + '<td>$' + cost.toFixed(4) + '</td>'
        + '</tr>';
    }).join('');
    const totalCalls = rows.reduce((s,r) => s + r.total_calls, 0);
    const totalCost = rows.reduce((s,r) => s + Number(r.total_cost_usd), 0);
    document.getElementById('rank-summary').textContent = tf('rank_summary', rows.length, totalCalls, totalCost.toFixed(2));
  } catch {
    document.getElementById('rankings-body').innerHTML = '<tr><td colspan="7" class="empty">' + T.failed_rankings + '</td></tr>';
  }
}

// ── Chat ──
async function sendChat() {
  const apikey = document.getElementById('api-key').value.trim();
  const model = document.getElementById('model-hidden').value.trim() || document.getElementById('model-search').value.trim();
  const msg = document.getElementById('chat-msg').value.trim();
  const stream = document.getElementById('stream-toggle').checked;
  const el = document.getElementById('chat-response');
  if (!apikey || !msg) { el.textContent = T.fill_required; el.className = 'response-box error'; el.style.display = 'block'; return; }
  if (!model) { el.textContent = T.select_model; el.className = 'response-box error'; el.style.display = 'block'; return; }

  el.textContent = stream ? T.streaming : T.thinking;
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
  } catch (e) { el.textContent = T.network_error + ': ' + e.message; el.className = 'response-box error'; }
}

// ── Auth Modal ──
function openModal(tab) {
  document.getElementById('modal-overlay').classList.add('open');
  switchAuthTab(tab);
}

function closeModal() {
  document.getElementById('modal-overlay').classList.remove('open');
}

function switchAuthTab(tab) {
  const loginTab = document.getElementById('tab-login-btn');
  const registerTab = document.getElementById('tab-register-btn');
  if (tab === 'login') {
    loginTab.classList.add('active'); registerTab.classList.remove('active');
    document.getElementById('tab-login').style.display = 'block';
    document.getElementById('tab-register').style.display = 'none';
  } else {
    registerTab.classList.add('active'); loginTab.classList.remove('active');
    document.getElementById('tab-register').style.display = 'block';
    document.getElementById('tab-login').style.display = 'none';
  }
}

async function sendOtp(ev) {
  ev.preventDefault();
  const form=ev.target, email=form.email.value;
  if(!email) return;
  const el=form.querySelector('.msg');
  el.textContent=T.sending; el.className='msg';
  try {
    const r=await fetch('/v1/auth/otp/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email})});
    const d=await r.json();
    if(r.ok){el.textContent=T.code_sent;el.className='msg ok';form.querySelector('.otp-group').style.display='block'; form.onsubmit=verifyOtp;}
    else {el.textContent=d.error?.message||'Failed';el.className='msg err';}
  } catch(e) {el.textContent=T.network_error;el.className='msg err';}
}

async function verifyOtp(ev) {
  ev.preventDefault();
  const form=ev.target, email=form.email.value, code=form.code.value;
  if(!email||!code) return;
  const el=form.querySelector('.msg');
  el.textContent=T.verifying; el.className='msg';
  try {
    const r=await fetch('/v1/auth/otp/verify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,code})});
    const d=await r.json();
    if(r.ok){
      localStorage.setItem('router-session', d.data.token);
      el.textContent=tf('login_success',d.data.token?.slice(0,20)||'...');el.className='msg ok';
      setTimeout(() => { closeModal(); loadBilling(); loadBalance(); }, 800);
    }
    else {el.textContent=d.error?.message||'Verification failed';el.className='msg err';}
  } catch(e) {el.textContent=T.network_error;el.className='msg err';}
}

// ── Init ──

// ── Billing ──
async function loadBilling() {
  const token = localStorage.getItem("router-session") || localStorage.getItem("router-apikey") || "";
  if (!token) {
    document.getElementById("billing-empty").textContent = T.bill_need_login || "Sign in to view billing.";
    document.getElementById("billing-empty").style.display = "block";
    return;
  }
  try {
    const r = await fetch("/v1/billing/usage?days=30", { headers: { Authorization: "Bearer " + token } });
    if (!r.ok) {
      document.getElementById("billing-empty").textContent = T.bill_need_login || "Sign in to view billing.";
      document.getElementById("billing-empty").style.display = "block";
      return;
    }
    const d = await r.json();
    updateBillingStats(d);
    renderCostChart(d.daily || []);
    renderTokenChart(d.daily || []);
  } catch {
    document.getElementById("billing-empty").textContent = T.bill_loading || "Loading billing data...";
    document.getElementById("billing-empty").style.display = "block";
  }
}

function updateBillingStats(d) {
  const t = d.totals || {};
  document.getElementById("bill-cost").textContent = "$" + (t.total_cost_usd || 0).toFixed(2);
  document.getElementById("bill-tokens").textContent = (t.total_tokens || 0).toLocaleString();
  document.getElementById("bill-calls").textContent = (t.total_calls || 0).toLocaleString();
}

async function loadBalance() {
  const token = localStorage.getItem("router-session") || localStorage.getItem("router-apikey") || "";
  if (!token) return;
  try {
    const r = await fetch("/v1/billing/balance", { headers: { Authorization: "Bearer " + token } });
    if (r.ok) {
      const d = await r.json();
      document.getElementById("bill-balance").textContent = "$" + (d.balance_usd || 0).toFixed(2);
    }
  } catch {}
}

function renderCostChart(daily) {
  const svg = document.getElementById("cost-chart");
  if (!daily.length) { svg.innerHTML = "<text x=\"300\" y=\"90\" text-anchor=\"middle\" fill=\"#999\" font-size=\"12\">--</text>"; return; }
  const w = 600, h = 180, pad = { t: 10, r: 10, b: 30, l: 50 };
  const pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
  const maxVal = Math.max(...daily.map(d => d.cost_usd), 0.01);
  const pts = daily.map((d, i) => [pad.l + (i / Math.max(daily.length - 1, 1)) * pw, pad.t + ph - (d.cost_usd / maxVal) * ph]);
  const pathD = pts.map((p, i) => (i === 0 ? "M" : "L") + p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ");
  const areaD = pathD + " L" + pts[pts.length-1][0].toFixed(1) + "," + (pad.t + ph) + " L" + pts[0][0].toFixed(1) + "," + (pad.t + ph) + " Z";
  
  let html = "";
  // Grid lines
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + (ph * i / 4);
    html += "<line x1=\"" + pad.l + "\" y1=\"" + y.toFixed(1) + "\" x2=\"" + (pad.l + pw) + "\" y2=\"" + y.toFixed(1) + "\" stroke=\"#f0f0f0\" stroke-width=\"1\"/>";
    html += "<text x=\"" + (pad.l - 6) + "\" y=\"" + (y + 3) + "\" text-anchor=\"end\" fill=\"#999\" font-size=\"10\">$" + (maxVal * (4-i) / 4).toFixed(2) + "</text>";
  }
  // Area
  html += "<path d=\"" + areaD + "\" fill=\"rgba(0,0,0,0.06)\"/>";
  // Line
  html += "<path d=\"" + pathD + "\" fill=\"none\" stroke=\"#171717\" stroke-width=\"1.5\"/>";
  // X labels
  const step = Math.max(1, Math.floor(daily.length / 6));
  for (let i = 0; i < daily.length; i += step) {
    const x = pad.l + (i / Math.max(daily.length - 1, 1)) * pw;
    const label = daily[i].day.slice(5);
    html += "<text x=\"" + x.toFixed(1) + "\" y=\"" + (h - 6) + "\" text-anchor=\"middle\" fill=\"#999\" font-size=\"10\">" + label + "</text>";
  }
  svg.innerHTML = html;
}

function renderTokenChart(daily) {
  const svg = document.getElementById("token-chart");
  if (!daily.length) { svg.innerHTML = "<text x=\"300\" y=\"90\" text-anchor=\"middle\" fill=\"#999\" font-size=\"12\">--</text>"; return; }
  const w = 600, h = 180, pad = { t: 10, r: 10, b: 30, l: 58 };
  const pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
  const maxVal = Math.max(...daily.map(d => d.tokens), 100);
  const barW = Math.max(2, Math.min(16, pw / daily.length - 3));
  const gap = (pw - barW * daily.length) / Math.max(daily.length - 1, 1);
  
  let html = "";
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + (ph * i / 4);
    const v = Math.round(maxVal * (4-i) / 4);
    html += "<line x1=\"" + pad.l + "\" y1=\"" + y.toFixed(1) + "\" x2=\"" + (pad.l + pw) + "\" y2=\"" + y.toFixed(1) + "\" stroke=\"#f0f0f0\" stroke-width=\"1\"/>";
    html += "<text x=\"" + (pad.l - 6) + "\" y=\"" + (y + 3) + "\" text-anchor=\"end\" fill=\"#999\" font-size=\"10\">" + (v >= 1000 ? (v/1000).toFixed(0) + "k" : v) + "</text>";
  }
  for (let i = 0; i < daily.length; i++) {
    const d = daily[i];
    const bh = Math.max(1, (d.tokens / maxVal) * ph);
    const x = pad.l + i * (barW + gap);
    html += "<rect x=\"" + x.toFixed(1) + "\" y=\"" + ((pad.t + ph - bh).toFixed(1)) + "\" width=\"" + barW.toFixed(1) + "\" height=\"" + bh.toFixed(1) + "\" fill=\"#404040\" rx=\"1\"/>";
  }
  const step = Math.max(1, Math.floor(daily.length / 6));
  for (let i = 0; i < daily.length; i += step) {
    const x = pad.l + i * (barW + gap) + barW/2;
    html += "<text x=\"" + x.toFixed(1) + "\" y=\"" + (h - 6) + "\" text-anchor=\"middle\" fill=\"#999\" font-size=\"10\">" + daily[i].day.slice(5) + "</text>";
  }
  svg.innerHTML = html;
}

document.addEventListener('DOMContentLoaded', () => {
  initCombobox();
  initTable();
  loadModels();
  loadRankings();
  document.getElementById('modal-overlay').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });
  loadBilling();
  loadBalance();
});
`;
}

function renderPage(lang: Lang, modelCount: number): string {
  const desc = T[lang].hero_desc;
  const footer = T[lang].footer;
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t(lang, 'title')}</title><style>${CSS}</style></head><body>${renderNav(lang)}

<!-- Modal -->
<div class="modal-overlay" id="modal-overlay">
  <div class="modal-box">
    <button class="close-btn" onclick="closeModal()" aria-label="Close">&times;</button>
    <div class="tabs">
      <button class="tab active" id="tab-login-btn" onclick="switchAuthTab('login')">${t(lang, 'modal_signin')}</button>
      <button class="tab" id="tab-register-btn" onclick="switchAuthTab('register')">${t(lang, 'modal_signup')}</button>
    </div>
    <div id="tab-login">
      <form onsubmit="sendOtp(event)">
        <div class="form-group"><label>${t(lang, 'label_email')}</label><input name="email" type="email" placeholder="${t(lang, 'email_placeholder')}" required></div>
        <div class="form-group otp-group" style="display:none"><label>${t(lang, 'label_otp')}</label><input name="code" type="text" placeholder="${t(lang, 'otp_placeholder')}" maxlength="6"></div>
        <button type="submit">${t(lang, 'send_code')}</button>
        <div class="msg"></div>
      </form>
      <div style="margin-top:14px;font-size:12px;color:var(--text-dim)">${t(lang, 'otp_hint')}</div>
    </div>
    <div id="tab-register" style="display:none">
      <form onsubmit="sendOtp(event)">
        <div class="form-group"><label>${t(lang, 'label_email')}</label><input name="email" type="email" placeholder="${t(lang, 'email_placeholder')}" required></div>
        <div class="form-group otp-group" style="display:none"><label>${t(lang, 'label_otp')}</label><input name="code" type="text" placeholder="${t(lang, 'otp_placeholder')}" maxlength="6" required></div>
        <button type="submit">${t(lang, 'register_signin')}</button>
        <div class="msg"></div>
      </form>
    </div>
  </div>
</div>

<!-- Hero -->
<div class="hero">
  <h1>${t(lang, 'hero_title')}</h1>
  <p>${typeof desc === 'function' ? desc(modelCount) : desc}</p>
</div>

<div class="container">

  <!-- Models -->
  <section id="models">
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

  <!-- Rankings -->
  <section id="rankings">
    <h2>${t(lang, 'section_rankings')} <span style="font-weight:400;font-size:12px;color:var(--text-faint)" id="rank-summary"></span></h2>
    <div class="table-wrap">
      <table>
        <thead><tr><th>${t(lang, 'th_rank')}</th><th>${t(lang, 'th_model')}</th><th>${t(lang, 'th_provider')}</th><th>${t(lang, 'th_calls')}</th><th>${t(lang, 'th_success')}</th><th>${t(lang, 'th_latency')}</th><th>${t(lang, 'th_cost')}</th></tr></thead>
        <tbody id="rankings-body"><tr><td colspan="7" class="empty">${t(lang, 'loading_rankings')}</td></tr></tbody>
      </table>
    </div>
  </section>


	  <!-- Billing -->
	  <section id="billing">
	    <h2>${t(lang, 'section_billing')}</h2>
	    <div class="billing-grid" id="billing-stats">
	      <div class="billing-stat"><div class="stat-value" id="bill-balance">--</div><div class="stat-label">${t(lang, 'bill_balance')}</div></div>
	      <div class="billing-stat"><div class="stat-value" id="bill-cost">--</div><div class="stat-label">${t(lang, 'bill_total_cost')}</div></div>
	      <div class="billing-stat"><div class="stat-value" id="bill-tokens">--</div><div class="stat-label">${t(lang, 'bill_total_tokens')}</div></div>
	      <div class="billing-stat"><div class="stat-value" id="bill-calls">--</div><div class="stat-label">${t(lang, 'bill_total_calls')}</div></div>
	    </div>
	    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
	      <div class="billing-chart"><h3>${t(lang, 'bill_cost_trend')}</h3><svg id="cost-chart" viewBox="0 0 600 180" preserveAspectRatio="xMidYMid meet"></svg></div>
	      <div class="billing-chart"><h3>${t(lang, 'bill_token_trend')}</h3><svg id="token-chart" viewBox="0 0 600 180" preserveAspectRatio="xMidYMid meet"></svg></div>
	    </div>
	    <div id="billing-empty" class="empty" style="display:none"></div>
	  </section>

  <!-- Playground -->
  <section id="playground">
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
        <div class="form-group"><label>${t(lang, 'label_message')}</label><textarea id="chat-msg" placeholder="${t(lang, 'chat_placeholder')}"></textarea></div>
        <div class="row">
          <label class="checkbox-label"><input type="checkbox" id="stream-toggle"> ${t(lang, 'stream_toggle')}</label>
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
          &nbsp;&nbsp;-d '{"model":"deepseek-v4-pro","messages":[{"role":"user","content":"hello"}]}'
        </p>
        <p style="margin-top:12px">${t(lang, 'quick_note')}</p>
        <p style="margin-top:4px"><a href="/v1/me">GET /v1/me</a> &middot; <a href="/v1/apikeys">GET /v1/apikeys</a> &middot; <a href="/v1/logs">GET /v1/logs</a></p>
        <p style="margin-top:8px;font-size:12px">${t(lang, 'rate_limit_note')}</p>
      </div>
    </div>
  </section>

</div>

<footer><p>${typeof footer === 'function' ? footer(modelCount) : footer}</p></footer>
<script>${renderJS(lang, modelCount)}</script></body></html>`;
}

homeRoutes.get('/', (c) => {
  const qLang = c.req.query('lang');
  const lang: Lang = qLang === 'en' ? 'en' : 'zh';
  const models = getModelRegistry();
  return c.html(renderPage(lang, Object.keys(models).length));
});
