import { Hono } from 'hono';
import { config } from '../config.js';
import { getModelRegistry } from '../lib/model-registry.js';
import { Lang, t, tCall, SHARED_CSS, renderNav, renderAuthModal, renderSharedJS, renderRichFooter } from './home_shared.js';

export const homeRoutes = new Hono();

const TOP_PROVIDERS = [
  'DeepSeek', 'Qwen', 'Moonshot', '01.AI', 'ZhipuAI', 'ByteDance',
  'MiniMax', 'Tencent', 'Baidu', 'Anthropic', 'OpenAI', 'Google',
  'Meta', 'Mistral', 'xAI', 'Cohere',
];

const CN_STARS = [
  { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', descZh: '满血推理旗舰', descEn: 'Full Reasoning Flagship' },
  { id: 'moonshotai/kimi-k2.6', name: 'Kimi K2.6', descZh: '多模态长上下文', descEn: 'Multimodal Long Context' },
  { id: 'deepseek-v4-flash', name: 'DeepSeek V4 Flash', descZh: '极速高性价比', descEn: 'Fast & Affordable' },
  { id: 'qwen/qwen3.6-plus', name: 'Qwen 3.6 Plus', descZh: '阿里通用旗舰', descEn: 'Alibaba General Flagship' },
];

function renderHomeJS(lang: Lang): string {
  return /* js */ `
// ── Hero CTA ──
function heroCtaClick() {
  if (isLoggedIn()) {
    window.location.href = '/console';
  } else {
    openModal('login');
  }
}

document.addEventListener('DOMContentLoaded', function() {
  initAuth();
});
`;
}

function renderHomePage(lang: Lang, modelCount: number, providerCount: number): string {
  const heroCtaGetApi = lang === 'zh' ? '获取密钥' : 'Get API Key';
  const heroCtaModels = lang === 'zh' ? '浏览模型' : 'Browse Models';
  const ctxLabel = lang === 'zh' ? '最大上下文' : 'Max Context';
  const freeLabel = lang === 'zh' ? '免费模型' : 'Free Models';

  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${t(lang, 'title')}</title><style>${SHARED_CSS}</style></head><body>${renderNav(lang, 'home')}
${renderAuthModal(lang, config.emailOtpEnabled)}

<div class="hero">
  <h1>${t(lang, 'hero_title')}</h1>
  <p>${tCall(lang, 'hero_desc', modelCount)}</p>
  <div class="hero-cta">
    <a href="javascript:void(0)" class="btn btn-primary" onclick="heroCtaClick()">${heroCtaGetApi}</a>
    <a href="/models" class="btn btn-outline">${heroCtaModels}</a>
  </div>
</div>

<div class="container">

  <div class="user-bar" id="user-bar">
    <span>${t(lang, 'logged_in_as')} <span class="user-email" id="user-bar-email"></span></span>
    <button class="signout-btn" onclick="signOut()">${t(lang, 'sign_out')}</button>
  </div>

  <section>
    <div class="stats-bar">
      <div class="stat-item"><div class="stat-number">${modelCount.toLocaleString()}</div><div class="stat-desc">${lang === 'zh' ? '模型' : 'Models'}</div></div>
      <div class="stat-item"><div class="stat-number">${providerCount}</div><div class="stat-desc">${lang === 'zh' ? '提供商' : 'Providers'}</div></div>
      <div class="stat-item"><div class="stat-number">1M</div><div class="stat-desc">${ctxLabel}</div></div>
      <div class="stat-item"><div class="stat-number">Free</div><div class="stat-desc">${freeLabel}</div></div>
    </div>
    <div class="cn-stars">
      <h2>${lang === 'zh' ? '中国开源大模型' : 'Chinese Open-Source AI'}</h2>
      <div class="cn-stars-grid">
        ${CN_STARS.map(m => `
          <a href="/model/${m.id}" class="cn-star-card">
            <div class="cn-star-name">${m.name}</div>
            <div class="cn-star-desc">${lang === 'zh' ? m.descZh : m.descEn}</div>
          </a>
        `).join('')}
      </div>
    </div>
    <div class="provider-wall">
      ${TOP_PROVIDERS.map(p => `<span>${p}</span>`).join('')}
    </div>
  </section>

</div>

${renderRichFooter(lang, modelCount)}
<script>${renderSharedJS(lang, config.emailOtpEnabled)}${renderHomeJS(lang)}</script></body></html>`;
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
