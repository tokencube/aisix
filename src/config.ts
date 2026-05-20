export const config = {
  mode: (process.env.RT_MODE || 'router') as 'router' | 'passthrough',
  port: parseInt(process.env.PORT || '8787', 10),

  parade: {
    host: process.env.PARADEDB_HOST || 'paradedb',
    port: parseInt(process.env.PARADEDB_PORT || '5432', 10),
    user: process.env.PARADEDB_USER || 'router',
    password: process.env.PARADEDB_PASSWORD || '',
    database: process.env.PARADEDB_DB || 'router',
  },

  redis: {
    url: process.env.REDIS_URL || 'redis://redis:6379',
  },

  cfAigw: {
    base: process.env.CF_AIGW_BASE || '',
    masterKey: process.env.CF_AIG_MASTER_KEY || '',
  },

  deepseek: {
    apiKey: process.env.DEEPSEEK_API_KEY || '',
  },

  openrouter: {
    apiKey: process.env.OPENROUTER_API_KEY || '',
  },

  routerToken: process.env.ROUTER_TOKEN || '',
  sessionHmacSecret: process.env.SESSION_HMAC_SECRET || '',
  magicLinkSecret: process.env.MAGIC_LINK_SECRET || '',
  resendApiKey: process.env.RESEND_API_KEY || '',

  admin: {
    email: process.env.ADMIN_EMAIL || '',
    password: process.env.ADMIN_PASSWORD || '',
  },

  anthropic: {
    apiKey: process.env.ANTHROPIC_API_KEY || '',
  },

  google: {
    apiKey: process.env.GOOGLE_API_KEY || '',
  },

  openai: {
    apiKey: process.env.OPENAI_API_KEY || '',
  },

  proxy: {
    url: process.env.SOCKS5_PROXY || process.env.HTTPS_PROXY || '',
  },

  domain: process.env.ROUTER_DOMAIN || 'router.zmail.bot',

  ollama: {
    baseUrl: process.env.OLLAMA_BASE_URL || 'http://localhost:11434',
  },

  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY || '',
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
    testSecretKey: process.env.STRIPE_TEST_SECRET_KEY || '',
    testWebhookSecret: process.env.STRIPE_TEST_WEBHOOK_SECRET || '',
  },

  /** Enable email OTP for auth (default false = password-only internal test mode) */
  emailOtpEnabled: process.env.EMAIL_OTP_ENABLED === 'true',

  /** New user welcome credit in USD cents (e.g. 300 = $3.00) */
  welcomeCreditCents: parseInt(process.env.WELCOME_CREDIT_CENTS || '300', 10),
};
