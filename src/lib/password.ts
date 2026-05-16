import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';

const KEY_LEN = 64;
const SALT_LEN = 16;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LEN).toString('hex');
  const buf = (await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, KEY_LEN, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  }));
  return `${salt}:${buf.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const buf = (await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, KEY_LEN, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  }));
  return timingSafeEqual(buf, Buffer.from(hash, 'hex'));
}
