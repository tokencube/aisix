/**
 * Auto-test: Randomly call chat models to populate rankings data + system test.
 * Runs every ~15 min. Daily cost cap: $5 USD.
 *
 * Usage:
 *   Once:     npx tsx src/scripts/auto_rankings_test.ts
 *   Cron:     every 15 min — cd /path/to/router && npx tsx src/scripts/auto_rankings_test.ts
 *
 * Env:
 *   ROUTER_BASE    — defaults to https://router.zmail.bot
 *   ROUTER_TOKEN   — admin token for user management
 *   TEST_API_KEY   — optional: use this API key directly (skip registration)
 *   DAILY_BUDGET_USD — defaults to 5
 */

import fs from 'node:fs';

const BASE = process.env.ROUTER_BASE || 'https://router.zmail.bot';
const ADMIN_TOKEN = process.env.ROUTER_TOKEN || '';
const DAILY_BUDGET_USD = parseFloat(process.env.DAILY_BUDGET_USD || '5');
const STATE_FILE = '/tmp/router_rankings_test_state.json';

interface TestState {
  date: string;        // YYYY-MM-DD
  cost_usd: number;    // cumulative today
  calls: number;
  testAgentId?: string;
  testApiKey?: string;
  lastError?: string;
}

async function api(method: string, path: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(120_000),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function loadState(): TestState {
  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf-8');
    const state = JSON.parse(raw) as TestState;
    const today = new Date().toISOString().slice(0, 10);
    if (state.date !== today) {
      return { date: today, cost_usd: 0, calls: 0 };
    }
    return state;
  } catch {
    return { date: new Date().toISOString().slice(0, 10), cost_usd: 0, calls: 0 };
  }
}

function saveState(state: TestState) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

function log(msg: string) {
  console.log(`[${new Date().toISOString()}] ${msg}`);
}

// Affordable models — cheap, fast, good for testing
const AFFORDABLE_MODELS = [
  'deepseek-v4-flash',
  'deepseek-v4-pro',
  'moonshotai/kimi-k2-0905',
  'qwen/qwen3-coder',
  'meta-llama/llama-4-maverick',
];

const TEST_PROMPTS = [
  'Say "OK" and nothing else.',
  'Reply with the current year.',
  'What is 2+2? Answer in one word.',
  'Name one programming language in 3 words.',
  'What color is the sky? One word.',
  'Say "pong" in JSON: {"msg":"pong"}',
  'Translate "hello" to Chinese. One word.',
  'Count from 1 to 3. Only the numbers.',
];

async function getOrCreateApiKey(state: TestState): Promise<string | null> {
  // Use provided API key if available
  if (process.env.TEST_API_KEY) return process.env.TEST_API_KEY;

  if (state.testApiKey) {
    // Verify key is still valid
    const { status } = await api('GET', '/v1/models', undefined, state.testApiKey);
    if (status === 200) return state.testApiKey;
    log('Stored API key invalid, re-creating...');
    state.testApiKey = undefined;
  }

  if (!ADMIN_TOKEN) {
    log('ERROR: ROUTER_TOKEN required to manage test user');
    return null;
  }

  const testEmail = 'router@zmail.bot';
  const testPassword = process.env.TEST_USER_PASSWORD || 'RouterTest2026!Zero';

  // Try login
  let token: string | undefined;
  const loginRes = await api('POST', '/v1/auth/login', { email: testEmail, password: testPassword });
  if (loginRes.status === 200 && loginRes.data.token) {
    token = loginRes.data.token;
    state.testAgentId = loginRes.data.agent_id || state.testAgentId;
  } else if (loginRes.status === 404) {
    // Register
    const regRes = await api('POST', '/v1/auth/register', { email: testEmail, password: testPassword });
    if (regRes.status === 200 && regRes.data.token) {
      token = regRes.data.token;
      state.testAgentId = regRes.data.agent_id || state.testAgentId;
      log('Registered router@zmail.bot');
    }
    // Activate
    const agentId = regRes.data?.agent_id || loginRes.data?.agent_id;
    if (agentId) {
      state.testAgentId = agentId;
      await api('POST', '/v1/admin/users/activate', { agent_ids: [agentId] }, ADMIN_TOKEN);
      // Re-login after activation
      const reLogin = await api('POST', '/v1/auth/login', { email: testEmail, password: testPassword });
      if (reLogin.status === 200) {
        token = reLogin.data.token;
        state.testAgentId = reLogin.data.agent_id || state.testAgentId;
      }
    }
  }

  if (!token) {
    log('Failed to get session token for router@zmail.bot');
    return null;
  }

  // Create API key
  const keyRes = await api('POST', '/v1/apikeys', { label: `rankings-test-${Date.now()}` }, token);
  if (keyRes.status === 200 && (keyRes.data?.data?.apikey || keyRes.data?.data?.key)) {
    state.testApiKey = keyRes.data.data.apikey || keyRes.data.data.key;
    saveState(state);
    log('Created new API key for rankings test');
    return state.testApiKey ?? null;
  }

  return null;
}

