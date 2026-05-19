import { pgPool } from '../db/pool.js';
import { logger } from './logger.js';

// Circuit breaker states
const CLOSED = 'closed';     // healthy — requests flow normally
const OPEN = 'open';         // unhealthy — fail fast, no requests
const HALF_OPEN = 'half_open'; // probing — allow one test request

type CircuitState = typeof CLOSED | typeof OPEN | typeof HALF_OPEN;

interface CircuitEntry {
  state: CircuitState;
  failures: number;
  lastFailureAt: number;
  openedAt: number;
  halfOpenAt: number;
}

const circuits = new Map<string, CircuitEntry>();

const FAILURE_THRESHOLD = parseInt(process.env.CB_FAILURE_THRESHOLD || '5', 10);
const COOLDOWN_MS = parseInt(process.env.CB_COOLDOWN_MS || '30000', 10);
const HALF_OPEN_TIMEOUT_MS = parseInt(process.env.CB_HALF_OPEN_TIMEOUT_MS || '10000', 10);

function getCircuit(provider: string): CircuitEntry {
  let c = circuits.get(provider);
  if (!c) {
    c = { state: CLOSED, failures: 0, lastFailureAt: 0, openedAt: 0, halfOpenAt: 0 };
    circuits.set(provider, c);
  }
  return c;
}

function transitionTo(c: CircuitEntry, state: CircuitState): void {
  const prev = c.state;
  c.state = state;
  if (state === OPEN) {
    c.openedAt = Date.now();
  } else if (state === HALF_OPEN) {
    c.halfOpenAt = Date.now();
  } else if (state === CLOSED) {
    c.failures = 0;
    c.openedAt = 0;
    c.halfOpenAt = 0;
  }
  if (prev !== state) {
    logger.info({ provider: 'circuit_breaker', prev, state }, 'circuit state change');
  }
}

/** Persist provider state to the database for admin visibility. */
async function persistState(provider: string, state: CircuitState, lastError?: string): Promise<void> {
  try {
    await pgPool.query(
      `INSERT INTO provider_state (provider, enabled, last_error, last_error_at, updated_at)
       VALUES ($1, $2, $3, CASE WHEN $3 IS NOT NULL THEN NOW() ELSE NULL END, NOW())
       ON CONFLICT (provider) DO UPDATE SET
         enabled = $2,
         last_error = CASE WHEN $3 IS NOT NULL THEN $3 ELSE provider_state.last_error END,
         last_error_at = CASE WHEN $3 IS NOT NULL THEN NOW() ELSE provider_state.last_error_at END,
         updated_at = NOW()`,
      [provider, state !== OPEN, lastError || null],
    );
  } catch {
    // provider_state table may not exist yet in all environments
  }
}

/**
 * Called before each request. Returns true if the circuit allows the request.
 *
 * - CLOSED → allow
 * - OPEN + cooldown elapsed → transition to HALF_OPEN, allow (probe)
 * - OPEN + cooldown not elapsed → reject (fail fast)
 * - HALF_OPEN + timeout not elapsed → reject (already probing or probe failed, wait)
 * - HALF_OPEN + timeout elapsed → allow (retry probe)
 */
export function allowRequest(provider: string): boolean {
  const c = getCircuit(provider);

  if (c.state === CLOSED) return true;

  if (c.state === OPEN) {
    const elapsed = Date.now() - c.openedAt;
    if (elapsed >= COOLDOWN_MS) {
      transitionTo(c, HALF_OPEN);
      return true;
    }
    return false;
  }

  if (c.state === HALF_OPEN) {
    const elapsed = Date.now() - c.halfOpenAt;
    if (elapsed >= HALF_OPEN_TIMEOUT_MS) {
      return true;
    }
    return false;
  }

  return true;
}

/**
 * Called after a successful request. Resets the circuit to CLOSED.
 */
export function recordSuccess(provider: string): void {
  const c = getCircuit(provider);
  if (c.state !== CLOSED) {
    transitionTo(c, CLOSED);
    persistState(provider, CLOSED).catch(() => {});
  } else {
    c.failures = 0;
  }
}

/**
 * Called after a failed request. Increments failure count.
 * Transitions to OPEN if threshold is reached.
 */
export function recordFailure(provider: string, error?: string): void {
  const c = getCircuit(provider);
  c.failures++;
  c.lastFailureAt = Date.now();

  if (c.state === HALF_OPEN) {
    transitionTo(c, OPEN);
    persistState(provider, OPEN, error).catch(() => {});
    return;
  }

  if (c.failures >= FAILURE_THRESHOLD && c.state === CLOSED) {
    transitionTo(c, OPEN);
    persistState(provider, OPEN, error).catch(() => {});
  }
}

/** Return current circuit state for admin/diagnostics. */
export function circuitStatus(provider: string): CircuitEntry {
  return { ...getCircuit(provider) };
}

/** Return all circuit states. */
export function allCircuitStatuses(): Record<string, CircuitEntry> {
  const result: Record<string, CircuitEntry> = {};
  for (const [k, v] of circuits) {
    result[k] = { ...v };
  }
  return result;
}

/** Reset a circuit to CLOSED (for admin override). */
export function resetCircuit(provider: string): void {
  const c = getCircuit(provider);
  transitionTo(c, CLOSED);
  persistState(provider, CLOSED).catch(() => {});
}

/** Check if provider is healthy (circuit not OPEN). */
export function isHealthy(provider: string): boolean {
  return getCircuit(provider).state !== OPEN;
}
