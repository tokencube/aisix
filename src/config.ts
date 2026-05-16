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

  routerToken: process.env.ROUTER_TOKEN || '',
  sessionHmacSecret: process.env.SESSION_HMAC_SECRET || '',
  magicLinkSecret: process.env.MAGIC_LINK_SECRET || '',
  resendApiKey: process.env.RESEND_API_KEY || '',
};
