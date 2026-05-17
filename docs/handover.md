# Router Handover — Production Readiness Audit & Gap List

**Written:** 2026-05-17  
**Status:** 生产可用 (15/15 E2E passing) — 未完待续  
**对标:** OpenRouter.ai

---

## 1. 当前状态概览

### 1.1 部署

| 项目 | 状态 |
|------|------|
| zero-hk Docker (router + ParadeDB v0.18.9-pg17 + Redis 7-alpine) | ✅ 3/3 healthy |
| CF Tunnel `router.zmail.bot` → zero-hk:8787 | ✅ LIVE |
| Health: `GET /health` → `{"status":"ok","mode":"router"}` | ✅ 200 |
| E2E tests (Playwright, 15 cases) | ✅ 15/15 pass |

### 1.2 源码 (9075c20)

```
tokencube/router/
  src/
    index.ts              — Hono entry: X-Request-ID, access log, route mount
    config.ts             — Env config (RT_MODE, ParadeDB, Redis, keys)
    middleware/auth.ts    — 3-tier auth: router_token / zb_ apikey / session
    providers/            — cf-aigw, deepseek, openrouter (Provider interface)
    routes/chat.ts        — POST /v1/chat/completions (stream + non-stream)
    routes/models.ts      — GET /v1/models + /models/:id (enriched)
    routes/auth.ts        — OTP send/verify (email magic code)
    routes/apikeys.ts     — Create/list/delete zb_ API keys
    routes/me.ts          — User profile, balance, usage
    routes/logs.ts        — LLM call history query
    routes/rankings.ts    — Model rankings from aggregated logs
    routes/admin.ts       — Admin health, failover toggle
    lib/model-registry.ts — Registry from src/data/models.json
    lib/redis.ts, logger.ts, sha256.ts, email.ts, password.ts
    db/pool.ts            — ParadeDB connection + migrations + admin seed
    data/models.json      — Static model definitions (DeepSeek V4 family)
  tests/
    e2e/router.spec.ts    — 15 Playwright tests
  docker-compose.yaml     — 3-service stack
  Dockerfile              — Node 22
```

### 1.3 已到位的 OpenRouter 对标能力

- OpenAI-compatible `/v1/chat/completions` (streaming + non-streaming)
- `/v1/models` with context_length, capabilities, pricing, description
- `X-Request-ID` header on all responses
- `X-RateLimit-Remaining` / `X-RateLimit-Limit` headers (1000/day per key)
- `X-Usage-Cost` header (8-decimal USD per call)
- Structured error format: `{ error: { message, code } }`
- Per-user balance deduction from ParadeDB
- Multi-provider routing (CF AI Gateway → DeepSeek V4 Pro canonical)
- zb_ API key format (prefix + SHA256 hash)
- OTP email authentication via Resend

---

## 2. 已知缺口 (TODO)

### 2.1 P0 — Landing Page (路由器主页)

**当前:** `GET /` → 404 (Hono 没有根路由)

**目标:** 对标 openrouter.ai 的主页：
```
GET / → 模型列表页 + 注册/登录入口 + Chat Box (playground)
```

**需要:**
- `src/routes/home.ts` — SSR 渲染或静态 HTML
- 模型列表（调用 getModelList()，渲染 pricing 表格）
- Login form (OTP email 发送)
- Register form
- Chat box（文本区 + 模型选择下拉 + 发送按钮 → POST /v1/chat/completions）

**技术选型:** 纯 HTML template literals（Zero style，无 React），或者用 Hono JSX。

### 2.2 P1 — LiteLLM 兼容

LiteLLM 的 model_prices_and_context_window.json (https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json) 是 OpenRouter 模型注册的事实标准。

**目标:**
1. `npm run models:sync` 脚本 — fetch LiteLLM JSON → merge 到 `src/data/models.json`
2. 字段映射: `max_tokens` → our `max_output_tokens`, `input_cost_per_token` → 除 1e6
3. 保留 `src/data/models-custom.json` 作为自定义模型 overlay（不被 sync 覆盖）
4. ModelRegistry merge 顺序: LiteLLM base → custom overlay → static fallback

**结构:**
```json
// LiteLLM fields we care about
{
  "deepseek-chat": {         // → our model id
    "litellm_provider": "deepseek",
    "max_tokens": 8192,      // → max_output_tokens
    "max_input_tokens": 131072,
    "input_cost_per_token": 2e-7,
    "output_cost_per_token": 1.1e-6,
    "supports_vision": false,
    "supports_function_calling": true,
    "supports_tool_choice": true
  }
}
```

### 2.3 P1 — Portkey 模式吸收

**Portkey-AI/gateway** 是最好的生产级 Open Source AI Gateway。以下是值得吸收的模式：

| Pattern | Portkey 实现 | 我们怎么做 |
|---------|------------|-----------|
| **Load Balancing** | `strategy: round_robin / least_usage` | 简单 round-robin 已够，不急着做 |
| **Fallback Chains** | Primary → Secondary → Tertiary | 已有多 provider，加 `fallback: [provider1, provider2]` 到 model config |
| **Retry with Backoff** | `retry: { attempts: 3, onStatusCodes: [429, 502] }` | **缺失** — 当前无重试，上游故障直接 502 |
| **Caching** | Semantic cache + exact cache in Redis | **缺失** — 相同请求不应重复扣费 |
| **Guardrails** | 50+ pre-built (PII, toxicity, etc.) | 低优先级，等有用户再说 |
| **Virtual Keys** | API key → virtual key with budget | 我们的 zb_ key = virtual key，已有 agent_id 映射 |
| **Request/Response Transform** | Modify payload before/after | 低优先级 |

