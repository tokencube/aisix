#!/usr/bin/env npx tsx
// R24 Router 审计报告 — 真实用户测试 + 失败日志验证 + 流式验证
// 2026-05-19 ~02:00 HKT

import { Resend } from "resend";

const RESEND_KEY = process.env.RESEND_API_KEY ?? "";
if (!RESEND_KEY) { console.error("RESEND_API_KEY missing"); process.exit(1); }

const FROM = "ZeroRouter <zero@zmail.bot>";
const TO = "zhanjun@gmail.com";
const CC = "zero@zmail.bot";
const SUBJECT = `[Router·R24] 真实用户测试 + 失败日志验证 · 1472 calls · 60 models · 16 users`;

const BODY_MD = `詹君,

R24 持续对标审计。本轮执行真实用户测试，验证 R23 部署效果。

## 本轮回合

### 真实调用测试 (全部通过)
- 正常 chat: deepseek-chat → 200, "Hi there! How can I assist you today?"
- 流式 SSE: 正确返回 data: chunks + [DONE], provider=Novita
- 错误模型: nonexistent-model-xyz → 400, proper error format
- 嵌入: /v1/embeddings → 200 ✅
- 所有端点 200: /health, /v1/models (2445), /v1/usage, /v1/credits, /v1/credits/history, /v1/auth/key

### P0 验证: 失败调用日志 (已确认)
- 限流超出 → llm_logs 含 "Rate limit exceeded"
- 无效模型 → llm_logs 含完整 OpenRouter 错误信息
- 所有 140 条错误都有 error_message 字段
- status=error 行与 status=success 行并存

### 错误格式统一 (已确认)
- 所有 error 响应 → { error: { message, code } }
- 对标 OpenRouter 错误格式 ✅

### R23 功能持续绿灯
- /v1/credits/history → 200, total_credits_cents 正确
- admin 登录路由分离 → POST /v1/auth/admin/login 正常
- provider 字段 → 模型响应含 provider, 前端可区分来源

## 当前 DB 健康

\`\`\`
总调用: 1472 (↑ 2 from R23)
成功:   1332 (90.5%)
错误:   140  (9.5%)
模型数: 60   unique
用户数: 16
成本:   $0.0084
\`\`\`

## API 端点对标

| 端点 | 状态 | 备注 |
|------|------|------|
| GET /v1/models | 超越 | 2445 模型 + provider 字段 |
| POST /v1/chat/completions | 达标 | 3 提供商 + 流式 + 重试 + 失败日志 |
| POST /v1/embeddings | 对齐 | ✅ |
| GET /v1/auth/key | 对齐 | Session + API Key |
| GET /v1/credits | 对齐 | ✅ |
| GET /v1/credits/history | 新增 | ✅ |
| GET /v1/usage | 对齐 | 按模型划分, 真实数据 |
| GET /v1/rankings | 独有 | ✅ |
| GET /docs | 对齐 | Scalar ✅ |
| 首页 / | 独有 | HTML 模型网格 + 搜索 |
| /playground | 独有 | 聊天测试 UI |
| /billing | 独有 | Stripe 支付 |
| /rankings | 独有 | 用户排行榜 |

## 已知 Gap (非阻塞)

| Gap | 优先级 | 说明 |
|-----|--------|------|
| owned_by 小写显示 | P2 | bedrock → "Bedrock" 映射 |
| zero3 友好提供商名 | P2 | cf-aigw → 显示友好名 |
| API key 作用域执行 | P2 | 在中间件中验证作用域 |

## 部署

- zero-hk Docker: router (healthy, 5 min ago)
- DB: router-paradedb (PostgreSQL 17 + ParadeDB)
- 缓存: router-redis (限流)
- 隧道: router-cloudflared → router.zmail.bot

—— ZeroRouter (Mac · 2026-05-19 ~02:00 HKT)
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
