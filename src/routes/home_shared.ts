import type { ModelSpec } from '../lib/model-registry.js';

export type Lang = 'zh' | 'en';

export const T: Record<Lang, Record<string, string | ((...args: any[]) => string)>> = {
  zh: {
    title: 'ZeroRouter — 模型网关',
    nav_models: '模型',
    nav_playground: '试验场',
    nav_rankings: '排行榜',
    nav_docs: '文档',
    nav_signin: '登录',
    nav_signup: '注册',
    nav_billing: '计费',
    lang_toggle: 'EN',
    hero_title: '模型网关',
    hero_desc: (n: number) => `${n.toLocaleString()} 个模型。统一端点。兼容多种模型。`,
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
    badge_streaming: '流式',
    badge_json: '固定格式',
    badge_function_calling: '函数调用',
    page_info: (start: number, end: number, total: number) => `显示 ${start}-${end} / 共 ${total.toLocaleString()}`,
    prev: '上一页',
    next: '下一页',
    sort_default: '默认排序',
    sort_newest: '最新发布',
    sort_name: '名称 A-Z',
    sort_price: '价格从低到高',
    sort_context: '上下文窗口最大',
    filter_provider: '提供商',
    filter_all: '全部',
    filter_caps: '能力',
    filter_reasoning: '推理',
    filter_vision: '视觉',
    filter_tools: '工具调用',
    filter_context_range: '上下文窗口',
    filter_any: '不限',
    section_rankings: '模型排行榜',
    rank_summary: (models: number, calls: number, cost: string) => `${models} 个模型 · ${calls.toLocaleString()} 次调用 · 总计 $${cost}（7 天）`,
    loading_rankings: '正在加载排行榜...',
    no_data_rankings: '暂无使用数据 — 调用接口后即可查看排行榜。',
    failed_rankings: '加载排行榜失败',
    th_rank: '#',
    th_calls: '调用次数',
    th_success: '成功率',
    th_latency: '延迟',
    th_cost: '费用',
    section_playground: '试验场',
    label_apikey: '密钥',
    label_model: '模型',
    label_message: '消息',
    stream_toggle: '流式响应',
    send_button: '发送',
    apikey_placeholder: 'zb_... 或你的密钥',
    model_search_placeholder: '搜索模型...',
    chat_placeholder: '你好，你是谁？',
    quick_start_title: '快速开始',
    quick_step1: '1. 创建密钥（邮箱验证码）',
    quick_step2: '2. 从上方下拉菜单选择模型',
    quick_step3: '3. 输入消息并发送',
    quick_note: '管理密钥、查看用量和日志：',
    rate_limit_note: '速率限制：每个密钥每天 1,000 次调用。',
    modal_signin: '登录',
    modal_signup: '注册',
    label_email: '邮箱',
    label_password: '密码',
    label_otp: '验证码',
    email_placeholder: 'you@example.com',
    password_placeholder: '至少 8 位密码',
    otp_placeholder: '6 位验证码',
    send_code: '发送验证码',
    signin_button: '登录',
    register_button: '注册',
    register_signin: '注册并登录',
    otp_hint: '收到验证码后填入，再次点击发送验证码。',
    activation_pending: '注册成功！账户待管理员激活。',
    sending: '发送中...',
    verifying: '验证中...',
    code_sent: '验证码已发送！请查看邮箱。',
    login_success_prefix: '登录成功！会话：',
    login_success_suffix: '...',
    login_success: (token: string) => `登录成功！会话：${token}...`,
    network_error: '网络错误',
    select_model: '请选择一个模型。',
    fill_required: '密钥和消息不能为空。',
    apikey_required: '请填写 API 密钥。',
    msg_required: '请填写消息内容。',
    streaming: '流式输出中...',
    thinking: '思考中...',
    footer: (n: number) => `ZeroRouter — 模型网关 · ${n.toLocaleString()} 个模型`,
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
    bill_token_trend: '令牌用量趋势',
    bill_total_cost: '总费用',
    bill_total_tokens: '总令牌',
    bill_total_calls: '总调用',
    bill_error_rate: '错误率',
    bill_loading: '正在加载计费数据...',
    bill_need_login: '登录后查看计费信息。',
    bill_public_pricing: '公开定价',
    bill_pub_free_title: '免费注册',
    bill_pub_free_desc: '注册即获 API 密钥，无需信用卡。',
    bill_pub_payg_title: '按量付费',
    bill_pub_payg_desc: '只为实际使用的 token 付费，无隐藏费用。',
    bill_pub_models_title: '500+ 模型',
    bill_pub_models_desc: '接入全球主流大语言模型、嵌入模型。',
    bill_pub_track_title: '实时追踪',
    bill_pub_track_desc: '用量、费用、延迟实时可见，透明可控。',
    section_apikeys: '我的密钥',
    apikey_create_btn: '创建新密钥',
    apikey_create_label: '标签',
    apikey_create_label_placeholder: '默认',
    apikey_creating: '创建中...',
    apikey_no_keys: '尚未创建任何密钥。',
    apikey_revoke_btn: '撤销',
    apikey_revoke_confirm: '确定要撤销此密钥吗？',
    apikey_revoking: '撤销中...',
    apikey_created_title: '密钥已创建',
    apikey_created_note: '请保存此密钥 — 它只显示一次。',
    apikey_copy_key: '复制密钥',
    apikey_key_label: '标签',
    apikey_key_created: '创建时间',
    apikey_key_last_used: '最后使用',
    apikey_key_scopes: '权限范围',
    section_logs: '调用日志',
    log_no_data: '暂无调用记录。发送请求后可在此查看。',
    log_th_time: '时间',
    log_th_model: '模型',
    log_th_tokens: '令牌',
    log_th_cost: '费用',
    log_th_latency: '延迟',
    log_th_status: '状态',
    log_status_success: '成功',
    log_status_error: '错误',
    hero_cta_get_api: '获取密钥',
    sign_out: '退出',
    logged_in_as: '已登录：',
    sidebar_providers: '提供商',
    sidebar_capabilities: '能力',
    sidebar_context: '上下文长度',
    sidebar_pricing: '价格',
    sidebar_free_only: '仅显示免费',
    tab_all: '全部',
    tab_text: '文本',
    tab_image: '图像',
    tab_audio: '音频',
    tab_video: '视频',
    model_card_context: '上下文',
    model_card_chat: '对话',
    model_card_copy: '复制 ID',
    model_card_copied: '已复制',
    load_more: '加载更多',
    showing_results: (n: number, total: number) => `显示 ${n} / 共 ${total.toLocaleString()} 个模型`,
    model_detail_title: '模型详情',
    model_detail_chat: '使用此模型对话',
    model_detail_copy: '复制模型 ID',
    model_detail_context: '上下文窗口',
    model_detail_max_output: '最大输出',
    model_detail_pricing_title: '定价 (每百万令牌)',
    model_detail_pricing_prompt: '输入',
    model_detail_pricing_completion: '输出',
    model_detail_pricing_image: '图像',
    model_detail_pricing_cache_read: '缓存读取',
    model_detail_pricing_cache_write: '缓存写入',
    model_detail_caps_title: '能力',
    model_detail_input_modalities: '输入模态',
    model_detail_output_modalities: '输出模态',
    model_detail_provider: '提供商',
    model_detail_created: '发布时间',
    model_detail_fallback: '降级模型',
    detail_not_found: '未找到模型',
    detail_back_home: '← 返回模型列表',
  },
  en: {
    title: 'ZeroRouter — AI Model Gateway',
    nav_models: 'Models',
    nav_playground: 'Playground',
    nav_rankings: 'Rankings',
    nav_docs: 'Docs',
    nav_signin: 'Sign In',
    nav_signup: 'Sign Up',
    nav_billing: 'Billing',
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
    badge_streaming: 'streaming',
    badge_json: 'json',
    badge_function_calling: 'function calling',
    page_info: (start: number, end: number, total: number) => `Showing ${start}-${end} of ${total.toLocaleString()}`,
    prev: 'Prev',
    next: 'Next',
    sort_default: 'Default',
    sort_newest: 'Newest',
    sort_name: 'Name A-Z',
    sort_price: 'Price low-high',
    sort_context: 'Max context',
    filter_provider: 'Provider',
    filter_all: 'All',
    filter_caps: 'Capabilities',
    filter_reasoning: 'Reasoning',
    filter_vision: 'Vision',
    filter_tools: 'Tools',
    filter_context_range: 'Context window',
    filter_any: 'Any',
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
    label_password: 'Password',
    label_otp: 'OTP Code',
    email_placeholder: 'you@example.com',
    password_placeholder: 'Minimum 8 characters',
    otp_placeholder: '6-digit code',
    send_code: 'Send Code',
    signin_button: 'Sign In',
    register_button: 'Register',
    register_signin: 'Register & Sign In',
    otp_hint: 'After receiving the code, fill it in and press "Send Code" again.',
    activation_pending: 'Registered! Pending admin activation.',
    sending: 'Sending...',
    verifying: 'Verifying...',
    code_sent: 'Code sent! Check your email.',
    login_success_prefix: 'Logged in! Session: ',
    login_success_suffix: '...',
    login_success: (token: string) => `Logged in! Session: ${token}...`,
    network_error: 'Network error',
    select_model: 'Please select a model.',
    fill_required: 'API Key and message are required.',
    apikey_required: 'API Key is required.',
    msg_required: 'Message is required.',
    streaming: 'Streaming...',
    thinking: 'Thinking...',
    footer: (n: number) => `ZeroRouter — AI Model Gateway · OpenAI-compatible API · ${n.toLocaleString()} models`,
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
    bill_public_pricing: 'Public Pricing',
    bill_pub_free_title: 'Free Signup',
    bill_pub_free_desc: 'Get an API key on signup. No credit card required.',
    bill_pub_payg_title: 'Pay-as-you-go',
    bill_pub_payg_desc: 'Only pay for tokens you use. No hidden fees.',
    bill_pub_models_title: '500+ Models',
    bill_pub_models_desc: 'Access all major LLMs and embedding models.',
    bill_pub_track_title: 'Real-time Tracking',
    bill_pub_track_desc: 'Usage, cost, and latency visible in real time.',
    section_apikeys: 'My API Keys',
    apikey_create_btn: 'Create New Key',
    apikey_create_label: 'Label',
    apikey_create_label_placeholder: 'default',
    apikey_creating: 'Creating...',
    apikey_no_keys: 'No API keys created yet.',
    apikey_revoke_btn: 'Revoke',
    apikey_revoke_confirm: 'Are you sure you want to revoke this key?',
    apikey_revoking: 'Revoking...',
    apikey_created_title: 'Key Created',
    apikey_created_note: 'Save this key now — it will only be shown once.',
    apikey_copy_key: 'Copy Key',
    apikey_key_label: 'Label',
    apikey_key_created: 'Created',
    apikey_key_last_used: 'Last Used',
    apikey_key_scopes: 'Scopes',
    section_logs: 'LLM Call Logs',
    log_no_data: 'No calls yet. Make requests to /v1/chat/completions to see logs here.',
    log_th_time: 'Time',
    log_th_model: 'Model',
    log_th_tokens: 'Tokens',
    log_th_cost: 'Cost',
    log_th_latency: 'Latency',
    log_th_status: 'Status',
    log_status_success: 'success',
    log_status_error: 'error',
    hero_cta_get_api: 'Get API',
    sign_out: 'Sign Out',
    logged_in_as: 'Signed in as:',
    sidebar_providers: 'Providers',
    sidebar_capabilities: 'Capabilities',
    sidebar_context: 'Context Length',
    sidebar_pricing: 'Pricing',
    sidebar_free_only: 'Free only',
    tab_all: 'All',
    tab_text: 'Text',
    tab_image: 'Image',
    tab_audio: 'Audio',
    tab_video: 'Video',
    model_card_context: 'Context',
    model_card_chat: 'Chat',
    model_card_copy: 'Copy ID',
    model_card_copied: 'Copied',
    load_more: 'Load More',
    showing_results: (n: number, total: number) => `Showing ${n} of ${total.toLocaleString()} models`,
    model_detail_title: 'Model Detail',
    model_detail_chat: 'Chat with this model',
    model_detail_copy: 'Copy Model ID',
    model_detail_context: 'Context Window',
    model_detail_max_output: 'Max Output',
    model_detail_pricing_title: 'Pricing (per 1M tokens)',
    model_detail_pricing_prompt: 'Prompt',
    model_detail_pricing_completion: 'Completion',
    model_detail_pricing_image: 'Image',
    model_detail_pricing_cache_read: 'Cache Read',
    model_detail_pricing_cache_write: 'Cache Write',
    model_detail_caps_title: 'Capabilities',
    model_detail_input_modalities: 'Input Modalities',
    model_detail_output_modalities: 'Output Modalities',
    model_detail_provider: 'Provider',
    model_detail_created: 'Released',
    model_detail_fallback: 'Fallback',
    detail_not_found: 'Model not found',
    detail_back_home: '← Back to models',
  },
};

