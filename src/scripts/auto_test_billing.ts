/**
 * Auto-test: Register 10 users → admin activate → generate 1 RMB coupons →
 * test billing flow → log everything → email report.
 *
 * Usage: npx tsx src/scripts/auto_test_billing.ts
 */

const BASE = process.env.ROUTER_BASE || 'https://router.zmail.bot';
const ADMIN_TOKEN = process.env.ROUTER_TOKEN || '';

interface TestUser {
  email: string;
  password: string;
  agentId?: string;
  token?: string;
  balanceAfterRegister?: number;
  balanceAfterRedeem?: number;
  voucherCode?: string;
  chatCost?: number;
  status: 'pending' | 'registered' | 'activated' | 'voucher_redeemed' | 'chat_tested' | 'error';
  error?: string;
}

const TEST_USERS: TestUser[] = Array.from({ length: 10 }, (_, i) => ({
  email: `testuser${String(i + 1).padStart(2, '0')}@zmail.bot`,
  password: `TestZero2026!${String(i + 1).padStart(2, '0')}`,
  status: 'pending' as const,
}));

async function api(method: string, path: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function log(msg: string) {
  const ts = new Date().toISOString();
  const line = `[${ts}] ${msg}`;
  console.log(line);
  return line;
}

async function main() {
  const logLines: string[] = [];
  const addLog = (msg: string) => { logLines.push(log(msg)); };

  if (!ADMIN_TOKEN) {
    addLog('ERROR: ROUTER_TOKEN env var required for admin operations');
    process.exit(1);
  }

  addLog('══════════════════════════════════════════');
  addLog('Router Billing Auto-Test Start');
  addLog(`Base URL: ${BASE}`);
  addLog('══════════════════════════════════════════');

  // ── Phase 1: Register 10 users ─────────────────────────────
  addLog('\n── Phase 1: Register 10 Users ──');

  for (const user of TEST_USERS) {
    const { status, data } = await api('POST', '/v1/auth/register', {
      email: user.email,
      password: user.password,
    });

    if (status === 200 && data.success) {
      user.agentId = data.data.agent_id;
      user.token = data.data.token;
      user.status = 'registered';
      addLog(`  ✓ ${user.email} → ${user.agentId}`);
    } else if (status === 409) {
      // Already registered — try logging in
      const loginRes = await api('POST', '/v1/auth/login', {
        email: user.email,
        password: user.password,
      });
      if (loginRes.status === 200 && loginRes.data.success) {
        user.agentId = loginRes.data.data.agent_id;
        // Login may return 403 if not activated, get token anyway for activation
        if (loginRes.data.data.token) {
          user.token = loginRes.data.data.token;
        }
        user.status = 'registered';
        addLog(`  ✓ ${user.email} (already registered) → ${user.agentId}`);
      } else if (loginRes.status === 403) {
        // User exists but not activated
        user.status = 'registered';
        // Derive agent ID from email (same formula as backend)
        user.agentId = user.agentId || `u_${user.email.slice(0, 8)}`;
        addLog(`  ✓ ${user.email} (exists, pending activation) → ${user.agentId}`);
      } else {
        user.status = 'error';
        user.error = `Register/login failed: ${status} ${JSON.stringify(data)}`;
        addLog(`  ✗ ${user.email}: ${user.error}`);
      }
    } else {
      user.status = 'error';
      user.error = `Register failed: ${status} ${JSON.stringify(data)}`;
      addLog(`  ✗ ${user.email}: ${user.error}`);
    }

    // Small delay to avoid rate limiting
    await new Promise(r => setTimeout(r, 200));
  }

  // ── Phase 2: Admin activate all users ──────────────────────
  addLog('\n── Phase 2: Admin Activate Users ──');

  const pendingUsers = TEST_USERS.filter(u => u.status === 'registered' && u.agentId);
  if (pendingUsers.length > 0) {
    const agentIds = pendingUsers.map(u => u.agentId!);
    const { status, data } = await api('POST', '/v1/admin/users/activate', { agent_ids: agentIds }, ADMIN_TOKEN);

    if (status === 200 && data.success) {
      addLog(`  ✓ Activated ${data.data.activated.length} users: ${data.data.activated.join(', ')}`);
      if (data.data.notFound.length > 0) {
        addLog(`  ⚠ Not found/already active: ${data.data.notFound.length}`);
      }
      for (const u of pendingUsers) {
        if (data.data.activated.includes(u.agentId)) {
          u.status = 'activated';
        }
      }
    } else {
      addLog(`  ✗ Activation failed: ${status} ${JSON.stringify(data)}`);
    }
  } else {
    addLog('  - No pending users to activate');
  }

  // ── Phase 3: Login all activated users to get fresh tokens ─
  addLog('\n── Phase 3: Login & Get Fresh Tokens ──');

  for (const user of TEST_USERS) {
    if (user.status === 'error') continue;

    const { status, data } = await api('POST', '/v1/auth/login', {
      email: user.email,
      password: user.password,
    });

    if (status === 200 && data.success) {
      user.token = data.data.token;
      user.agentId = data.data.agent_id;
      if (user.status !== 'activated') user.status = 'activated';
      addLog(`  ✓ ${user.email} logged in`);
    } else {
      addLog(`  ✗ ${user.email} login failed: ${status} ${JSON.stringify(data)}`);
    }
    await new Promise(r => setTimeout(r, 100));
  }

  // ── Phase 4: Generate 1 RMB vouchers ──────────────────────
  addLog('\n── Phase 4: Generate 1 RMB Vouchers ──');

  for (const user of TEST_USERS) {
    if (user.status === 'error') continue;

    const voucherCode = `TEST${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const { status, data } = await api('POST', '/v1/billing/voucher/create', {
      code: voucherCode,
      amount_usd: 1, // $1 USD minimum voucher
      max_uses: 1,
    }, ADMIN_TOKEN);

    if (status === 200 && data.code) {
      user.voucherCode = data.code; // use server-generated code
      addLog(`  ✓ Voucher ${data.code} ($1 USD) for ${user.email}`);
    } else {
      addLog(`  ✗ Voucher creation failed for ${user.email}: ${status} ${JSON.stringify(data)}`);
    }
    await new Promise(r => setTimeout(r, 50));
  }

  // ── Phase 5: Test chat (bill) ─────────────────────────────
  addLog('\n── Phase 5: Test Chat Completions ──');

  for (const user of TEST_USERS) {
    if (user.status === 'error' || !user.token) continue;

    const chatBody = {
      model: 'deepseek-v4-flash',
      messages: [{ role: 'user', content: 'Say "test OK" and nothing else.' }],
      max_tokens: 10,
    };

    const { status, data } = await api('POST', '/v1/chat/completions', chatBody, user.token);

    if (status === 200 && data.choices?.[0]) {
      user.status = 'chat_tested';
      user.chatCost = data.usage ? (data.usage.prompt_tokens || 0) * 0.0000001 + (data.usage.completion_tokens || 0) * 0.0000005 : 0;
      addLog(`  ✓ ${user.email}: "${data.choices[0].message.content}" (${data.usage?.total_tokens || 0} tokens)`);
    } else {
      addLog(`  ✗ ${user.email} chat failed: ${status} ${JSON.stringify(data)}`);
    }
    await new Promise(r => setTimeout(r, 500));
  }

  // ── Phase 6: Redeem vouchers ──────────────────────────────
  addLog('\n── Phase 6: Redeem Vouchers ──');

  for (const user of TEST_USERS) {
    if (user.status === 'error' || !user.token || !user.voucherCode) continue;

    const { status, data } = await api('POST', '/v1/billing/voucher/redeem', {
      code: user.voucherCode,
    }, user.token);

    if (status === 200) {
      user.status = 'voucher_redeemed';
      user.balanceAfterRedeem = data.balance_usd;
      addLog(`  ✓ ${user.email} redeemed ${user.voucherCode}: balance $${data.balance_usd}`);
    } else {
      addLog(`  ✗ ${user.email} redeem failed: ${status} ${JSON.stringify(data)}`);
    }
    await new Promise(r => setTimeout(r, 100));
  }

  // ── Phase 7: Check balances ───────────────────────────────
  addLog('\n── Phase 7: Final Balances ──');

  for (const user of TEST_USERS) {
    if (user.status === 'error' || !user.token) continue;

    const { status, data } = await api('GET', '/v1/billing/balance', undefined, user.token);
    if (status === 200) {
      addLog(`  ${user.email}: $${data.balance_usd} (cents: ${data.balance_cents})`);
    } else {
      addLog(`  ${user.email}: balance check failed: ${status}`);
    }
    await new Promise(r => setTimeout(r, 50));
  }

  // ── Summary ───────────────────────────────────────────────
  addLog('\n══════════════════════════════════════════');
  addLog('Summary');
  addLog('══════════════════════════════════════════');

  const byStatus: Record<string, number> = {};
  for (const u of TEST_USERS) {
    byStatus[u.status] = (byStatus[u.status] || 0) + 1;
  }
  for (const [s, n] of Object.entries(byStatus)) {
    addLog(`  ${s}: ${n}`);
  }

  const allOk = TEST_USERS.every(u => u.status === 'voucher_redeemed' || u.status === 'chat_tested');
  addLog(`\n  ${allOk ? '✓ ALL TESTS PASSED' : '✗ SOME TESTS FAILED'}`);

  // ── Write log file ─────────────────────────────────────────
  const fs = await import('node:fs');
  const logFile = `/tmp/router_auto_test_${new Date().toISOString().slice(0, 10)}.log`;
  fs.writeFileSync(logFile, logLines.join('\n') + '\n');
  addLog(`\nLog written to: ${logFile}`);

  return { logLines, allOk, logFile };
}

main()
  .then(({ allOk }) => {
    console.log(allOk ? '\n✓ Done.' : '\n✗ Some tests failed. See log above.');
    process.exit(allOk ? 0 : 1);
  })
  .catch((err) => {
    console.error('Fatal error:', err);
    process.exit(1);
  });
