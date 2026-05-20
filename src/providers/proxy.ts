import { config } from '../config.js';
import { ProxyAgent } from 'undici';

let _agent: ProxyAgent | undefined;
let _agentUrl: string | undefined;

function getProxyAgent(): ProxyAgent | undefined {
  const url = config.proxy?.url || '';
  if (!url) return undefined;
  if (_agent && url === _agentUrl) return _agent;
  _agent = new ProxyAgent(url);
  _agentUrl = url;
  return _agent;
}

/**
 * Returns a `fetch`-compatible function that routes through the configured
 * SOCKS5/HTTPS proxy when `SOCKS5_PROXY` or `HTTPS_PROXY` is set in config.
 */
export function createFetch(): typeof globalThis.fetch {
  const agent = getProxyAgent();
  if (!agent) return globalThis.fetch;

  return ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    // ProxyAgent is a Dispatcher — use undici's fetch which supports it
    return import('undici').then(({ fetch: uFetch }) =>
      uFetch(url, { ...init, dispatcher: agent } as any) as unknown as Response
    );
  }) as typeof globalThis.fetch;
}
