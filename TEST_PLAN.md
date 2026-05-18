# Router Test & QA Plan — 100% Coverage Target

## Module IO Contracts

Each module below has a clearly defined input/output contract. Tests verify the contract and nothing else.

### Tier 1 — Pure Logic (unit test · mock-free)

| Module | Input | Output | Contract |
|--------|-------|--------|----------|
| `lib/sha256.ts` | `string` | `string` (hex hash) | `sha256hex("abc")` → deterministic 64-char hex. `sha256hexShort("abc")` → 16-char hex. |
| `lib/password.ts` | `string` password | `string` hash + `verify(password, hash): boolean` | `hashPassword` returns `$2b$...` bcrypt string. `verifyPassword` returns `true` for correct password, `false` for wrong. `true` for pre-bcrypt hex prefix. |
| `lib/retry.ts` | `fn: () => Promise<T>, opts: { attempts, onStatusCodes, backoff }` | `Promise<T>` or last error | Retries fn on transient status codes only (429/502/503). Exponential backoff. Max `attempts` tries. |
| `lib/model-registry.ts` | file I/O (`models.json`, `models-disabled.json`) | `Record<string, ModelSpec>` | `getModel(id)` returns spec or undefined. `getModelList()` returns non-disabled model IDs. `disableModels(ids)` persists to JSON. `calcModelCost(id, prompt, completion)` returns numeric cost. |
| `providers/types.ts` | — | TypeScript types | `ProviderConfig`, `ChatResult`, `ChatRequest` interfaces. |

### Tier 2 — Infrastructure (integration test · real deps)

| Module | Input | Output | Contract |
|--------|-------|--------|----------|
| `lib/redis.ts` | `REDIS_URL` env | `Redis` client or null | `connectRedis()` returns client or null on failure. `getRedis()` returns cached client. |
| `lib/logger.ts` | `string` message + optional `Record<string,unknown>` | console output | `logger.info/error/warn` writes to stdout with timestamp. Never throws. |
| `lib/email.ts` | `{ to, subject, html }` | Resend API response | `sendEmail()` returns Resend ID on success. Throws on Resend error. |
| `db/pool.ts` | `pg.Pool` config from env | `pg.Pool` instance | `pgPool` is a `pg.Pool`. `runMigrations()` creates tables if not exist (idempotent). `seedAdminUser()` upserts admin. |

### Tier 3 — Providers (contract test · mock upstream)

| Module | Input | Output | Contract |
|--------|-------|--------|----------|
| `providers/cf-aigw.ts` | `ChatRequest { model, messages, stream?, ... }` | `ChatResult { content, usage, model, ... }` | Non-stream: returns single result. Stream: returns `AsyncIterable<ChatChunk>`. Error: maps provider errors to OpenAI format. |
| `providers/deepseek.ts` | same as cf-aigw | same shape | DeepSeek API compatible. |
| `providers/openrouter.ts` | same as cf-aigw | same shape | OpenRouter API compatible. |
| `providers/registry.ts` | config + request | delegates to provider | `getProvider(name)` returns provider instance. `routeToProvider()` routes by model. |

### Tier 4 — Middleware (unit test)

| Module | Input | Output | Contract |
|--------|-------|--------|----------|
| `middleware/auth.ts` | Hono `Context` + `Authorization` header | sets `auth` on context or returns 401 | Auth chain: router_token → api_key → session cookie. Each method sets `authUser: { agentId, auth_method, email? }` on context. `getAuth(c)` returns it. |

### Tier 5 — API Routes (integration test · real DB)

| Route Group | Key Endpoints | Contract |
|-------------|---------------|----------|
| `routes/auth.ts` | POST `/v1/auth/otp/send`, POST `/v1/auth/otp/verify`, POST `/v1/auth/admin/login` | OTP sent → stored in DB → verify returns session token. Admin login returns session token for admin email. |
| `routes/models.ts` | GET `/v1/models`, GET `/v1/models/:id` | Returns OpenAI-compatible `{ object: "list", data: [...] }` and `{ object: "model", id, ... }`. No auth. |
| `routes/chat.ts` | POST `/v1/chat/completions` | Auth required. Body: `{ model, messages }`. Returns OpenAI-compatible `{ id, object, choices, usage }`. Supports `stream: true`. Records to `llm_logs`. |
| `routes/apikeys.ts` | GET/POST/DELETE `/v1/apikeys` | Auth required. Create: returns key once, stores hash. List: returns prefixes + metadata. Delete: revokes. |
| `routes/me.ts` | GET `/v1/me` | Auth required. Returns `{ agent_id, email, balance_cents, active }`. |
| `routes/logs.ts` | GET `/v1/logs` | Auth required. Returns paginated `llm_logs`. |
| `routes/rankings.ts` | GET `/v1/rankings` | Auth required. Returns model usage stats (7 days). |
| `routes/admin.ts` | GET/POST admin CRUD | Admin auth only. Stats, users (activate/reject/ban/unban/edit), models (disable/enable/rename/custom), providers, health, recharge, vouchers, log stats. |
| `routes/billing.ts` | Stripe + voucher endpoints | Auth required. Checkout, portal, voucher redeem. |
| `routes/anthropic.ts` | POST `/v1/messages` | API key auth. Anthropic-compatible endpoint. |

