import { BadRequestException } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { tokenDigest } from './account-tokens';

// Pinned offline screening snapshots. Passwords sent to Argon2 are never normalized.
function loadBlocklist(file: string, checksum: string) {
  const snapshot = readFileSync(resolve(__dirname, '../../assets', file), 'utf8');
  if (tokenDigest(snapshot) !== checksum) throw new Error('Offline password policy integrity check failed');
  return snapshot.trim().split('\n');
}
const djangoChecksum = 'e64a6e53f4f3c13a879c662b370a3667ad6cee2973fac562cfaf29e6473e31df';
const rankedChecksum = 'cc03f746900ccdc4935e5bfb3e37035d6e25cf84b16e7840acf0f1820f42d4fa';
const blocked = new Set([
  ...loadBlocklist('common-passwords.sha256-128', djangoChecksum),
  ...loadBlocklist('long-passwords.sha256-128', rankedChecksum),
]);
const compact = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export function screenPassword(password: string, email: string, ...names: (string | null)[]) {
  const folded = password.normalize('NFKC').toLowerCase().trim();
  const plain = compact(folded);
  const context = ['zarvekt', 'freightos', email.split('@')[0], ...names].map(v => compact(v ?? ''));
  const candidates = [folded, plain, folded.replace(/[0-9\W_]+$/u, '')];
  for (let width = 1; width <= Math.floor(plain.length / 2); width++) {
    if (plain.length % width === 0 && plain.slice(0, width).repeat(plain.length / width) === plain)
      candidates.push(plain.slice(0, width));
  }
  if (context.some(word => word.length >= 5 && plain.includes(word)) ||
      candidates.some(value => value.length >= 4 && blocked.has(tokenDigest(value).slice(0, 32))) ||
      /^(.)\1+$/u.test(folded)) {
    throw new BadRequestException({ fields: ['password'] });
  }
}
