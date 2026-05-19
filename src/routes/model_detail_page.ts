import { Hono } from 'hono';
import { config } from '../config.js';
import { getModelRegistry } from '../lib/model-registry.js';
import { Lang, t, SHARED_CSS, renderNav, renderAuthModal, renderSharedJS, renderRichFooter } from './home_shared.js';

export const modelDetailRoutes = new Hono();

function renderModelDetailPage(lang: Lang, modelId: string, model: any, modelCount: number): string {
  const prov = model.provider || model.owned_by || '';
  const provInit = prov.charAt(0).toUpperCase();
  const desc = model.description || '';
  const ctx = model.max_input_tokens || model.context_length || 0;
  const maxOut = model.max_output_tokens || model.max_tokens || 0;
  const created = model.created ? new Date(model.created * 1000).toLocaleDateString() : '-';

  const inPrice = model.input_cost_per_token ? (model.input_cost_per_token * 1e6).toFixed(2) : '0.00';
  const outPrice = model.output_cost_per_token ? (model.output_cost_per_token * 1e6).toFixed(2) : '0.00';
  const imgPrice = model.image_cost_per_token ? (model.image_cost_per_token * 1e6).toFixed(2) : '0.00';
  const cacheReadPrice = model.cache_read_input_token_cost ? (model.cache_read_input_token_cost * 1e6).toFixed(2) : '-';
  const cacheWritePrice = model.cache_creation_input_token_cost ? (model.cache_creation_input_token_cost * 1e6).toFixed(2) : '-';

  const caps: string[] = [];
  if (model.supports_reasoning) caps.push(t(lang, 'badge_reasoning'));
  if (model.supports_vision) caps.push(t(lang, 'badge_vision'));
  if (model.supports_tools) caps.push(t(lang, 'badge_tools'));
  if (model.supports_streaming) caps.push('Streaming');
  if (model.supports_json_mode) caps.push('JSON Mode');
  if (model.supports_function_calling) caps.push('Function Calling');
  if (model.supports_prompt_caching) caps.push('Prompt Caching');
  if (model.supports_web_search) caps.push('Web Search');

  const inMods = (model.input_modalities || []).join(', ') || 'text';
  const outMods = (model.output_modalities || []).join(', ') || 'text';
  const fallback = model.fallback_model || '-';

  const pricingRows = [
    [t(lang, 'model_detail_pricing_prompt'), '$' + inPrice],
    [t(lang, 'model_detail_pricing_completion'), '$' + outPrice],
    [t(lang, 'model_detail_pricing_image'), '$' + imgPrice],
    [t(lang, 'model_detail_pricing_cache_read'), cacheReadPrice === '-' ? '-' : '$' + cacheReadPrice],
    [t(lang, 'model_detail_pricing_cache_write'), cacheWritePrice === '-' ? '-' : '$' + cacheWritePrice],
  ];

  const metaRows = [
    [t(lang, 'model_detail_provider'), prov],
    [t(lang, 'model_detail_created'), created],
    [t(lang, 'model_detail_context'), ctx ? ctx.toLocaleString() : '-'],
    [t(lang, 'model_detail_max_output'), maxOut ? maxOut.toLocaleString() : '-'],
    [t(lang, 'model_detail_input_modalities'), inMods],
    [t(lang, 'model_detail_output_modalities'), outMods],
    [t(lang, 'model_detail_fallback'), fallback],
  ];

  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${modelId} — ZeroRouter</title><style>${SHARED_CSS}</style></head><body>${renderNav(lang, 'models')}
${renderAuthModal(lang, config.emailOtpEnabled)}

<div class="container">
  <div class="model-detail">
    <div class="detail-top">
      <div class="prov-icon">${provInit}</div>
      <div>
        <h1>${modelId}</h1>
        <div class="prov">${prov}</div>
      </div>
    </div>

    ${desc ? `<div class="detail-desc">${desc}</div>` : ''}

    <div class="detail-grid">
      <div class="detail-card">
        <h3>${t(lang, 'model_detail_pricing_title')}</h3>
        <table>${pricingRows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table>
      </div>
      <div class="detail-card">
        <h3>${t(lang, 'model_detail_caps_title')}</h3>
        <table>${metaRows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table>
        ${caps.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:12px">${caps.map(c => `<span class="badge badge-tools">${c}</span>`).join('')}</div>` : ''}
      </div>
    </div>

    <div class="detail-actions">
      <a href="/playground?model=${encodeURIComponent(modelId)}" class="btn-chat">${t(lang, 'model_detail_chat')}</a>
      <a href="/" class="btn-back">${t(lang, 'detail_back_home')}</a>
    </div>
  </div>
</div>

${renderRichFooter(lang, modelCount)}
<script>${renderSharedJS(lang, config.emailOtpEnabled)}</script></body></html>`;
}

modelDetailRoutes.get('/model/:modelId', (c) => {
  const modelId = c.req.param('modelId');
  const models = getModelRegistry();
  const model = models[modelId];
  if (!model) {
    const qLang = c.req.query('lang');
    const lang: Lang = qLang === 'en' ? 'en' : 'zh';
    return c.html(`<!DOCTYPE html><html lang="${lang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${t(lang, 'detail_not_found')} — ZeroRouter</title><style>${SHARED_CSS}</style></head><body>${renderNav(lang, 'models')}
<div class="container"><div style="text-align:center;padding:80px 24px"><h1 style="font-size:48px;margin-bottom:16px">404</h1><p style="color:var(--text-dim);margin-bottom:24px">${t(lang, 'detail_not_found')}</p><a href="/" style="color:var(--accent)">${t(lang, 'detail_back_home')}</a></div></div>
${renderRichFooter(lang, 0)}</body></html>`, 404);
  }
  const qLang = c.req.query('lang');
  const lang: Lang = qLang === 'en' ? 'en' : 'zh';
  return c.html(renderModelDetailPage(lang, modelId, model, Object.keys(models).length));
});
