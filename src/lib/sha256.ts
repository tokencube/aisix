import { createHash, timingSafeEqual as cryptoTimingSafeEqual } from 'node:crypto';

export function sha256hex(input: string | Uint8Array): string {
  return createHash('sha256').update(input).digest('hex');
}

export function sha256hexShort(input: string, len = 16): string {
  return sha256hex(input).slice(0, len);
}

export function timingSafeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return cryptoTimingSafeEqual(bufA, bufB);
}
