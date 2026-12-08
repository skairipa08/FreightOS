import { randomBytes, createHash } from 'node:crypto';

export const tokenDigest = (token: string) => createHash('sha256').update(token).digest('hex');

export function createToken(lifetimeMinutes: number) {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: tokenDigest(token), expiresAt: new Date(Date.now() + lifetimeMinutes * 60_000) };
}
