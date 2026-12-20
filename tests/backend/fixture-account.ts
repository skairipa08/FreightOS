import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';

export async function fixtureAccount(page: Page, origin: string, sprint = 'sprint05') {
  const email = 'operation-' + randomUUID().slice(0, 8) + '@' + sprint + '.test';
  const password = randomBytes(24).toString('base64url');
  const created = await page.request.post('/api/v1/account/register', {
    headers: { Origin: origin },
    data: { email, password, passwordConfirmation: password, firstName: 'Atlas', lastName: 'Test', locale: 'tr' },
  });
  expect(created.status()).toBe(202);
  const mailbox = process.env.LOCAL_MAILBOX!;
  let link: string | undefined;
  for (const file of await readdir(mailbox)) {
    const message = JSON.parse(await readFile(join(mailbox, file), 'utf8'));
    if (message.to === email && message.kind === 'verify') {
      link = message.text.trim().split('\n').at(-1);
      break;
    }
  }
  expect(link).toBeTruthy();
  const token = new URLSearchParams(new URL(link!).hash.slice(1)).get('token');
  const verified = await page.request.post('/api/v1/account/verify', { headers: { Origin: origin }, data: { token } });
  expect(verified.status()).toBe(200);
  await page.goto('/private-workspace');
  await page.getByLabel('E-posta', { exact: true }).fill(email);
  await page.getByLabel('Parola', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Giriş yap', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Genel bakış', exact: true })).toBeVisible();
  return email;
}
