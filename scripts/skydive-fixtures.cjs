// Run from the repository root against an isolated Windows pilot database only.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { parseEnv } = require('node:util');
const PDFDocument = require('node:module').createRequire(require.resolve('../apps/api/package.json'))('pdfkit');

const north = 'f205b777-cde0-415d-a19d-94c6635d7b4a';
const south = '8248ba82-a90a-47b7-8fd2-de8ce82159c2';
const driverId = 'd27e9822-4b3d-4428-ab04-df81b60b1a72';
const reference = 'SKY-02';
const pickupDate = '2027-01-05';

async function waybill() {
  const pdf = new PDFDocument();
  pdf.text('SKY-02 / SYNTHETIC WAYBILL / NOT VALID FOR TRANSPORT');
  pdf.text('Bursa to Ankara / 5 January 2027 / Palletized packaging / 8,000 kg');
  pdf.end();
  const parts = [];
  for await (const chunk of pdf) parts.push(chunk);
  return Buffer.concat(parts);
}

async function populate(api) {
  const cargo = 'SKY-02 Kurgusal paletli ambalaj';
  const existing = async (path, match) => {
    const { items, total } = await api(path);
    assert.ok(total === 0 || (total === 1 && match(items[0])), 'Expected only the Skydive fixture in ' + path);
    return items[0];
  };
  assert.ok(await existing('drivers', d => d.id === driverId && d.status === 'AVAILABLE'));
  const vehicle = await existing('vehicles', v => v.plate === 'SKY-001') ?? await api('vehicles', {
    plate: 'SKY-001', plateCountry: 'TR', make: 'Kurgusal', model: 'Pilot', modelYear: 2025,
    type: 'RIGID', equipment: 'Kutu', payloadKg: 18000, volumeM3: 42, pallets: 18, status: 'AVAILABLE', odometerKm: 12000,
  });
  const freight = await existing('freight-listings', f => f.cargo === cargo) ?? await api('freight-listings', {
    originCity: 'Bursa', originCountry: 'TR', destinationCity: 'Ankara', destinationCountry: 'TR',
    cargo, pickupDate, weightKg: 8000, rateAmount: '950', currency: 'EUR',
  });
  const trip = await existing('trips', t => t.driverId === driverId && t.vehicleId === vehicle.id &&
    t.freightId === freight.id && t.status === 'PLANNED') ?? await api('trips', {
    freightId: freight.id, vehicleId: vehicle.id, driverId, trailerId: null,
    plannedPickup: pickupDate + 'T08:00:00Z', plannedDelivery: pickupDate + 'T17:00:00Z',
    requiredEquipment: null, note: 'SKY-02 Kurgusal test seferi',
  });

  // Independent receivable. This is never posted as actual trip revenue.
  const invoices = await api('receivables');
  assert.ok(!invoices.length || (invoices.length === 1 && invoices[0].invoiceRef === reference));
  const invoice = invoices[0] ?? await api('receivables', {
    invoiceRef: reference, customerName: 'Kurgusal Pilot', amount: '950', currency: 'EUR',
    issuedOn: '2026-12-28', dueOn: '2027-01-15', notes: 'Sentetik finans testi',
  });
  assert.ok(invoice.amount === '950.00' && invoice.currency === 'EUR');
  const paid = invoice.payments.length ? invoice : await api('receivables/' + invoice.id + '/payments', {
    idempotencyKey: 'sky-02-test-payment', currency: 'EUR', amount: '400', paidOn: '2026-12-28', reference: 'SKY-02-PARTIAL',
  });
  assert.ok(paid.payments.length === 1 && paid.paidTotal === '400.00' && paid.outstanding === '550.00');

  const prior = await existing('documents', d => d.documentNumber === 'SKY-02-W');
  const doc = prior ?? (await api('documents', {
    category: 'WAYBILL', title: 'SKY-02 Kurgusal irsaliye', documentNumber: 'SKY-02-W',
    containsPersonalData: false, originalFileName: 'SKY-02.pdf', mimeType: 'application/pdf',
    links: [{ entityKind: 'TRIP', entityId: trip.id }],
  })).document;
  assert.ok(doc.category === 'WAYBILL' && doc.links?.length === 1 &&
    doc.links[0].entityKind === 'TRIP' && doc.links[0].entityId === trip.id);
  assert.equal(doc.versions?.length, 1);
  const version = doc.versions[0];
  assert.ok(version.originalFileName === 'SKY-02.pdf' && version.mimeType === 'application/pdf');
  const result = doc.status === 'PENDING_UPLOAD' && version.sizeBytes === 0
    ? await api('documents/' + doc.id + '/versions/' + version.id + '/upload', await waybill())
    : { document: doc, version };
  assert.equal(result.document.status, 'ACTIVE');
  assert.ok(result.version.scanStatus === 'CLEAN' ||
    (result.version.scanStatus === 'SCAN_UNAVAILABLE' && result.version.quarantined));
  console.log('Waybill', result.version.scanStatus, 'quarantined', result.version.quarantined);
}

