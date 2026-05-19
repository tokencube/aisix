import { allowRequest } from './circuit_breaker.js';
import { logger } from './logger.js';

/** Weighted provider entry for a model */
export interface ProviderWeight {
  name: string;
  weight: number; // relative weight (e.g. 70 vs 30 = 70% vs 30%)
}

/**
 * Total weight of all healthy providers. Returns 0 if all are unhealthy.
 */
function healthyWeight(providers: ProviderWeight[]): number {
  let total = 0;
  for (const p of providers) {
    if (allowRequest(p.name)) total += p.weight;
  }
  return total;
}

/**
 * Select a provider using weighted random selection.
 * Unhealthy providers (circuit open) are skipped.
 * Returns undefined if all providers are unhealthy.
 */
export function selectProvider(providers: ProviderWeight[]): ProviderWeight | undefined {
  if (providers.length === 0) return undefined;

  // If only one provider, return it (even if unhealthy — caller handles fallback)
  if (providers.length === 1) return providers[0];

  const total = healthyWeight(providers);
  if (total === 0) return undefined; // all unhealthy

  let r = Math.random() * total;
  for (const p of providers) {
    if (!allowRequest(p.name)) continue;
    r -= p.weight;
    if (r <= 0) {
      logger.debug(`LB: selected ${p.name} (weight=${p.weight}, total=${total})`);
      return p;
    }
  }

  // Fallback: return last healthy provider
  for (const p of [...providers].reverse()) {
    if (allowRequest(p.name)) return p;
  }
  return undefined;
}
