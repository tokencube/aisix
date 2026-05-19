import { Hono } from 'hono';
import { config } from '../config.js';
import { getModelRegistry } from '../lib/model-registry.js';
import { Lang, t, tCall, SHARED_CSS, renderNav, renderAuthModal, renderSharedJS, renderRichFooter } from './home_shared.js';

export const billingPageRoutes = new Hono();

function renderBillingJS(lang: Lang): string {
  const jsT: Record<string, string> = {
    bill_need_login: t(lang, 'bill_need_login'),
    bill_loading: t(lang, 'bill_loading'),
  };
  return /* js */ `
// ── Billing ──
async function loadBilling() {
  var T = ${JSON.stringify(jsT)};
  var token = localStorage.getItem("router-session") || localStorage.getItem("router-apikey") || "";
  if (!token) {
    document.getElementById("billing-empty").textContent = T.bill_need_login;
    document.getElementById("billing-empty").style.display = "block";
    document.getElementById("billing-stats").style.display = "none";
    return;
  }
  try {
    var r = await fetch("/v1/billing/usage?days=30", { headers: { Authorization: "Bearer " + token } });
    if (!r.ok) {
      document.getElementById("billing-empty").textContent = T.bill_need_login;
      document.getElementById("billing-empty").style.display = "block";
      document.getElementById("billing-stats").style.display = "none";
      return;
    }
    var d = await r.json();
    document.getElementById("billing-empty").style.display = "none";
    document.getElementById("billing-stats").style.display = "";
    updateBillingStats(d);
    renderCostChart(d.daily || []);
    renderTokenChart(d.daily || []);
  } catch(e) {
    document.getElementById("billing-empty").textContent = T.bill_loading;
    document.getElementById("billing-empty").style.display = "block";
  }
}

function updateBillingStats(d) {
  var t = d.totals || {};
  document.getElementById("bill-cost").textContent = "$" + (t.total_cost_usd || 0).toFixed(2);
  document.getElementById("bill-tokens").textContent = (t.total_tokens || 0).toLocaleString();
  document.getElementById("bill-calls").textContent = (t.total_calls || 0).toLocaleString();
}

async function loadBalance() {
  var token = localStorage.getItem("router-session") || localStorage.getItem("router-apikey") || "";
  if (!token) return;
  try {
    var r = await fetch("/v1/billing/balance", { headers: { Authorization: "Bearer " + token } });
    if (r.ok) {
      var d = await r.json();
      document.getElementById("bill-balance").textContent = "$" + (d.balance_usd || 0).toFixed(2);
    }
  } catch(e) {}
}

function renderCostChart(daily) {
  var svg = document.getElementById("cost-chart");
  if (!daily.length) { svg.innerHTML = '<text x="300" y="90" text-anchor="middle" fill="#999" font-size="12">--</text>'; return; }
  var w = 600, h = 180, pad = { t: 10, r: 10, b: 30, l: 50 };
  var pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
  var maxVal = Math.max.apply(null, daily.map(function(d) { return d.cost_usd; }).concat([0.01]));
  var pts = daily.map(function(d, i) { return [pad.l + (i / Math.max(daily.length - 1, 1)) * pw, pad.t + ph - (d.cost_usd / maxVal) * ph]; });
  var pathD = pts.map(function(p, i) { return (i === 0 ? 'M' : 'L') + p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ');
  var areaD = pathD + ' L' + pts[pts.length-1][0].toFixed(1) + ',' + (pad.t + ph) + ' L' + pts[0][0].toFixed(1) + ',' + (pad.t + ph) + ' Z';

  var html = '';
  for (var i = 0; i <= 4; i++) {
    var y = pad.t + (ph * i / 4);
    html += '<line x1="' + pad.l + '" y1="' + y.toFixed(1) + '" x2="' + (pad.l + pw) + '" y2="' + y.toFixed(1) + '" stroke="#f0f0f0" stroke-width="1"/>';
    html += '<text x="' + (pad.l - 6) + '" y="' + (y + 3) + '" text-anchor="end" fill="#999" font-size="10">$' + (maxVal * (4-i) / 4).toFixed(2) + '</text>';
  }
  html += '<path d="' + areaD + '" fill="rgba(0,0,0,0.06)"/>';
  html += '<path d="' + pathD + '" fill="none" stroke="#171717" stroke-width="1.5"/>';
  var step = Math.max(1, Math.floor(daily.length / 6));
  for (var i = 0; i < daily.length; i += step) {
    var x = pad.l + (i / Math.max(daily.length - 1, 1)) * pw;
    var label = daily[i].day.slice(5);
    html += '<text x="' + x.toFixed(1) + '" y="' + (h - 6) + '" text-anchor="middle" fill="#999" font-size="10">' + label + '</text>';
  }
  svg.innerHTML = html;
}

function renderTokenChart(daily) {
  var svg = document.getElementById("token-chart");
  if (!daily.length) { svg.innerHTML = '<text x="300" y="90" text-anchor="middle" fill="#999" font-size="12">--</text>'; return; }
  var w = 600, h = 180, pad = { t: 10, r: 10, b: 30, l: 58 };
  var pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
  var maxVal = Math.max.apply(null, daily.map(function(d) { return d.tokens; }).concat([100]));
  var barW = Math.max(2, Math.min(16, pw / daily.length - 3));
  var gap = (pw - barW * daily.length) / Math.max(daily.length - 1, 1);

  var html = '';
  for (var i = 0; i <= 4; i++) {
    var y = pad.t + (ph * i / 4);
    var v = Math.round(maxVal * (4-i) / 4);
    html += '<line x1="' + pad.l + '" y1="' + y.toFixed(1) + '" x2="' + (pad.l + pw) + '" y2="' + y.toFixed(1) + '" stroke="#f0f0f0" stroke-width="1"/>';
    html += '<text x="' + (pad.l - 6) + '" y="' + (y + 3) + '" text-anchor="end" fill="#999" font-size="10">' + (v >= 1000 ? (v/1000).toFixed(0) + 'k' : v) + '</text>';
  }
  for (var i = 0; i < daily.length; i++) {
    var d = daily[i];
    var bh = Math.max(1, (d.tokens / maxVal) * ph);
    var x = pad.l + i * (barW + gap);
    html += '<rect x="' + x.toFixed(1) + '" y="' + ((pad.t + ph - bh).toFixed(1)) + '" width="' + barW.toFixed(1) + '" height="' + bh.toFixed(1) + '" fill="#404040" rx="1"/>';
  }
  var step = Math.max(1, Math.floor(daily.length / 6));
  for (var i = 0; i < daily.length; i += step) {
    var xl = pad.l + i * (barW + gap) + barW/2;
    html += '<text x="' + xl.toFixed(1) + '" y="' + (h - 6) + '" text-anchor="middle" fill="#999" font-size="10">' + daily[i].day.slice(5) + '</text>';
  }
  svg.innerHTML = html;
}

document.addEventListener('DOMContentLoaded', function() {
  loadBilling();
  loadBalance();
});
`;
}