async function main() {
  const env = parseEnv(readFileSync('.env', 'utf8'));
  assert.equal(env.FREIGHTOS_LOCAL_PILOT, '1');
  assert.match(env.DATABASE_URL, /^postgresql:\/\/freightos:[a-f0-9]{64}@127\.0\.0\.1:\d{5}\/freightos$/);
  assert.match(env.DEV_SEED_PASSWORD, /^[a-f0-9]{64}$/);
  const port = Number(new URL(env.DATABASE_URL).port);
  const pid = readFileSync('.data/pilot/freightos/postmaster.pid', 'utf8').split(/\r?\n/);
  assert.ok(port >= 49152 && port === Number(pid[3]) && pid[5] === '127.0.0.1');
  for (const settings of [env, process.env]) {
    assert.ok(!settings.S3_STORAGE_ENDPOINT && !settings.HERE_API_KEY && !settings.PTV_API_KEY &&
      !settings.CUSTOM_ROUTING_BASE_URL && !settings.EMAIL_WEBHOOK_URL && !settings.OLLAMA_REMOTE_BASE_URL);
    assert.ok(!settings.CLAMD_HOST || ['127.0.0.1', '::1'].includes(settings.CLAMD_HOST));
    assert.ok(!settings.EMAIL_PROVIDER || ['LOCAL_MAILBOX', 'UNCONFIGURED'].includes(settings.EMAIL_PROVIDER));
    assert.ok(!settings.SMS_PROVIDER || ['SANDBOX', 'UNCONFIGURED'].includes(settings.SMS_PROVIDER));
  }
  assert.ok(!process.env.NODE_ENV || process.env.NODE_ENV === 'development');
  assert.ok(!process.env.DATABASE_URL || process.env.DATABASE_URL === env.DATABASE_URL);
  for (const key of ['DATABASE_URL', 'LOCAL_MAILBOX', 'DOCUMENT_STORAGE_ROOT', 'SECURITY_MFA_KEY']) {
    assert.ok(env[key]);
    process.env[key] = env[key];
  }
  // Use the application bound to this exact database. Never send passwords to an existing listener.
  const { createApp } = require('../apps/api/dist/src/app');
  const app = await createApp();
  try {
    await app.listen(0, '127.0.0.1');
    await seedAccounts(await app.getUrl(), env.DEV_SEED_PASSWORD);
  } finally {
    await app.close();
  }
}

async function seedAccounts(origin, password) {
  for (const [orgId, name, city, activity] of [
    [south, 'Güney Kurgusal Lojistik', 'Ankara', 'SHIPPER'],
    [north, 'Kuzey Kurgusal Lojistik', 'Bursa', 'CARRIER'],
  ]) {
    const headers = { Origin: 'http://localhost:3000' };
    async function api(path, body, method = body ? 'POST' : 'GET') {
      const binary = Buffer.isBuffer(body);
      const response = await fetch(origin + '/api/v1/' + path, {
        method, redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: { ...headers, ...(body && { 'Content-Type': binary ? 'application/pdf' : 'application/json' }) },
        body: binary ? body : JSON.stringify(body),
      });
      if (!response.ok) throw Error(path.split('/')[0] + ' HTTP ' + response.status);
      if (path === 'auth/login') headers.Cookie = response.headers.get('set-cookie').split(';')[0];
      return response.status === 204 ? undefined : response.json();
    }
    await api('auth/login', { email: orgId === north ? 'owner@north.example.test' : 'owner@south.example.test', password });
    try {
      const orgs = await api('organizations');
      assert.ok(orgs.total === 1 && orgs.items[0].id === orgId && orgs.items[0].name === name && orgs.items[0].role === 'OWNER');
      headers['X-Organization-Id'] = orgId;
      const profile = await api('organization-management/profile');
      assert.ok(!profile.businessVerified);
      if (!profile.activities.length && !profile.legalName) {
        await api('organization-management/profile', {
          name, legalName: name, city, country: 'TR', currency: 'EUR', timeZone: 'Europe/Istanbul', locale: 'tr', activities: [activity],
        }, 'PATCH');
      } else {
        assert.deepEqual(profile.activities, [activity]);
      }
      if (orgId === north) await populate(api);
    } finally {
      delete headers['X-Organization-Id'];
      await api('auth/logout', {});
    }
  }
  console.log('SKY-02 ready. Check document quarantine separately. No marketplace grants or legal acceptance.');
}

main().catch(error => {
  console.error('Isolated Skydive fixture setup stopped.', /^[a-z-]+ HTTP \d{3}$/.test(error.message) ? error.message : error.name);
  process.exitCode = 1;
});
