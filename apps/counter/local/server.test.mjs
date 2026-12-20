import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCounter } from './server.mjs';

const listen = server => new Promise(r => server.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${server.address().port}`)));

function fakeApi() {
  const state = { down: false, seen: [], reply: () => [200, { ok: true }] };
  const server = http.createServer((req, res) => {
    if (state.down) return req.socket.destroy();
    let body = '';
    req.on('data', c => (body += c)).on('end', () => {
      state.seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      const [status, data] = state.reply(req);
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    });
  });
  return { server, state };
}

test('local counter caches reads, queues day-to-day writes offline and sends them in order', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'counter-'));
  const api = fakeApi();
  const apiUrl = await listen(api.server);
  const counter = createCounter({ api: apiUrl, key: 'k1', distDir: dataDir, dataDir, now: () => new Date('2026-12-20T05:00:00Z'), timeoutMs: 2000 });
  const base = await listen(counter.server);
  const call = (method, p, body, headers = {}) => fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) });

  try {
    api.state.reply = () => [200, { appointments: ['live'] }];
    assert.deepEqual(await (await call('GET', '/api/today')).json(), { appointments: ['live'] });
    assert.equal(api.state.seen[0].headers['x-counter-key'], 'k1');

    api.state.down = true;
    const cached = await call('GET', '/api/today');
    assert.equal(cached.status, 200);
    assert.ok(cached.headers.get('x-offline-since'));
    assert.deepEqual(await cached.json(), { appointments: ['live'] });
    assert.equal((await call('GET', '/api/bills')).status, 503, 'never-opened screen has no copy');

    const bill = await call('POST', '/api/bills', { customer_id: 1 }, { 'X-Offline-Label': encodeURIComponent('Bill for Arun, ₹300') });
    assert.equal(bill.status, 202);
    assert.deepEqual(await bill.json(), { queued: true });
    assert.equal((await call('POST', '/api/appointments', { customer_id: 1 })).status, 202);
    assert.equal((await call('PUT', '/api/services/1', { price: 1 })).status, 503, 'admin change needs the internet');

    let status = await (await call('GET', '/local/status')).json();
    assert.equal(status.online, false);
    assert.deepEqual(status.waiting.map(w => w.label), ['Bill for Arun, ₹300', 'POST /api/appointments']);
    assert.equal(status.waiting[0].queued_at, '2026-12-20T10:30');

    api.state.down = false;
    api.state.seen = [];
    api.state.reply = req => (req.url === '/api/appointments' ? [409, { error: 'That time was just taken.' }] : [200, { id: 7 }]);
    await counter.flush();

    assert.deepEqual(api.state.seen.map(s => `${s.method} ${s.url}`), ['POST /api/bills', 'POST /api/appointments']);
    assert.equal(api.state.seen[0].headers['x-queued-at'], '2026-12-20T10:30');
    assert.ok(api.state.seen[0].headers['x-idempotency-key']);
    assert.deepEqual(JSON.parse(api.state.seen[0].body), { customer_id: 1 });

    status = await (await call('GET', '/local/status')).json();
    assert.equal(status.online, true);
    assert.equal(status.waiting.length, 0);
    assert.deepEqual(status.failed.map(f => f.error), ['That time was just taken.']);
    await call('DELETE', `/local/failed/${status.failed[0].id}`);
    assert.equal((await (await call('GET', '/local/status')).json()).failed.length, 0);

    const restarted = createCounter({ api: apiUrl, key: 'k1', distDir: dataDir, dataDir });
    const restartedBase = await listen(restarted.server);
    assert.equal((await (await fetch(`${restartedBase}/local/status`)).json()).waiting.length, 0, 'queue is kept on disk');
    restarted.server.close();
  } finally {
    counter.server.close();
    api.server.close();
  }
});

test('a double click offline queues one change, and a change still being saved is retried, not failed', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'counter-'));
  const api = fakeApi();
  const apiUrl = await listen(api.server);
  const counter = createCounter({ api: apiUrl, key: 'k1', distDir: dataDir, dataDir, timeoutMs: 2000 });
  const base = await listen(counter.server);
  const post = () => fetch(`${base}/api/bills`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': 'draft-1' }, body: '{"customer_id":1}' });
  try {
    api.state.down = true;
    assert.equal((await post()).status, 202);
    assert.equal((await post()).status, 202);
    const status = await (await fetch(`${base}/local/status`)).json();
    assert.equal(status.waiting.length, 1);
    assert.equal(status.waiting[0].id, 'draft-1', 'the browser key is kept');

    api.state.down = false;
    api.state.reply = () => [409, { error: 'Still saving this. Please wait a moment.', pending: true }];
    await counter.flush();
    let s = await (await fetch(`${base}/local/status`)).json();
    assert.equal(s.waiting.length, 1, 'still waiting');
    assert.equal(s.failed.length, 0);

    api.state.reply = () => [200, { id: 9 }];
    await counter.flush();
    s = await (await fetch(`${base}/local/status`)).json();
    assert.equal(s.waiting.length, 0);
    assert.equal(api.state.seen.at(-1).headers['x-idempotency-key'], 'draft-1');
  } finally {
    counter.server.close();
    api.server.close();
  }
});

test('a screen gets the saved copy at once when it asks, then live data', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'counter-'));
  const api = fakeApi();
  const apiUrl = await listen(api.server);
  const counter = createCounter({ api: apiUrl, key: 'k1', distDir: dataDir, dataDir, timeoutMs: 2000 });
  const base = await listen(counter.server);
  const get = headers => fetch(`${base}/api/today`, { headers });
  try {
    api.state.reply = () => [200, { v: 1 }];
    let r = await get({ 'X-Cache-First': '1' });
    assert.equal(r.headers.get('x-cached-at'), null, 'nothing saved yet, so it is live');
    assert.deepEqual(await r.json(), { v: 1 });

    api.state.reply = () => [200, { v: 2 }];
    const seen = api.state.seen.length;
    r = await get({ 'X-Cache-First': '1' });
    assert.ok(r.headers.get('x-cached-at'));
    assert.deepEqual(await r.json(), { v: 1 });
    assert.equal(api.state.seen.length, seen, 'the saved copy does not wait for the internet');

    r = await get({});
    assert.deepEqual(await r.json(), { v: 2 });
  } finally {
    counter.server.close();
    api.server.close();
  }
});

test('static files cannot escape the app folder', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'counter-dist-'));
  fs.writeFileSync(path.join(dir, 'index.html'), 'APP');
  const counter = createCounter({ api: 'http://127.0.0.1:9', key: 'k', distDir: dir, dataDir: path.join(dir, 'data') });
  const base = await listen(counter.server);
  try {
    assert.equal(await (await fetch(`${base}/bills/12`)).text(), 'APP');
    assert.equal(await (await fetch(`${base}/..%2f..%2fwindows%2fwin.ini`)).text(), 'APP');
  } finally {
    counter.server.close();
  }
});

test('a daily copy of every table is saved on this PC, page by page, and old copies are trimmed', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'counter-'));
  const api = fakeApi();
  const bills = Array.from({ length: 4500 }, (_, i) => ({ _rowid: i + 1, id: i + 1 }));
  api.state.reply = req => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/api/backup') return [200, { tables: ['bills', 'settings'] }];
    if (u.pathname === '/api/backup/bills') { const after = Number(u.searchParams.get('after')); return [200, bills.filter(b => b._rowid > after).slice(0, 2000)]; }
    if (u.pathname === '/api/backup/settings') return [200, [{ _rowid: 1, key: 'shop', value: 'x' }]];
    return [404, {}];
  };
  const apiUrl = await listen(api.server);
  const backupDir = path.join(dataDir, 'backups');
  fs.mkdirSync(backupDir);
  for (let d = 1; d <= 31; d++) fs.writeFileSync(path.join(backupDir, `2026-11-${String(d).padStart(2, '0')}.json`), '{}');
  const counter = createCounter({ api: apiUrl, key: 'k1', distDir: dataDir, dataDir, now: () => new Date('2026-12-20T06:00:00Z'), timeoutMs: 2000 });
  const base = await listen(counter.server);
  try {
    assert.equal(await counter.backup(), true);
    const saved = JSON.parse(fs.readFileSync(path.join(backupDir, '2026-12-20.json'), 'utf8'));
    assert.equal(saved.tables.bills.length, 4500, 'all three pages');
    assert.equal(saved.tables.settings.length, 1);
    const files = fs.readdirSync(backupDir);
    assert.equal(files.length, 30);
    assert.ok(!files.includes('2026-11-01.json') && !files.includes('2026-11-02.json'));
    assert.equal((await (await fetch(`${base}/local/status`)).json()).last_backup, '2026-12-20');

    const seen = api.state.seen.length;
    assert.equal(await counter.backup(), true);
    assert.equal(api.state.seen.length, seen, 'once a day');

    api.state.down = true;
    fs.rmSync(path.join(backupDir, '2026-12-20.json'));
    assert.equal(await counter.backup(), false, 'offline: no half copy');
    assert.ok(!fs.readdirSync(backupDir).some(f => f.startsWith('2026-12-20')));
  } finally {
    counter.server.close();
    api.server.close();
  }
});