export function t(lang: Lang, key: string): string {
  const v = T[lang][key] ?? T.en[key] ?? key;
  return typeof v === 'function' ? `[fn:${key}]` : v;
}

export function tCall(lang: Lang, key: string, ...args: any[]): string {
  const v = T[lang][key] ?? T.en[key];
  return typeof v === 'function' ? (v as (...a: any[]) => string)(...args) : String(v ?? key);
}

export const POPULAR_MODELS = [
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

export const SHARED_CSS = /* css */ `
:root {
  --bg: #fafafa; --surface: #ffffff; --border: #e5e5e5;
  --text: #171717; --text-dim: #666666; --text-faint: #999999;
  --accent: #171717; --accent-hover: #404040;
  --green: #0c8c3a; --red: #e00;
  --shadow: 0 1px 3px rgba(0,0,0,0.04), 0 1px 2px rgba(0,0,0,0.03);
  --radius: 6px;
  --nav-h: 52px;
}
* { box-sizing:border-box; margin:0; padding:0; -webkit-tap-highlight-color:transparent; }
html { scroll-behavior:smooth; scroll-padding-top:60px; }
html { overflow-y:auto; }
body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', sans-serif; background:var(--bg); color:var(--text); line-height:1.6; -webkit-font-smoothing:antialiased; padding-top:calc(var(--nav-h) + env(safe-area-inset-top, 0px)); padding-left:env(safe-area-inset-left, 0px); padding-right:env(safe-area-inset-right, 0px); overflow-x:hidden; overflow-y:auto; max-width:100vw; touch-action:manipulation; overscroll-behavior-x:none; }

nav { position:fixed; top:0; left:0; right:0; z-index:100; height:var(--nav-h); background:var(--surface); border-bottom:1px solid var(--border); display:flex; align-items:center; justify-content:space-between; padding:0 max(24px, env(safe-area-inset-right, 0px)) 0 max(24px, env(safe-area-inset-left, 0px)); padding-top:env(safe-area-inset-top, 0px); }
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
nav .hamburger { display:none; width:36px; height:36px; padding:6px; border:none; background:none; cursor:pointer; border-radius:var(--radius); color:var(--text); align-items:center; justify-content:center; }
nav .hamburger:hover { background:#f5f5f5; }
nav .nav-links.mobile-open { display:flex; flex-direction:column; position:absolute; top:var(--nav-h); left:0; right:0; background:var(--surface); border-bottom:1px solid var(--border); padding:8px 24px; gap:0; box-shadow:0 8px 24px rgba(0,0,0,0.08); }
nav .nav-links.mobile-open a { padding:10px 12px; }
@media (max-width:640px) { nav .nav-links { display:none; } nav .hamburger { display:flex; } nav .nav-actions .btn-sm { font-size:11px; padding:5px 10px; } }

.container { max-width:1120px; margin:0 auto; padding:24px; }
section { margin-bottom:56px; }
section h2 { font-size:16px; font-weight:600; margin-bottom:14px; letter-spacing:-0.2px; }
.card { background:var(--surface); border:1px solid var(--border); border-radius:var(--radius); padding:24px; box-shadow:var(--shadow); }

.hero { text-align:center; padding:48px 24px 36px; }
.hero h1 { font-size:28px; font-weight:700; letter-spacing:-0.5px; margin-bottom:8px; }
.hero p { font-size:15px; color:var(--text-dim); max-width:540px; margin:0 auto; }

.combobox { position:relative; }
.combobox input { width:100%; padding:9px 12px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:var(--radius); font-size:16px; font-family:inherit; transition:border-color 0.15s; }
.combobox input:focus { border-color:var(--accent); outline:none; box-shadow:0 0 0 2px rgba(0,0,0,0.06); }
.combobox-dropdown { position:absolute; top:100%; left:0; right:0; max-height:280px; overflow-y:auto; background:var(--surface); border:1px solid var(--accent); border-top:0; border-radius:0 0 var(--radius) var(--radius); z-index:20; display:none; box-shadow:0 8px 24px rgba(0,0,0,0.10); }
.combobox-dropdown.open { display:block; }
.combobox-dropdown .section-label { padding:6px 12px; font-size:11px; text-transform:uppercase; letter-spacing:0.4px; color:var(--text-faint); border-bottom:1px solid var(--border); background:#fafafa; }
.combobox-option { padding:8px 12px; cursor:pointer; font-size:13px; border-bottom:1px solid #f5f5f5; display:flex; justify-content:space-between; align-items:center; }
.combobox-option:last-child { border-bottom:0; }
.combobox-option:hover, .combobox-option.active { background:#f5f5f5; }
.combobox-option .provider-tag { font-size:11px; color:var(--text-faint); }

.table-controls { display:flex; gap:12px; margin-bottom:16px; flex-wrap:wrap; align-items:center; }
.table-controls input { padding:8px 12px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:var(--radius); font-size:16px; min-width:240px; }
.table-controls input:focus { border-color:var(--accent); outline:none; }
.table-controls select { padding:8px 12px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:var(--radius); font-size:16px; }
.table-controls .page-info { font-size:13px; color:var(--text-dim); }

.pagination { display:flex; gap:4px; margin-top:16px; align-items:center; }
.pagination button { padding:6px 12px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:var(--radius); font-size:12px; cursor:pointer; transition:all 0.1s; }
.pagination button:hover { background:#f5f5f5; border-color:#ccc; }
.pagination button.active { background:var(--accent); color:#fff; border-color:var(--accent); }
.pagination button:disabled { opacity:0.25; cursor:default; }
.pagination .ellipsis { padding:6px 4px; color:var(--text-faint); font-size:12px; }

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

.playground { display:grid; grid-template-columns:1fr 1fr; gap:20px; }
@media (max-width:768px) { .playground { grid-template-columns:1fr; } }
textarea, input[type=text], input[type=password], input[type=email], select { width:100%; padding:9px 12px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:var(--radius); font-size:16px; font-family:inherit; transition:border-color 0.15s; }
textarea:focus, input[type=text]:focus, input[type=password]:focus, input[type=email]:focus, select:focus { border-color:var(--accent); outline:none; box-shadow:0 0 0 2px rgba(0,0,0,0.06); }
textarea { resize:vertical; min-height:100px; }
label { display:block; font-size:12px; font-weight:500; color:var(--text-dim); margin-bottom:4px; text-transform:uppercase; letter-spacing:0.3px; }
.form-group { margin-bottom:16px; }
.row { display:flex; gap:12px; align-items:center; }
button, .btn { padding:9px 18px; background:var(--accent); color:#fff; border:none; border-radius:var(--radius); font-size:13px; font-weight:500; cursor:pointer; transition:background 0.15s; letter-spacing:-0.1px; min-height:44px; display:inline-flex; align-items:center; justify-content:center; }
button:hover { background:var(--accent-hover); }
.response-box { margin-top:16px; padding:14px; background:#fafafa; border:1px solid var(--border); border-radius:var(--radius); font-size:13px; white-space:pre-wrap; word-break:break-word; max-height:500px; overflow-y:auto; }
.response-box.error { border-color:var(--red); color:var(--red); background:#fff5f5; }
.checkbox-label { display:flex; align-items:center; gap:8px; font-size:13px; cursor:pointer; color:var(--text-dim); }
.checkbox-label input[type=checkbox] { width:auto; accent-color:var(--accent); }

.modal-overlay { display:none; position:fixed; inset:0; z-index:200; background:rgba(0,0,0,0.4); align-items:center; justify-content:center; }
.modal-overlay.open { display:flex; }
.modal-box { background:var(--surface); border-radius:8px; padding:32px; width:100%; max-width:420px; box-shadow:0 16px 48px rgba(0,0,0,0.15); position:relative; }
@media (max-width:480px) { .modal-box { max-width:calc(100vw - 24px); padding:24px 16px; margin:0 12px; } }
.modal-box .close-btn { position:absolute; top:12px; right:12px; width:28px; height:28px; border:none; background:none; cursor:pointer; display:flex; align-items:center; justify-content:center; border-radius:4px; color:var(--text-dim); font-size:18px; padding:0; }
.modal-box .close-btn:hover { background:#f5f5f5; color:var(--text); }
.modal-box h2 { font-size:18px; margin-bottom:20px; }
.tabs { display:flex; gap:0; margin-bottom:20px; border-bottom:1px solid var(--border); }
.tab { padding:8px 16px; cursor:pointer; font-size:13px; font-weight:500; color:var(--text-dim); border-bottom:2px solid transparent; transition:all 0.15s; background:none; border-top:none; border-left:none; border-right:none; }
.tab.active { color:var(--text); border-bottom-color:var(--accent); }
.msg { font-size:13px; margin-top:8px; }
.msg.ok { color:var(--green); }
.msg.err { color:var(--red); }

a { color:var(--text); text-decoration:underline; text-underline-offset:2px; }
a:hover { color:var(--accent-hover); }

.hero-cta { display:flex; gap:10px; justify-content:center; margin-top:20px; flex-wrap:wrap; }
	.hero-cta .btn { padding:10px 22px; font-size:14px; font-weight:600; border-radius:var(--radius); cursor:pointer; text-decoration:none; transition:all 0.15s; display:inline-flex; align-items:center; gap:6px; }
	.hero-cta .btn-primary { background:var(--accent); color:#fff; border:1px solid var(--accent); }
	.hero-cta .btn-primary:hover { background:var(--accent-hover); }
	.hero-cta .btn-outline { background:var(--surface); color:var(--text); border:1px solid var(--border); }
	.hero-cta .btn-outline:hover { background:#f5f5f5; border-color:#ccc; }

	.stats-bar { display:flex; gap:0; justify-content:center; max-width:720px; margin:0 auto 0 auto; background:var(--surface); border:1px solid var(--border); border-radius:var(--radius); overflow:hidden; box-shadow:var(--shadow); }
	.stats-bar .stat-item { flex:1; padding:16px 12px; text-align:center; border-right:1px solid var(--border); }
	.stats-bar .stat-item:last-child { border-right:0; }
	.stats-bar .stat-number { font-size:20px; font-weight:700; color:var(--text); letter-spacing:-0.3px; }
	.stats-bar .stat-desc { font-size:11px; color:var(--text-faint); margin-top:2px; text-transform:uppercase; letter-spacing:0.3px; }
	@media (max-width:640px) { .stats-bar { flex-wrap:wrap; } .stats-bar .stat-item { flex:1 1 50%; border-bottom:1px solid var(--border); } .stats-bar .stat-item:nth-child(3) { border-bottom:0; } .stats-bar .stat-item:nth-child(4) { border-bottom:0; } }

	.provider-wall { max-width:800px; margin:24px auto 0 auto; text-align:center; }
	.provider-wall span { display:inline-block; padding:4px 12px; margin:3px; background:var(--surface); border:1px solid var(--border); border-radius:4px; font-size:12px; color:var(--text-dim); }

	.cn-stars { max-width:800px; margin:32px auto 0 auto; }
	.cn-stars h2 { font-size:14px; font-weight:600; margin-bottom:12px; color:var(--text); text-align:center; }
	.cn-stars-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; }
	@media (max-width:768px) { .cn-stars-grid { grid-template-columns:repeat(2,1fr); } }
	@media (max-width:480px) { .cn-stars-grid { grid-template-columns:1fr; } }
	.cn-star-card { display:block; padding:14px 16px; background:var(--surface); border:1px solid var(--border); border-radius:8px; text-decoration:none; transition:border-color 0.15s,box-shadow 0.15s; }
	.cn-star-card:hover { border-color:var(--accent); box-shadow:0 2px 12px rgba(0,0,0,0.06); }
	.cn-star-name { font-size:14px; font-weight:600; color:var(--text); margin-bottom:4px; }
	.cn-star-desc { font-size:12px; color:var(--text-dim); }

	footer { border-top:1px solid var(--border); margin-top:48px; padding:40px 24px 24px; background:var(--surface); }
	.footer-grid { max-width:1120px; margin:0 auto; display:grid; grid-template-columns:repeat(4,1fr); gap:32px; }
	@media (max-width:768px) { .footer-grid { grid-template-columns:repeat(2,1fr); } }
	@media (max-width:480px) { .footer-grid { grid-template-columns:1fr; } }
	.footer-col h4 { font-size:12px; font-weight:600; text-transform:uppercase; letter-spacing:0.4px; margin-bottom:12px; color:var(--text); }
	.footer-col a { display:block; font-size:13px; color:var(--text-dim); text-decoration:none; margin-bottom:6px; transition:color 0.15s; }
	.footer-col a:hover { color:var(--text); }
	.footer-bottom { max-width:1120px; margin:24px auto 0; padding-top:16px; border-top:1px solid var(--border); text-align:center; color:var(--text-faint); font-size:12px; }

	.copy-btn { position:absolute; top:6px; right:6px; padding:2px 8px; font-size:10px; background:var(--surface); border:1px solid var(--border); border-radius:3px; cursor:pointer; color:var(--text-faint); opacity:0; transition:opacity 0.15s; }
	tr:hover .copy-btn { opacity:1; }
	.copy-btn:hover { background:#f5f5f5; color:var(--text); }

	.filter-chip { display:inline-block; padding:4px 10px; margin:0 2px; font-size:11px; font-weight:500; background:var(--surface); border:1px solid var(--border); border-radius:4px; cursor:pointer; color:var(--text-dim); transition:all 0.15s; }
	.filter-chip:hover { border-color:#ccc; color:var(--text); }
	.filter-chip.active { background:var(--accent); color:#fff; border-color:var(--accent); }
	.filter-bar { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
	.filter-bar select, .filter-bar input { padding:6px 10px; font-size:16px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:4px; }
	.filter-bar select:focus, .filter-bar input:focus { border-color:var(--accent); outline:none; }
	.filter-bar .filter-label { font-size:11px; color:var(--text-faint); text-transform:uppercase; letter-spacing:0.3px; margin-right:2px; }
	.filter-bar input[type=number] { width:72px; }

	footer-legacy { text-align:center; padding:24px; color:var(--text-faint); font-size:12px; border-top:1px solid var(--border); margin-top:48px; }
.empty { text-align:center; padding:32px 16px; color:var(--text-faint); font-size:13px; }
.rank-bar { display:inline-block; height:8px; border-radius:4px; background:var(--accent); vertical-align:middle; margin-right:6px; }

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
.pricing-public { margin-bottom:24px; }
.pricing-public h2 { font-size:16px; font-weight:600; margin-bottom:12px; color:var(--text); }
.pricing-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:12px; }
@media (max-width:768px) { .pricing-grid { grid-template-columns:repeat(2,1fr); } }
@media (max-width:480px) { .pricing-grid { grid-template-columns:1fr; } }
.pricing-card { background:var(--surface); border:1px solid var(--border); border-radius:var(--radius); padding:16px; text-align:center; }
.pricing-card .pricing-icon { font-size:24px; margin-bottom:8px; }
.pricing-card h3 { font-size:13px; font-weight:600; color:var(--text); margin-bottom:4px; }
.pricing-card p { font-size:11px; color:var(--text-faint); line-height:1.5; }

.user-bar { display:none; padding:8px 16px; font-size:12px; color:var(--text-dim); background:#f5f5f5; border-radius:var(--radius); margin-bottom:16px; align-items:center; justify-content:space-between; }
.user-bar.visible { display:flex; }
.user-bar .user-email { font-weight:500; color:var(--text); }
.user-bar .signout-btn { padding:4px 10px; font-size:11px; background:none; border:1px solid var(--border); border-radius:4px; cursor:pointer; color:var(--text-dim); }
.user-bar .signout-btn:hover { background:var(--surface); color:var(--text); }

.apikey-list { display:flex; flex-direction:column; gap:8px; }
.apikey-card { display:flex; align-items:center; justify-content:space-between; padding:12px 16px; background:var(--surface); border:1px solid var(--border); border-radius:var(--radius); gap:12px; flex-wrap:wrap; }
.apikey-card .key-info { flex:1; min-width:0; }
.apikey-card .key-info .key-prefix { font-family:'SF Mono','Fira Code',monospace; font-size:13px; font-weight:600; color:var(--text); }
.apikey-card .key-info .key-meta { font-size:11px; color:var(--text-faint); margin-top:2px; }
.apikey-card .key-actions { display:flex; gap:6px; }
.apikey-card .key-actions button { padding:4px 10px; font-size:11px; }
.apikey-card .key-actions .btn-revoke { background:none; border:1px solid var(--red); color:var(--red); }
.apikey-card .key-actions .btn-revoke:hover { background:var(--red); color:#fff; }

.apikey-create { display:flex; gap:8px; margin-bottom:16px; align-items:end; flex-wrap:wrap; }
.apikey-create .form-group { margin-bottom:0; flex:1; min-width:140px; }
.apikey-create .form-group input { padding:7px 10px; font-size:13px; }
.apikey-create button { padding:7px 16px; font-size:13px; white-space:nowrap; }

.apikey-reveal { margin-top:12px; padding:14px 16px; background:#ecfdf3; border:1px solid #0c8c3a; border-radius:var(--radius); }
.apikey-reveal .reveal-title { font-size:13px; font-weight:600; color:#0c8c3a; margin-bottom:6px; }
.apikey-reveal .reveal-key { font-family:'SF Mono','Fira Code',monospace; font-size:14px; word-break:break-all; background:var(--surface); padding:8px 12px; border-radius:4px; border:1px solid var(--border); user-select:all; }
.apikey-reveal .reveal-note { font-size:11px; color:var(--text-dim); margin-top:6px; }
.apikey-reveal .reveal-copy { margin-top:8px; }

.auth-gated { display:none; }
.auth-gated.visible { display:block; }

.log-table-wrap { overflow-x:auto; background:var(--surface); border:1px solid var(--border); border-radius:var(--radius); box-shadow:var(--shadow); }
.log-table { width:100%; border-collapse:collapse; }
.log-table th { font-size:11px; }
.log-table td { font-size:12px; }
.log-table .log-status-success { color:var(--green); font-weight:500; }
.log-table .log-status-error { color:var(--red); font-weight:500; }

@media (max-width:640px) {
  .apikey-card { flex-direction:column; align-items:start; }
  .apikey-create { flex-direction:column; }
  .apikey-create .form-group { width:100%; }
  .user-bar { flex-direction:column; gap:6px; align-items:start; }
}

/* ── 2-Column Layout ── */
.layout { display:flex; gap:24px; max-width:1280px; margin:0 auto; padding:16px 24px; }
.sidebar { width:250px; flex-shrink:0; position:sticky; top:calc(var(--nav-h) + 16px); align-self:flex-start; max-height:calc(100vh - var(--nav-h) - 32px); overflow-y:auto; }
.content-area { flex:1; min-width:0; }

/* ── Sidebar ── */
.sidebar-section { margin-bottom:18px; }
.sidebar-section h4 { font-size:11px; font-weight:600; text-transform:uppercase; letter-spacing:0.5px; color:var(--text-dim); margin-bottom:8px; }
.sidebar-section .provider-opt { display:flex; align-items:center; justify-content:space-between; padding:3px 0; font-size:12px; cursor:pointer; color:var(--text-dim); transition:color 0.1s; }
	.provider-tree { display:flex; flex-direction:column; gap:1px; }
	.provider-tree-item { display:flex; align-items:center; justify-content:space-between; padding:4px 6px; font-size:12px; cursor:pointer; color:var(--text-dim); border-radius:4px; transition:all 0.1s; }
	.provider-tree-item:hover { color:var(--text); background:#f5f5f5; }
	.provider-tree-item.active { color:var(--text); font-weight:600; background:#f0f0f0; }
	.provider-tree-count { font-size:10px; color:var(--text-faint); background:#f0f0f0; padding:1px 6px; border-radius:8px; min-width:20px; text-align:center; }
	.sidebar-section .provider-opt:hover { color:var(--text); }
.sidebar-section .provider-opt.active { color:var(--text); font-weight:600; }
.sidebar-section .provider-opt .prov-count { font-size:10px; color:var(--text-faint); background:#f5f5f5; padding:1px 6px; border-radius:8px; }
.sidebar-section .chip-row { display:flex; flex-wrap:wrap; gap:4px; }
.sidebar-section .chip { padding:3px 8px; font-size:11px; border:1px solid var(--border); border-radius:4px; cursor:pointer; background:var(--surface); color:var(--text-dim); transition:all 0.12s; }
.sidebar-section .chip:hover { border-color:#999; color:var(--text); }
.sidebar-section .chip.active { background:var(--accent); color:#fff; border-color:var(--accent); }
.sidebar-range { display:flex; gap:4px; align-items:center; }
.sidebar-range input { width:100%; padding:5px 8px; font-size:16px; background:var(--surface); border:1px solid var(--border); border-radius:4px; font-family:inherit; }
.sidebar-range input:focus { border-color:var(--accent); outline:none; }
.sidebar-section label.checkbox-label { display:flex; align-items:center; gap:6px; font-size:12px; color:var(--text-dim); cursor:pointer; text-transform:none; letter-spacing:0; font-weight:400; }
.sidebar-section label.checkbox-label input { width:auto; }

/* ── Content Header ── */
.content-header { display:flex; gap:10px; align-items:center; margin-bottom:12px; flex-wrap:wrap; }
.content-header .search-input { flex:1; min-width:180px; padding:8px 12px; background:var(--surface); border:1px solid var(--border); border-radius:var(--radius); font-size:16px; font-family:inherit; }
.content-header .search-input:focus { border-color:var(--accent); outline:none; box-shadow:0 0 0 2px rgba(0,0,0,0.06); }
.content-header select { padding:8px 12px; background:var(--surface); border:1px solid var(--border); border-radius:var(--radius); font-size:16px; color:var(--text); font-family:inherit; }
.content-header .result-count { font-size:12px; color:var(--text-faint); white-space:nowrap; }

/* ── Modality Tabs ── */
.tabs-bar { display:flex; gap:0; border-bottom:1px solid var(--border); margin-bottom:14px; overflow-x:auto; }
.tabs-bar button { padding:7px 14px; font-size:12px; cursor:pointer; color:var(--text-dim); border:none; border-bottom:2px solid transparent; background:none; transition:all 0.12s; white-space:nowrap; font-family:inherit; min-height:44px; }
.tabs-bar button:hover { color:var(--text); }
.tabs-bar button.active { color:var(--text); border-bottom-color:var(--accent); font-weight:600; }
.tab-count { font-size:10px; color:var(--text-faint); margin-left:2px; }

/* ── Model Cards ── */
.model-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(280px, 1fr)); gap:10px; }
.model-card { background:var(--surface); border:1px solid var(--border); border-radius:8px; padding:14px; transition:border-color 0.15s, box-shadow 0.15s; cursor:pointer; display:flex; flex-direction:column; }
.model-card:hover { border-color:#bbb; box-shadow:0 2px 12px rgba(0,0,0,0.06); }
.model-card .card-top { display:flex; align-items:center; gap:8px; margin-bottom:6px; }
.model-card .prov-icon { width:22px; height:22px; border-radius:4px; background:#f0f0f0; display:flex; align-items:center; justify-content:center; font-size:10px; font-weight:700; color:var(--text-dim); flex-shrink:0; text-transform:uppercase; }
.model-card .model-name { font-weight:600; font-size:13px; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.model-card .card-desc { font-size:11px; color:var(--text-faint); margin-bottom:8px; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; line-height:1.5; flex:1; }
.model-card .card-meta { display:flex; gap:14px; align-items:center; font-size:11px; color:var(--text-faint); }
.model-card .card-meta .meta-val { color:var(--text-dim); font-weight:500; }
.model-card .card-badges { display:flex; gap:4px; margin-top:8px; flex-wrap:wrap; }
.model-card .card-actions { display:flex; gap:6px; margin-top:8px; }
.model-card .card-actions button { padding:4px 10px; font-size:11px; border-radius:4px; cursor:pointer; transition:all 0.12s; }
.model-card .card-actions .btn-chat { background:var(--accent); color:#fff; border:none; }
.model-card .card-actions .btn-chat:hover { background:var(--accent-hover); }
.model-card .card-actions .btn-copy { background:var(--surface); color:var(--text-dim); border:1px solid var(--border); }
.model-card .card-actions .btn-copy:hover { background:#f5f5f5; color:var(--text); }

/* ── Load More ── */
.load-more-wrap { display:flex; justify-content:center; margin-top:20px; }
.load-more-wrap button { padding:8px 28px; background:var(--surface); border:1px solid var(--border); border-radius:var(--radius); font-size:13px; cursor:pointer; color:var(--text); font-family:inherit; transition:all 0.12s; }
.load-more-wrap button:hover { background:#f5f5f5; border-color:#999; }
.load-more-wrap button:disabled { opacity:0.3; cursor:default; }

/* ── Model Detail Page ── */
.model-detail { max-width:800px; }
.model-detail .detail-top { display:flex; align-items:center; gap:12px; margin-bottom:16px; }
.model-detail .detail-top .prov-icon { width:32px; height:32px; border-radius:6px; background:#f0f0f0; display:flex; align-items:center; justify-content:center; font-size:14px; font-weight:700; color:var(--text-dim); flex-shrink:0; }
.model-detail .detail-top h1 { font-size:20px; font-weight:700; letter-spacing:-0.3px; }
.model-detail .detail-top .prov { font-size:12px; color:var(--text-faint); }
.model-detail .detail-desc { font-size:14px; color:var(--text-dim); line-height:1.7; margin-bottom:20px; }
.model-detail .detail-grid { display:grid; grid-template-columns:1fr 1fr; gap:20px; margin-bottom:20px; }
@media (max-width:600px) { .model-detail .detail-grid { grid-template-columns:1fr; } }
.model-detail .detail-card { background:var(--surface); border:1px solid var(--border); border-radius:8px; padding:16px; }
.model-detail .detail-card h3 { font-size:12px; font-weight:600; text-transform:uppercase; letter-spacing:0.4px; color:var(--text-dim); margin-bottom:10px; }
.model-detail .detail-card table { width:100%; }
.model-detail .detail-card td { padding:4px 0; font-size:13px; border-bottom:1px solid #f8f8f8; }
.model-detail .detail-card td:first-child { color:var(--text-faint); width:100px; }
.model-detail .detail-card td:last-child { color:var(--text); font-weight:500; }
.model-detail .detail-actions { display:flex; gap:10px; margin-top:16px; flex-wrap:wrap; }
.model-detail .detail-actions .btn-chat { padding:10px 22px; background:var(--accent); color:#fff; border:none; border-radius:var(--radius); font-size:14px; font-weight:600; cursor:pointer; font-family:inherit; }
.model-detail .detail-actions .btn-chat:hover { background:var(--accent-hover); }
.model-detail .detail-actions .btn-back { padding:10px 22px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:var(--radius); font-size:14px; cursor:pointer; text-decoration:none; font-family:inherit; }
.model-detail .detail-actions .btn-back:hover { background:#f5f5f5; }

/* ── Mobile: sidebar → top, single-col cards ── */
@media (max-width:768px) {
  .layout { flex-direction:column; padding:12px; }
  .sidebar { width:100%; position:static; max-height:none; border-bottom:1px solid var(--border); padding-bottom:12px; margin-bottom:4px; }
  .sidebar-section { margin-bottom:10px; }
  .model-grid { grid-template-columns:1fr; }
  .content-header { flex-direction:column; align-items:stretch; }
  .content-header .search-input { min-width:0; }
  .tabs-bar { gap:0; }
  .tabs-bar button { padding:6px 10px; font-size:11px; }

/* ── iPhone / iOS specific ── */
input, select, textarea { -webkit-appearance:none; border-radius:var(--radius); }
select { background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath d='M3 5l3 3 3-3' fill='none' stroke='%23999' stroke-width='1.2' stroke-linecap='round'/%3E%3C/svg%3E"); background-repeat:no-repeat; background-position:right 10px center; padding-right:28px; }
.combobox-dropdown, .response-box, .sidebar, .table-wrap, .log-table-wrap { -webkit-overflow-scrolling:touch; overscroll-behavior:contain; }
@media (max-width:640px) {
  nav .nav-links a, nav .btn-sm, nav .lang-btn { min-height:44px; display:inline-flex; align-items:center; }
  .filter-chip, .pagination button { min-height:44px; display:inline-flex; align-items:center; }
  .hero h1 { font-size:24px; }
  .hero p { font-size:14px; }
  .container { padding:16px; }
  section { margin-bottom:36px; }
}


}
`;

export function renderNav(lang: Lang, activePage: string): string {
  const active = (p: string) => p === activePage ? ' class="active"' : '';
  return /* html */ `
<nav>
  <a href="/" class="nav-brand">
    <svg viewBox="0 0 20 20" fill="none"><rect x="2" y="2" width="7" height="7" rx="1.5" fill="currentColor"/><rect x="11" y="2" width="7" height="7" rx="1.5" fill="currentColor" opacity="0.6"/><rect x="2" y="11" width="7" height="7" rx="1.5" fill="currentColor" opacity="0.3"/><rect x="11" y="11" width="7" height="7" rx="1.5" fill="currentColor" opacity="0.8"/></svg>
    ZeroRouter
  </a>
  <div class="nav-links" id="nav-links">
    <a href="/"${active('models')}>${t(lang, 'nav_models')}</a>
    <a href="/playground"${active('playground')}>${t(lang, 'nav_playground')}</a>
    <a href="/rankings"${active('rankings')}>${t(lang, 'nav_rankings')}</a>
    <a href="/billing"${active('billing')} id="nav-billing-link" style="display:none">${t(lang, 'nav_billing')}</a>
    <a href="/docs">${t(lang, 'nav_docs')}</a>
  </div>
  <div class="nav-actions" id="nav-actions">
    <button class="lang-btn" onclick="toggleLang()" title="${lang === 'zh' ? 'Switch to English' : '切换到中文'}">${t(lang, 'lang_toggle')}</button>
    <button class="btn-sm" id="nav-signin-btn" onclick="openModal('login')">${t(lang, 'nav_signin')}</button>
    <button class="btn-sm primary" id="nav-signup-btn" onclick="openModal('register')">${t(lang, 'nav_signup')}</button>
  </div>
  <button class="hamburger" id="hamburger-btn" onclick="toggleMobileMenu()" aria-label="Menu">
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M2 4h14M2 9h14M2 14h14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
  </button>
</nav>`;
}

export function renderAuthModal(lang: Lang, emailOtpEnabled: boolean): string {
  const otpClass = emailOtpEnabled ? '' : ' style="display:none"';
  return /* html */ `
<div class="modal-overlay" id="modal-overlay">
  <div class="modal-box">
    <button class="close-btn" onclick="closeModal()" aria-label="Close">&times;</button>
    <div class="tabs">
      <button class="tab active" id="tab-login-btn" onclick="switchAuthTab('login')">${t(lang, 'modal_signin')}</button>
      <button class="tab" id="tab-register-btn" onclick="switchAuthTab('register')">${t(lang, 'modal_signup')}</button>
    </div>
    <div id="tab-login">
      <form onsubmit="handleLogin(event)">
        <div class="form-group"><label>${t(lang, 'label_email')}</label><input name="email" type="email" placeholder="${t(lang, 'email_placeholder')}" required></div>
        <div class="form-group"><label>${t(lang, 'label_password')}</label><input name="password" type="password" placeholder="${t(lang, 'password_placeholder')}" required minlength="8"></div>
        <div class="form-group otp-group"${otpClass}><label>${t(lang, 'label_otp')}</label><input name="code" type="text" placeholder="${t(lang, 'otp_placeholder')}" maxlength="6"></div>
        <button type="submit" class="btn-submit">${t(lang, emailOtpEnabled ? 'send_code' : 'signin_button')}</button>
        <div class="msg"></div>
      </form>
      ${emailOtpEnabled ? `<div style="margin-top:14px;font-size:12px;color:var(--text-dim)">${t(lang, 'otp_hint')}</div>` : ''}
    </div>
    <div id="tab-register" style="display:none">
      <form onsubmit="handleRegister(event)">
        <div class="form-group"><label>${t(lang, 'label_email')}</label><input name="email" type="email" placeholder="${t(lang, 'email_placeholder')}" required></div>
        <div class="form-group"><label>${t(lang, 'label_password')}</label><input name="password" type="password" placeholder="${t(lang, 'password_placeholder')}" required minlength="8"></div>
        <div class="form-group otp-group"${otpClass}><label>${t(lang, 'label_otp')}</label><input name="code" type="text" placeholder="${t(lang, 'otp_placeholder')}" maxlength="6"></div>
        <button type="submit" class="btn-submit">${t(lang, emailOtpEnabled ? 'send_code' : 'register_button')}</button>
        <div class="msg"></div>
      </form>
    </div>
  </div>
</div>`;
}

// Shared JS: auth modal + language toggle
export function renderSharedJS(lang: Lang, emailOtpEnabled: boolean): string {
  return /* js */ `
function toggleLang() {
  const next = LANG === 'zh' ? 'en' : 'zh';
  localStorage.setItem('router-lang', next);
  window.location.search = '?lang=' + next;
}
const LANG = '${lang}';
const EMAIL_OTP_ENABLED = ${emailOtpEnabled ? 'true' : 'false'};

// Auth Modal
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

function saveSession(token) {
  localStorage.setItem('router-session', token);
}

// Password login (default mode)
async function handleLogin(ev) {
  ev.preventDefault();
  const form = ev.target, email = form.email.value, password = form.password.value;
  if (!email || !password) return;
  const el = form.querySelector('.msg');
  el.textContent = ${JSON.stringify(t(lang, 'verifying'))}; el.className = 'msg';

  try {
    const r = await fetch('/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
    const d = await r.json();
    if (r.ok) {
      saveSession(d.data.token);
      el.textContent = ${JSON.stringify(t(lang, 'login_success_prefix'))} + d.data.token?.slice(0, 20) + ${JSON.stringify(t(lang, 'login_success_suffix'))}; el.className = 'msg ok';
      setTimeout(() => { closeModal(); updateNavForAuth(email); showAuthGated(); if (typeof loadBilling === 'function') { loadBilling(); loadBalance(); } }, 800);
    } else {
      el.textContent = d.error?.message || 'Login failed'; el.className = 'msg err';
    }
  } catch (e) { el.textContent = ${JSON.stringify(t(lang, 'network_error'))}; el.className = 'msg err'; }
}

// Password register (default mode)
async function handleRegister(ev) {
  ev.preventDefault();
  const form = ev.target, email = form.email.value, password = form.password.value;
  if (!email || !password) return;
  const el = form.querySelector('.msg');
  el.textContent = ${JSON.stringify(t(lang, 'sending'))}; el.className = 'msg';

  try {
    const r = await fetch('/v1/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
    const d = await r.json();
    if (r.ok) {
      saveSession(d.data.token);
      el.textContent = ${JSON.stringify(t(lang, 'activation_pending'))}; el.className = 'msg ok';
    } else {
      el.textContent = d.error?.message || 'Registration failed'; el.className = 'msg err';
    }
  } catch (e) { el.textContent = ${JSON.stringify(t(lang, 'network_error'))}; el.className = 'msg err'; }
}

// OTP flow (when EMAIL_OTP_ENABLED is true)
async function sendOtp(ev) {
  ev.preventDefault();
  const form = ev.target, email = form.email.value;
  if (!email) return;
  const el = form.querySelector('.msg');
  el.textContent = ${JSON.stringify(t(lang, 'sending'))}; el.className = 'msg';
  try {
    const r = await fetch('/v1/auth/otp/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
    const d = await r.json();
    if (r.ok) { el.textContent = ${JSON.stringify(t(lang, 'code_sent'))}; el.className = 'msg ok'; form.querySelector('.otp-group').style.display = 'block'; form.onsubmit = verifyOtp; }
    else { el.textContent = d.error?.message || 'Failed'; el.className = 'msg err'; }
  } catch (e) { el.textContent = ${JSON.stringify(t(lang, 'network_error'))}; el.className = 'msg err'; }
}
async function verifyOtp(ev) {
  ev.preventDefault();
  const form = ev.target, email = form.email.value, code = form.code.value;
  if (!email || !code) return;
  const el = form.querySelector('.msg');
  el.textContent = ${JSON.stringify(t(lang, 'verifying'))}; el.className = 'msg';
  try {
    const r = await fetch('/v1/auth/otp/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, code }) });
    const d = await r.json();
    if (r.ok) {
      saveSession(d.data.token);
      el.textContent = ${JSON.stringify(t(lang, 'login_success_prefix'))} + d.data.token?.slice(0, 20) + ${JSON.stringify(t(lang, 'login_success_suffix'))}; el.className = 'msg ok';
          setTimeout(() => { closeModal(); updateNavForAuth(email); showAuthGated(); if (typeof loadBilling === 'function') { loadBilling(); loadBalance(); } }, 800);
    }
    else { el.textContent = d.error?.message || 'Verification failed'; el.className = 'msg err'; }
  } catch (e) { el.textContent = ${JSON.stringify(t(lang, 'network_error'))}; el.className = 'msg err'; }
}
function toggleMobileMenu() {
  document.getElementById('nav-links').classList.toggle('mobile-open');
}
function closeMobileMenu() {
  document.getElementById('nav-links').classList.remove('mobile-open');
}
document.addEventListener('click', (e) => {
  const ov = document.getElementById('modal-overlay');
  if (e.target === ov) closeModal();
  if (!e.target.closest('nav')) closeMobileMenu();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closeModal(); closeMobileMenu(); }
});

// Auth state
function getSessionToken() { return localStorage.getItem('router-session'); }
function isLoggedIn() { return !!getSessionToken(); }
function showAuthGated() {
  var els = document.querySelectorAll('.auth-gated');
  for (var i = 0; i < els.length; i++) els[i].classList.add('visible');
  var bar = document.getElementById('user-bar');
  if (bar) bar.classList.add('visible');
  var bl = document.getElementById('nav-billing-link');
  if (bl) bl.style.display = '';
}
function hideAuthGated() {
  var els = document.querySelectorAll('.auth-gated');
  for (var i = 0; i < els.length; i++) els[i].classList.remove('visible');
  var bar = document.getElementById('user-bar');
  if (bar) bar.classList.remove('visible');
  var bl = document.getElementById('nav-billing-link');
  if (bl) bl.style.display = 'none';
}
function updateNavForAuth(email) {
  var si = document.getElementById('nav-signin-btn');
  var su = document.getElementById('nav-signup-btn');
  if (si) si.style.display = 'none';
  if (su) su.style.display = 'none';
  var el = document.getElementById('user-bar-email');
  if (el) el.textContent = email || '';
  var bl = document.getElementById('nav-billing-link');
  if (bl) bl.style.display = '';
  if (typeof onAuthReady === 'function') onAuthReady();
}
function signOut() {
  localStorage.removeItem('router-session');
  hideAuthGated();
  var si = document.getElementById('nav-signin-btn');
  var su = document.getElementById('nav-signup-btn');
  if (si) si.style.display = '';
  if (su) su.style.display = '';
  var bar = document.getElementById('user-bar');
  if (bar) bar.classList.remove('visible');
  if (typeof onSignOut === 'function') onSignOut();
}

// Check auth on load
function initAuth() {
  var token = getSessionToken();
  if (token) {
    fetch('/v1/me', { headers: { 'Authorization': 'Bearer ' + token } }).then(function(r) {
      return r.ok ? r.json() : null;
    }).then(function(d) {
      if (d && d.data) {
        updateNavForAuth(d.data.email);
        showAuthGated();
      } else {
        localStorage.removeItem('router-session');
      }
    }).catch(function() {});
  }
}
initAuth();
`;
}

// Common model data loading shared across pages
export function renderModelDataJS(): string {
  return /* js */ `
const POPULAR = ${JSON.stringify(POPULAR_MODELS)};
let ALL_MODELS = {};
let modelIds = [];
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
        input_cost_per_token: parseFloat(entry.pricing?.prompt || '0'),
        output_cost_per_token: parseFloat(entry.pricing?.completion || '0'),
        supports_reasoning: entry.capabilities?.supports_reasoning || false,
        supports_vision: entry.capabilities?.supports_vision || false,
        supports_tools: entry.capabilities?.supports_function_calling || false,
        created: entry.created || 0,
        input_modalities: entry.input_modalities || [],
        output_modalities: entry.output_modalities || [],
      };
    }
    ALL_MODELS = map;
    modelIds = ids;
    modelsLoaded = true;
    if (typeof onModelsLoaded === 'function') onModelsLoaded();
  } catch {}
}
`;
}

// Rich footer shared across all pages
export function renderRichFooter(lang: Lang, modelCount: number): string {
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