function renderBillingPage(lang: Lang, modelCount: number): string {
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${t(lang, 'section_billing')} — ${t(lang, 'title')}</title><style>${SHARED_CSS}</style></head><body>${renderNav(lang, 'billing')}
${renderAuthModal(lang, config.emailOtpEnabled)}

<div class="container">

  <section class="pricing-public">
    <h2>${t(lang, 'bill_public_pricing')}</h2>
    <div class="pricing-grid">
      <div class="pricing-card"><div class="pricing-icon">&#x1F680;</div><h3>${t(lang, 'bill_pub_free_title')}</h3><p>${t(lang, 'bill_pub_free_desc')}</p></div>
      <div class="pricing-card"><div class="pricing-icon">&#x1F4B3;</div><h3>${t(lang, 'bill_pub_payg_title')}</h3><p>${t(lang, 'bill_pub_payg_desc')}</p></div>
      <div class="pricing-card"><div class="pricing-icon">&#x1F310;</div><h3>${t(lang, 'bill_pub_models_title')}</h3><p>${t(lang, 'bill_pub_models_desc')}</p></div>
      <div class="pricing-card"><div class="pricing-icon">&#x1F4CA;</div><h3>${t(lang, 'bill_pub_track_title')}</h3><p>${t(lang, 'bill_pub_track_desc')}</p></div>
    </div>
  </section>

  <section>
    <h2>${t(lang, 'section_billing')}</h2>
    <div class="billing-grid" id="billing-stats">
      <div class="billing-stat"><div class="stat-value" id="bill-balance">--</div><div class="stat-label">${t(lang, 'bill_balance')}</div></div>
      <div class="billing-stat"><div class="stat-value" id="bill-cost">--</div><div class="stat-label">${t(lang, 'bill_total_cost')}</div></div>
      <div class="billing-stat"><div class="stat-value" id="bill-tokens">--</div><div class="stat-label">${t(lang, 'bill_total_tokens')}</div></div>
      <div class="billing-stat"><div class="stat-value" id="bill-calls">--</div><div class="stat-label">${t(lang, 'bill_total_calls')}</div></div>
    </div>
    <div class="billing-charts">
      <div class="billing-chart"><h3>${t(lang, 'bill_cost_trend')}</h3><svg id="cost-chart" viewBox="0 0 600 180" preserveAspectRatio="xMidYMid meet"></svg></div>
      <div class="billing-chart"><h3>${t(lang, 'bill_token_trend')}</h3><svg id="token-chart" viewBox="0 0 600 180" preserveAspectRatio="xMidYMid meet"></svg></div>
    </div>
    <div id="billing-empty" class="empty" style="display:none"></div>
  </section>

</div>

${renderRichFooter(lang, modelCount)}
<script>${renderSharedJS(lang, config.emailOtpEnabled)}${renderBillingJS(lang)}</script></body></html>`;
}

billingPageRoutes.get('/billing', (c) => {
  const qLang = c.req.query('lang');
  const lang: Lang = qLang === 'en' ? 'en' : 'zh';
  const models = getModelRegistry();
  return c.html(renderBillingPage(lang, Object.keys(models).length));
});
