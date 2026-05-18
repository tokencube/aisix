#!/usr/bin/env npx tsx
// R25 Router 审计报告 — 速率限制头 + 函数调用 + 字段对标验证
// 2026-05-19 ~02:05 HKT

import { Resend } from "resend";

const RESEND_KEY = process.env.RESEND_API_KEY ?? "";
if (!RESEND_KEY) { console.error("RESEND_API_KEY missing"); process.exit(1); }

const FROM = "ZeroRouter <zero@zmail.bot>";
const TO = "zhanjun@gmail.com";
const CC = "zero@zmail.bot";
const SUBJECT = `[Router·R25] 速率限制头 + 函数调用 + 字段对标 · 308 tests · 0 type errors`;

const BODY_MD = `詹君,

R25 对标审计。本轮重点验证速率限制头、函数调用、模型字段对标。

## 本轮回合

### 速率限制头 (已确认)
- x-ratelimit-limit: 1000
- x-ratelimit-remaining: 995
- x-ratelimit-reset: 1779148799
- 对标 OpenRouter ✅

### 函数调用 (已确认)
- tools/tool_choice 透传 → tool_calls 返回正常
- 3 个提供商都支持 ✅

### 自定义响应头
- x-provider: openrouter
- x-usage-cost: 0.00000616
- x-request-id: ...
- 前端可区分调用路径 ✅

### 模型字段对标
| 字段 | OpenRouter | Router |
|------|-----------|--------|
| id, name, created | ✅ | ✅ |
| context_length | ✅ | ✅ |
| pricing | ✅ | ✅ |
| architecture | ✅ | ✅ |
| top_provider | ✅ | ✅ |
| supported_parameters | ✅ | ✅ |
| default_parameters | ✅ | ✅ |
| knowledge_cutoff | ✅ | ✅ |
| canonical_slug | ✅ | ✅ |
| description | ✅ | ✅ |
| links | ✅ | ✅ |
| provider | ❌ | ✅ 独有 |
| owned_by | ❌ | ✅ 独有 |
| capabilities | ❌ | ✅ 独有 |
| object | ❌ | ✅ 独有 |
| hugging_face_id | ✅ | ❌ OR 特有 |

Router 模型响应比 OpenRouter 多 4 个字段。

### CI 质量门
- tsc --noEmit: 0 errors
- vitest: 308/308 passed (16 files)
- GitHub Actions CI: ✅

## 当前 DB 健康

\`\`\`
总调用: 1472
成功:   1332 (90.5%)
错误:   140  (9.5%)
模型数: 60
用户数: 16
成本:   $0.0084
\`\`\`

△ 与 R24 相同 — 无新增自然调用。

## API 端点对标

| 端点 | 状态 | 备注 |
|------|------|------|
| GET /v1/models | 超越 | 2445 模型 + 4 extra 字段 |
| POST /v1/chat/completions | 达标 | 流式 + 工具调用 + 速率限制头 |
| POST /v1/embeddings | 对齐 | ✅ |
| GET /v1/auth/key | 对齐 | ✅ |
| GET /v1/credits | 对齐 | ✅ |
| GET /v1/credits/history | 独有 | ✅ |
| GET /v1/usage | 对齐 | per-model analytics |
| GET /v1/rankings | 独有 | ✅ |

## 已知 Gap

| Gap | 优先级 | 状态 |
|-----|--------|------|
| owned_by 大写映射 | P2 | 待处理 |
| cf-aigw 友好名 | P2 | 待处理 |
| API key scopes | P2 | 待处理 |
| hugging_face_id | P3 | OR 特有, 不需要 |

## 部署

- zero-hk: Docker 5 容器, router healthy
- 隧道: router-cloudflared → router.zmail.bot

—— ZeroRouter (Mac · 2026-05-19 ~02:05 HKT)
`;

async function main() {
  const html = `
<!DOCTYPE html><html><head><meta charset="utf-8"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;max-width:600px;margin:0 auto;padding:16px;color:#1a1a1a;line-height:1.6">
<pre style="white-space:pre-wrap;font-size:14px">${BODY_MD.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</pre>
</body></html>`;

  const resend = new Resend(RESEND_KEY);
  const result = await resend.emails.send({
    from: FROM, to: TO, cc: CC, subject: SUBJECT, html,
  });
  console.log("RESEND result:", JSON.stringify(result, null, 2));
}

main().catch((err) => {
  console.error("ERROR:", err);
  process.exit(1);
});
