import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Prisma, SecurityFactor } from '@prisma/client';
import { tokenDigest } from './account-tokens';

function encryptionKey() {
  const key = process.env.SECURITY_MFA_KEY;
  if (!key || !/^[a-f0-9]{64}$/i.test(key)) throw new ServiceUnavailableException();
  return Buffer.from(key, 'hex');
}
export function seal(id: string, secret: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(id));
  return Buffer.concat([iv, cipher.update(secret), cipher.final(), cipher.getAuthTag()]).toString('base64');
}
export function open(id: string, secret: string) {
  if (secret.length !== 64) throw new ServiceUnavailableException();
  const data = Buffer.from(secret, 'base64');
  if (data.length !== 48 || data.toString('base64') !== secret) throw new ServiceUnavailableException();
  try {
    const cipher = createDecipheriv('aes-256-gcm', encryptionKey(), data.subarray(0, 12), { authTagLength: 16 });
    cipher.setAAD(Buffer.from(id));
    cipher.setAuthTag(data.subarray(-16));
    return Buffer.concat([cipher.update(data.subarray(12, -16)), cipher.final()]);
  } catch {
    throw new ServiceUnavailableException();
  }
}
export function base32(bytes: Buffer) {
  const bits = Array.from(bytes, (n) => n.toString(2).padStart(8, '0')).join('');
  return bits
    .match(/.{5}/g)!
    .map((group) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(group, 2)])
    .join('');
}
export function totp(secret: Buffer, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', secret).update(counter).digest();
  return String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1000000).padStart(6, '0');
}

// Caller locks the user before reading this factor. Failed attempts must commit.
export async function consumeFactor(tx: Prisma.TransactionClient, f: SecurityFactor, code: string) {
  const userId = f.userId;
  if (
    (f.lockedUntil && f.lockedUntil > new Date()) ||
    (!f.enabled && f.createdAt.getTime() < Date.now() - 600000)
  )
    throw new ForbiddenException();
  const step = Math.floor(Date.now() / 30000);
  const secret = open(userId, f.secret);
  const accepted = [step - 1, step, step + 1].find(
    (n) =>
      n > f.lastStep &&
      code.length === 6 &&
      timingSafeEqual(Buffer.from(totp(secret, n)), Buffer.from(code)),
  );
  const digest = tokenDigest(code);
  const recovery = f.enabled && f.recovery.includes(digest);
  if (!accepted && !recovery) {
    const lock = f.failures >= 4;
    await tx.securityFactor.update({
      where: { userId },
      data: {
        failures: lock ? 0 : f.failures + 1,
        lockedUntil: lock ? new Date(Date.now() + 600000) : null,
      },
    });

    return null;
  }
  const codes = f.enabled ? [] : Array.from({ length: 8 }, () => randomBytes(16).toString('hex'));
  await tx.securityFactor.update({
    where: { userId },
    data: {
      enabled: true,
      failures: 0,
      lockedUntil: null,
      lastStep: accepted ?? f.lastStep,
      recovery: f.enabled ? f.recovery.filter((v) => v !== digest) : codes.map(tokenDigest),
    },
  });

  return { codes, recovery };
}
