import {
  pgTable,
  text,
  integer,
  bigint,
  real,
  boolean,
  timestamp,
  serial,
  bigserial,
  jsonb,
  index,
  date,
} from 'drizzle-orm/pg-core';

// ── Tables ────────────────────────────────────────────────────

export const users = pgTable('users', {
  agentId: text('agent_id').primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash'),
  balanceUsd: real('balance_usd').notNull().default(0),
  balanceCents: bigint('balance_cents', { mode: 'bigint' }).notNull().default(0n),
  activated: boolean('activated').notNull().default(false),
  banned: boolean('banned').notNull().default(false),
  displayName: text('display_name'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const apiKeys = pgTable('api_keys', {
  keyHash: text('key_hash').primaryKey(),
  keyPrefix: text('key_prefix').notNull(),
  agentId: text('agent_id')
    .notNull()
    .references(() => users.agentId),
  label: text('label'),
  scopes: text('scopes').array().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
});

export const llmLogs = pgTable(
  'llm_logs',
  {
    id: serial('id').primaryKey(),
    agentId: text('agent_id').notNull(),
    model: text('model').notNull(),
    provider: text('provider').notNull(),
    promptTokens: integer('prompt_tokens').notNull().default(0),
    completionTokens: integer('completion_tokens').notNull().default(0),
    totalTokens: integer('total_tokens').notNull().default(0),
    costUsd: real('cost_usd').notNull().default(0),
    latencyMs: integer('latency_ms').notNull().default(0),
    status: text('status').notNull().default('success'),
    errorMessage: text('error_message'),
    keyHash: text('key_hash'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_llm_logs_agent_id').on(table.agentId),
    index('idx_llm_logs_created_at').on(table.createdAt),
    index('idx_llm_logs_key_hash').on(table.keyHash),
  ],
);

export const otpCodes = pgTable('otp_codes', {
  emailHash: text('email_hash').primaryKey(),
  codeHash: text('code_hash').notNull(),
  agentId: text('agent_id'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const providerState = pgTable('provider_state', {
  provider: text('provider').primaryKey(),
  enabled: boolean('enabled').notNull().default(true),
  lastError: text('last_error'),
  lastErrorAt: timestamp('last_error_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const rateLimits = pgTable('rate_limits', {
  agentId: text('agent_id').primaryKey(),
  dailyCalls: integer('daily_calls').notNull().default(0),
  date: date('date').notNull().defaultNow(),
  maxDaily: integer('max_daily').notNull().default(1000),
});

export const transactions = pgTable(
  'transactions',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    agentId: text('agent_id').notNull(),
    kind: text('kind').notNull(),
    amountCents: bigint('amount_cents', { mode: 'bigint' }).notNull(),
    balanceAfterCents: bigint('balance_after_cents', { mode: 'bigint' }).notNull(),
    ref: text('ref'),
    metadata: jsonb('metadata').default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_tx_agent_id').on(table.agentId),
    index('idx_tx_created_at').on(table.createdAt),
  ],
);

export const vouchers = pgTable('vouchers', {
  code: text('code').primaryKey(),
  amountCents: bigint('amount_cents', { mode: 'bigint' }).notNull(),
  maxUses: integer('max_uses'),
  usedCount: integer('used_count').notNull().default(0),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdBy: text('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
