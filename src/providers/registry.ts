import type { Provider } from './types.js';
import { cfAigwProvider } from './cf-aigw.js';
import { deepseekProvider } from './deepseek.js';
import { ollamaProvider } from './ollama.js';
import { openrouterProvider } from './openrouter.js';
import { logger } from '../lib/logger.js';

const providers = new Map<string, Provider>();

export function registerProvider(p: Provider): void {
  providers.set(p.name, p);
  logger.info(`Provider registered: ${p.name}`);
}

export function getProvider(name: string): Provider | undefined {
  return providers.get(name);
}

export function listProviders(): string[] {
  return [...providers.keys()];
}

// Register built-in providers on import
registerProvider(cfAigwProvider);
registerProvider(deepseekProvider);
registerProvider(ollamaProvider);
registerProvider(openrouterProvider);