### Tier 6 — HTML Pages (E2E test)

| Page | Route | Contract |
|------|-------|----------|
| Home | GET `/` | Returns HTML with model list, login modal, nav. No auth. |
| Playground | GET `/playground` | Returns HTML with chat UI. |
| Rankings | GET `/rankings` | Returns HTML with rankings table. |
| Billing | GET `/billing` | Returns HTML with billing UI. |
| Admin | GET `/admin` | Returns HTML with admin login + dashboard (5 tabs). |
| Docs | GET `/docs` | Returns Scalar API reference. |
| OpenAPI | GET `/openapi.json` | Returns valid OpenAPI 3.1.0 JSON. |

---

## Test Requirements Per Module

### Unit Tests (vitest, no external deps)

```
tests/unit/
├── sha256.test.ts        — sha256hex, sha256hexShort (deterministic output)
├── password.test.ts      — hashPassword, verifyPassword
├── retry.test.ts         — retry helper (mock fn that fails N times)
├── model-registry.test.ts — getModel, getModelList, calcModelCost, disable/enable
├── auth-middleware.test.ts — authMiddleware with mocked context
├── providers/
│   ├── registry.test.ts  — provider registry
│   └── types.test.ts     — type construction tests
└── routes/
    ├── models.test.ts    — list/get model responses
    ├── auth.test.ts      — OTP send/verify, admin login
    ├── apikeys.test.ts   — CRUD + mask
    ├── me.test.ts        — user profile
    ├── logs.test.ts      — pagination
    ├── rankings.test.ts  — stats aggregation
    ├── admin.test.ts     — all 15+ admin CRUD operations
    └── billing.test.ts   — checkout, portal, voucher redeem
```

### Integration Tests (vitest, real DB/Redis)

```
tests/integration/
├── db-pool.test.ts       — migrations idempotent, seedAdminUser
├── redis.test.ts         — connect, ping, set/get
├── email.test.ts         — send email (skip if no RESEND_API_KEY)
├── auth-flow.test.ts     — full OTP send→verify→session token
├── chat.test.ts          — real chat completion + llm_log insert
├── admin-crud.test.ts    — full admin flow: login→stats→users→recharge→vouchers
└── billing.test.ts       — voucher redeem flow
```

### E2E Tests (Playwright)

```
tests/e2e/
├── router.spec.ts        — existing 15 tests (keep + expand)
├── admin.spec.ts         — admin page login + all tabs + CRUD
└── pages.spec.ts         — homepage, playground, rankings, billing, docs pages
```

---

## Coverage Targets

| Tier | Target | Measurement |
|------|--------|-------------|
| Pure logic (sha256, password, retry, types) | 100% | vitest coverage (lines + branches) |
| Model registry | 100% | vitest coverage |
| Auth middleware | 100% | vitest coverage |
| Providers (cf-aigw, deepseek, openrouter) | 90%+ | vitest + mock upstream |
| Route handlers (all API routes) | 90%+ | vitest + test DB |
| HTML pages | E2E only | Playwright |
| Migration + seed | 100% | integration test |

**Overall target: 100% on logical code, 90%+ on IO-bound code, E2E for UI.**

---

## CI/CD Enforcement

### Pre-commit Hook

```bash
# .husky/pre-commit — appended
npx tsc --noEmit || exit 1
npx vitest run --reporter=verbose || exit 1
```

### CI (GitHub Actions or local post-deploy)

```yaml
# .github/workflows/test.yml
tests:
  - name: Type check
    run: npx tsc --noEmit
  - name: Unit + Integration tests
    run: npx vitest run --coverage
  - name: E2E tests (remote)
    run: npx playwright test --config=playwright.config.ts
    env:
      ROUTER_BASE_URL: https://router.zmail.bot
```

### Coverage Gate

```
# vitest.config.ts thresholds
coverage:
  lines: 90
  branches: 85
  functions: 90
  statements: 90
```

### Post-Deploy Smoke (existing)

```
npx tsx src/scripts/deploy_postcheck.ts  — contract drift
npx tsx src/scripts/smoke_consistency.ts  — identity agreement
```

---

## Execution Order

1. Write unit tests for pure logic (sha256, password, retry)
2. Write unit tests for model-registry
3. Write unit tests for auth middleware
4. Write unit + integration tests for route handlers
5. Write E2E tests for admin page + other pages
6. Wire CI/CD (pre-commit + coverage gate)
7. Run full suite, fix any gaps, target 100%
