// Run after docker compose up. Never resolve public names during the drill.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const https = require('node:https');
const ca = execFileSync('docker', ['compose', 'exec', '-T', 'site', 'cat',
  '/data/caddy/pki/authorities/local/root.crt'], {cwd: __dirname});

function read(path, servername = 'zarvekt.com', method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = https.request({hostname: '127.0.0.1', port: 18443, ca, servername,
      headers: {Host: servername}, method, path, timeout: 5000}, response => {
      response.resume();
      resolve(response);
    });
    req.on('timeout', () => req.destroy(new Error('Timeout')));
    req.on('error', reject);
    req.end();
  });
}

function readBody(path, servername = 'zarvekt.com', method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = https.request({hostname: '127.0.0.1', port: 18443, ca, servername,
      headers: {Host: servername}, method, path, timeout: 5000}, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({statusCode: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString('utf8')}));
    });
    req.on('timeout', () => req.destroy(new Error('Timeout')));
    req.on('error', reject);
    req.end();
  });
}

async function check() {
  for (const path of ['/', '/site.css', '/tokens.css', '/icon.svg', '/docks.webp', '/robots.txt', '/sitemap.xml', '/status.json']) {
    const response = await read(path);
    assert.equal(response.statusCode, 200, path);
    if (path === '/') assert.equal(response.headers.link, '<https://zarvekt.com/>; rel=canonical');
    assert.equal(response.headers['x-robots-tag'], 'noindex');
    assert.match(response.headers['content-security-policy'], /frame-ancestors 'none'/);
    assert.equal(response.headers['x-frame-options'], 'DENY');
    assert.ok(response.headers['strict-transport-security']);
  }
  const statusRes = await readBody('/status.json');
  assert.equal(statusRes.statusCode, 200);
  const statusJson = JSON.parse(statusRes.body);
  assert.deepEqual(statusJson, {service: 'zarvekt-corporate', status: 'preview', production: 'NO-GO', liveDataGate: false});
  const redirect = await read('/a?q=1', 'www.zarvekt.com');
  assert.equal(redirect.statusCode, 308);
  assert.equal(redirect.headers.location, 'https://zarvekt.com/a?q=1');
  for (const path of ['/api/v1/health','/app','/login','/admin','/demo','/metrics','/.env']) {
    assert.equal((await read(path)).statusCode, 404, path);
  }
  assert.equal((await read('/', 'zarvekt.com', 'POST')).statusCode, 404);
  for (const label of ['app','demo','admin','api','staging','status']) {
    await assert.rejects(read('/', label + '.zarvekt.com'), /tls|ssl|certificate/i);
  }
  console.log('PASS: local TLS, static files, headers, redirect, denied routes and hosts');
}
check().catch(error => { console.error(error); process.exitCode = 1; });