async function run() {
  const state = loadState();
  const today = new Date().toISOString().slice(0, 10);
  if (state.date !== today) {
    state.date = today;
    state.cost_usd = 0;
    state.calls = 0;
  }

  log(`Rankings auto-test — date: ${state.date}, spent: $${state.cost_usd.toFixed(6)}, budget: $${DAILY_BUDGET_USD}, calls: ${state.calls}`);

  if (state.cost_usd >= DAILY_BUDGET_USD) {
    log(`Daily budget exhausted ($${state.cost_usd.toFixed(4)} / $${DAILY_BUDGET_USD}). Skipping.`);
    return;
  }

  const apiKey = await getOrCreateApiKey(state);
  if (!apiKey) {
    log('No API key available. Exiting.');
    return;
  }

  // Pick random model and prompt
  const model = AFFORDABLE_MODELS[Math.floor(Math.random() * AFFORDABLE_MODELS.length)]!;
  const prompt = TEST_PROMPTS[Math.floor(Math.random() * TEST_PROMPTS.length)]!;

  log(`Calling ${model}: "${prompt}"`);

  const start = Date.now();
  const { status, data } = await api('POST', '/v1/chat/completions', {
    model,
    messages: [{ role: 'user', content: prompt }],
    max_tokens: 20,
    temperature: 0,
  }, apiKey);

  const latency = Date.now() - start;

  if (status === 200 && data.choices?.[0]) {
    const usage = data.usage || {};
    const costStr = data.usage ? undefined : undefined; // cost from response headers if available
    // Estimate cost conservatively: $0.5/M input, $2/M output
    const promptTokens = usage.prompt_tokens || 0;
    const completionTokens = usage.completion_tokens || 0;
    const estCost = (promptTokens * 0.5 + completionTokens * 2.0) / 1_000_000;
    state.cost_usd += estCost;
    state.calls++;
    log(`  ✓ ${status} ${latency}ms — "${data.choices[0].message?.content}" (${promptTokens}+${completionTokens} tok, ~$${estCost.toFixed(6)})`);
  } else if (status === 402) {
    log(`  ✗ 402 — insufficient balance. Topping up via admin...`);
    // Auto top-up the test user
    if (ADMIN_TOKEN && state.testAgentId) {
      const topUpRes = await api('POST', '/v1/admin/recharge', {
        agent_id: state.testAgentId,
        amount_cents: 100,
        note: 'rankings auto-test top-up',
      }, ADMIN_TOKEN);
      log(`  Top-up result: ${topUpRes.status} ${JSON.stringify(topUpRes.data)}`);
    }
  } else {
    state.lastError = `${status}: ${JSON.stringify(data)}`;
    log(`  ✗ ${status} ${latency}ms — ${state.lastError.slice(0, 200)}`);
  }

  saveState(state);
  log(`Daily total: $${state.cost_usd.toFixed(6)} / $${DAILY_BUDGET_USD} (${state.calls} calls)`);
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Fatal:', err);
    process.exit(1);
  });
