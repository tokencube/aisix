import { Hono } from 'hono';
import { config } from '../config.js';
import { getModelRegistry } from '../lib/model-registry.js';
import { Lang, T, t, tCall, SHARED_CSS, renderNav, renderAuthModal, renderSharedJS, renderRichFooter } from './home_shared.js';

export const rankingsPageRoutes = new Hono();

function renderRankingsJS(lang: Lang): string {
  const jsT: Record<string, string> = {
    loading_rankings: t(lang, 'loading_rankings'),
    no_data_rankings: t(lang, 'no_data_rankings'),
    failed_rankings: t(lang, 'failed_rankings'),
    rank_summary: String(T[lang].rank_summary ?? ''),
    th_rank: t(lang, 'th_rank'),
    th_model: t(lang, 'th_model'),
    th_provider: t(lang, 'th_provider'),
    th_calls: t(lang, 'th_calls'),
    th_success: t(lang, 'th_success'),
    th_latency: t(lang, 'th_latency'),
    th_cost: t(lang, 'th_cost'),
    bill_need_login: t(lang, 'bill_need_login'),
  };
  return /* js */ `
// ── Rankings ──
async function loadRankings() {
  var T = ${JSON.stringify(jsT)};
  var token = localStorage.getItem("router-session") || localStorage.getItem("router-apikey") || "";
  if (!token) {
    document.getElementById('rankings-body').innerHTML = '<tr><td colspan="6" class="empty">' + T.bill_need_login + '</td></tr>';
    document.getElementById('rank-summary').textContent = '';
    return;
  }
  try {
    var r = await fetch('/v1/rankings', { headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) {
      document.getElementById('rankings-body').innerHTML = '<tr><td colspan="6" class="empty">' + T.no_data_rankings + '</td></tr>';
      return;
    }
    var body = await r.json();
    var rows = body.data || [];
    if (rows.length === 0) {
      document.getElementById('rankings-body').innerHTML = '<tr><td colspan="6" class="empty">' + T.no_data_rankings + '</td></tr>';
      return;
    }
    var maxCalls = rows[0]?.total_calls || 1;
    document.getElementById('rankings-body').innerHTML = rows.map(function(row, i) {
      var pct = Math.round(row.total_calls / maxCalls * 100);
      var sr = Number(row.success_rate);
      var srClass = sr >= 95 ? 'badge-success' : (sr >= 80 ? 'badge-warn' : 'badge');
      var cost = Number(row.total_cost_usd);
      var latency = Number(row.avg_latency_ms);
      return '<tr>'
        + '<td style="font-weight:600">#' + (i + 1) + '</td>'
        + '<td><span class="model-name">' + row.model + '</span></td>'
        + '<td>' + row.total_calls.toLocaleString() + ' <span class="rank-bar" style="width:' + pct + 'px"></span></td>'
        + '<td><span class="badge ' + srClass + '">' + sr + '%</span></td>'
        + '<td>' + latency + 'ms</td>'
        + '<td>$' + cost.toFixed(4) + '</td>'
        + '</tr>';
    }).join('');
    var totalCalls = rows.reduce(function(s,r) { return s + r.total_calls; }, 0);
    var totalCost = rows.reduce(function(s,r) { return s + Number(r.total_cost_usd); }, 0);
    var summaryFn = ${JSON.stringify(T[lang].rank_summary)};
    document.getElementById('rank-summary').textContent = typeof summaryFn === 'function'
      ? summaryFn(rows.length, totalCalls, totalCost.toFixed(2))
      : (rows.length + ' models, ' + totalCalls.toLocaleString() + ' calls, $' + totalCost.toFixed(2));
  } catch(e) {
    document.getElementById('rankings-body').innerHTML = '<tr><td colspan="6" class="empty">' + T.failed_rankings + '</td></tr>';
  }
}

document.addEventListener('DOMContentLoaded', loadRankings);
`;
}

function renderRankingsPage(lang: Lang, modelCount: number): string {
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t(lang, 'section_rankings')} — ${t(lang, 'title')}</title><style>${SHARED_CSS}</style></head><body>${renderNav(lang, 'rankings')}
${renderAuthModal(lang, config.emailOtpEnabled)}

<div class="container">

  <section>
    <h2>${t(lang, 'section_rankings')} <span style="font-weight:400;font-size:12px;color:var(--text-faint)" id="rank-summary"></span></h2>
    <div class="table-wrap">
      <table>
        <thead><tr><th>${t(lang, 'th_rank')}</th><th>${t(lang, 'th_model')}</th><th>${t(lang, 'th_calls')}</th><th>${t(lang, 'th_success')}</th><th>${t(lang, 'th_latency')}</th><th>${t(lang, 'th_cost')}</th></tr></thead>
        <tbody id="rankings-body"><tr><td colspan="6" class="empty">${t(lang, 'loading_rankings')}</td></tr></tbody>
      </table>
    </div>
  </section>

</div>

${renderRichFooter(lang, modelCount)}
<script>${renderSharedJS(lang, config.emailOtpEnabled)}${renderRankingsJS(lang)}</script></body></html>`;
}

// Accept-header routing: HTML for browsers, passthrough JSON otherwise
// Mounted BEFORE /rankings JSON API route so this takes priority.
rankingsPageRoutes.get('/rankings', (c) => {
  const qLang = c.req.query('lang');
  const lang: Lang = qLang === 'en' ? 'en' : 'zh';
  const models = getModelRegistry();
  return c.html(renderRankingsPage(lang, Object.keys(models).length));
});
