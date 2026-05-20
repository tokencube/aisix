import { Hono } from 'hono';
import { config } from '../config.js';
import { getModelRegistry } from '../lib/model-registry.js';
import { Lang, t, tCall, SHARED_CSS, renderNav, renderAuthModal, renderSharedJS, renderRichFooter } from './home_shared.js';

export const homeRoutes = new Hono();

const TOP_PROVIDERS = [
  'DeepSeek', 'Anthropic', 'OpenAI', 'Google', 'Meta', 'Mistral', 'Moonshot',
  'Qwen', 'xAI', 'Cohere', 'AI21', 'Nous', '01.AI',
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