**建议立即实现的:**
1. **Retry** (~50 LoC): 对 429/502/503 自动重试 3 次，指数退避 1s/2s/4s
2. **Fallback** (~30 LoC): model config 加 `fallback_model: "deepseek-v4-flash"`，主模型故障降级

### 2.4 P2 — 自定义 Model 支持

已提示但在当前 registry 中未完成：
- `src/data/models-custom.json` for user-defined models
- Custom model 应可 override 任何字段（provider, pricing, context_length）
- API: `POST /v1/admin/models` 添加自定义模型（router_token only）

### 2.5 P2 — 管理能力

- Model list 应显示 "Source" 列 (LiteLLM sync / Custom / Static)
- Admin dashboard: `/admin` 显示 provider health + request stats
- 当前 admin routes 只有 basic health + failover toggle

### 2.6 P2 — 监控 & 可观测性

- `insertLlmLog` 写入 ParadeDB，但无 latency histogram / error rate tracking
- 应该加 Prometheus metrics 或至少 structured logging
- Rate limit 被拒绝时应记录为 `event_kind: ratelimit.exceeded`

---

## 3. 部署与运维

### 3.1 部署到 zero-hk

```bash
# 同步源码
rsync -avz --delete /tmp/router/ zero-hk-direct:/home/zhanjun/router/ \
  --exclude node_modules --exclude test-results --exclude .git

# 构建并启动
ssh zero-hk-direct "cd /home/zhanjun/router && docker compose build router && docker compose up -d"
```

### 3.2 健康检查

```bash
curl -s https://router.zmail.bot/health | jq
# {"status":"ok","mode":"router","ts":1778948454551}

ssh zero-hk-direct "cd /home/zhanjun/router && docker compose ps"
```

### 3.3 运行 E2E 测试

```bash
cd /tmp/router
npx playwright test --config=playwright.config.ts
# ROUTER_BASE_URL 默认 https://router.zmail.bot

# 本地测试（需本地 docker compose up）
ROUTER_BASE_URL=http://localhost:8787 npx playwright test --config=playwright.config.ts
```

### 3.4 查看日志

```bash
ssh zero-hk-direct "docker compose -f /home/zhanjun/router/docker-compose.yaml logs --tail=50 router"
```

---

## 4. 接口速查

```
Public:
  GET  /health                         → health check
  GET  /v1/models                      → model list (enriched)
  GET  /v1/models/:id                  → model detail
  POST /v1/auth/otp/send               → OTP send { email }
  POST /v1/auth/otp/verify             → OTP verify { email, code }

Auth required (Bearer token / zb_ key / session):
  POST /v1/chat/completions            → LLM call (OpenAI-compatible)
  GET  /v1/me                          → user info + balance
  POST /v1/apikeys                     → create API key
  GET  /v1/apikeys                     → list API keys
  DELETE /v1/apikeys/:hash             → revoke API key
  GET  /v1/logs?limit=50               → LLM call history
  GET  /v1/rankings                    → model rankings

Internal (router_token):
  GET  /v1/admin/health                → provider health status
  POST /v1/admin/models                → add custom model
```

### Auth 方式

| Header | 用途 |
|--------|------|
| `Authorization: Bearer <ROUTER_TOKEN>` | Zero→Router internal calls, no billing |
| `Authorization: Bearer zb_<sha256>` | User API key, balance deducted |
| `Cookie: session=<hmac>` | OTP login session |

---

## 5. 下一步建议 (实现顺序)

### Week 1: 主页 + LiteLLM 兼容

1. **Landing page** (`/` route): 模型列表 + 注册/登录 + chat box — 这是 router.zmail.bot 的门面
2. **LiteLLM sync** (`npm run models:sync`): fetch + merge → 模型列表立即扩大 1000+

### Week 2: 可靠性

3. **Retry** (429/502/503 → 3 retries, exponential backoff)
4. **Model fallback** (primary → backup model on failure)
5. **Response cache** (same prompt → cached response, skip billing)

### Week 3: Zero 集成

6. Zero `src/lib/llm.ts` → 替换为 thin fetch wrapper (~20 lines)
7. 删除 `zero-aigw/`, `apikey_v1.ts`, `mro_model_router.ts` 等
8. Zero E2E: 所有 LLM 调用走 router.zmail.bot

### 不断做

9. 每 30m 跑一轮 Chrome E2E，确保部署稳定
10. 比照 openrouter.ai 主页，逐步对齐 feature set

---

## 6. 环境变量参考

```bash
# .env (deployed on zero-hk)
RT_MODE=router
PORT=8787
ROUTER_DOMAIN=router.zmail.bot

# ParadeDB
PARADEDB_HOST=paradedb
PARADEDB_PORT=5432
PARADEDB_USER=router
PARADEDB_PASSWORD=<secret>
PARADEDB_DB=router

# Redis
REDIS_URL=redis://redis:6379

# CF AI Gateway (primary provider)
CF_AIGW_BASE=https://gateway.ai.cloudflare.com/v1/<account>/default
CF_AIG_MASTER_KEY=<secret>

# Direct provider keys (optional, for fallback)
DEEPSEEK_API_KEY=
OPENROUTER_API_KEY=

# Auth
ROUTER_TOKEN=<secret>           # Internal Zero→Router
SESSION_HMAC_SECRET=<secret>    # Session cookie HMAC
MAGIC_LINK_SECRET=<secret>      # OTP magic link

# Email (OTP)
RESEND_API_KEY=<secret>

# Admin seed
ADMIN_EMAIL=zhanjun@gmail.com
ADMIN_PASSWORD=<secret>
```
