// The counter on the salon PC. Serves the counter app on this machine only and passes its
// calls to the live API with the counter key. When the internet is down it shows the last
// copy of each screen and keeps day-to-day changes in a queue, sent in order once it is back.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const IST_OFFSET_MS = 330 * 60000;
const RETRY_MS = 10000;
const BACKUP_PAGE = 2000;
const KEEP_BACKUPS = 30;
const BACKUP_RETRY_MS = 60 * 60 * 1000;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json' };

// Changes the counter makes during the day. Settings, services, staff and products need the internet.
const OFFLINE_WRITES = [
  ['POST', /^\/api\/customers$/],
  ['PUT', /^\/api\/customers\/\d+$/],
  ['PUT', /^\/api\/customers\/\d+\/reminders\/\d+$/],
  ['POST', /^\/api\/appointments$/],
  ['PUT', /^\/api\/appointments\/\d+$/],
  ['POST', /^\/api\/bills$/],
  ['PUT', /^\/api\/bills\/\d+$/],
  ['POST', /^\/api\/bills\/\d+\/void$/],
  ['PUT', /^\/api\/bills\/\d+\/next-visit$/],
  ['POST', /^\/api\/products\/\d+\/stock$/],
];
const canQueue = (method, pathname) => OFFLINE_WRITES.some(([m, re]) => m === method && re.test(pathname));

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, value) {
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(value));
  fs.renameSync(`${file}.tmp`, file);
}
const istLocal = date => new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 16);
const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
};
// The API is still saving an earlier copy of this change; try again on the next round.
const isPending = r => r.status === 409 && (() => { try { return JSON.parse(r.data.toString()).pending === true; } catch { return false; } })();
const readBody = req => new Promise((resolve, reject) => {
  const chunks = [];
  req.on('data', c => chunks.push(c)).on('end', () => resolve(Buffer.concat(chunks))).on('error', reject);
});

export function createCounter({ api, key, distDir, dataDir, now = () => new Date(), timeoutMs = 15000 }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const files = { cache: path.join(dataDir, 'cache.json'), queue: path.join(dataDir, 'queue.json'), failed: path.join(dataDir, 'failed.json') };
  let cache = readJson(files.cache, {});
  let queue = readJson(files.queue, []);
  let failed = readJson(files.failed, []);
  let online = true;
  let lastOnline = null;
  let flushing = null;
  const backupDir = path.join(dataDir, 'backups');
  let backingUp = null;
  let lastBackupTry = 0;

  async function upstream(method, pathAndQuery, { body, contentType, id, queuedAt } = {}) {
    try {
      const res = await fetch(api + pathAndQuery, {
        method,
        headers: {
          'X-Counter-Key': key,
          ...(contentType ? { 'Content-Type': contentType } : {}),
          ...(id ? { 'X-Idempotency-Key': id } : {}),
          ...(queuedAt ? { 'X-Queued-At': queuedAt } : {}),
        },
        body: body?.length ? body : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
      const data = Buffer.from(await res.arrayBuffer());
      online = true;
      lastOnline = now().toISOString();
      return { status: res.status, type: res.headers.get('content-type') ?? 'application/json', cacheControl: res.headers.get('cache-control'), data };
    } catch {
      online = false;
      return null;
    }
  }

  // Sends waiting changes in order. Stops at the first one the network refuses; a change the
  // API refuses (a slot already taken, say) moves to the failed list for staff to redo.
  function flush() {
    flushing ??= (async () => {
      while (queue.length) {
        const item = queue[0];
        const r = await upstream(item.method, item.path, { body: Buffer.from(item.body, 'base64'), contentType: item.contentType, id: item.id, queuedAt: item.queuedAt });
        if (!r || isPending(r)) break;
        const alreadyThere = item.method === 'POST' && item.path === '/api/customers' && r.status === 409;
        if (r.status >= 400 && !alreadyThere) {
          const error = (() => { try { return JSON.parse(r.data.toString()).error; } catch { return `Error ${r.status}`; } })();
          failed = [...failed, { id: item.id, label: item.label, queuedAt: item.queuedAt, error }];
          writeJson(files.failed, failed);
        }
        queue = queue.slice(1);
        writeJson(files.queue, queue);
      }
    })().finally(() => { flushing = null; });
    return flushing;
  }

  async function handleApi(req, res, url) {
    const pathAndQuery = url.pathname + url.search;
    if (req.method === 'GET') {
      // The screen asks for the saved copy first so it shows at once, then asks again for live data.
      const saved = cache[pathAndQuery];
      if (saved && req.headers['x-cache-first']) return json(res, 200, JSON.parse(saved.body), { 'X-Cached-At': saved.at });
      const r = await upstream('GET', pathAndQuery);
      if (r) {
        if (r.status === 200 && url.pathname.startsWith('/api/')) {
          cache = { ...cache, [pathAndQuery]: { body: r.data.toString(), at: now().toISOString() } };
          writeJson(files.cache, cache);
        }
        res.writeHead(r.status, { 'Content-Type': r.type, ...(r.cacheControl ? { 'Cache-Control': r.cacheControl } : {}) });
        return res.end(r.data);
      }
      if (saved) return json(res, 200, JSON.parse(saved.body), { 'X-Offline-Since': saved.at });
      return json(res, 503, { error: 'No internet, and this screen has not been opened on this PC before.' });
    }

    const body = await readBody(req);
    const contentType = req.headers['content-type'];
    const id = String(req.headers['x-idempotency-key'] ?? '').slice(0, 100) || randomUUID();
    if (queue.length) await flush();
    if (!queue.length) {
      const r = await upstream(req.method, pathAndQuery, { body, contentType, id });
      if (r) {
        res.writeHead(r.status, { 'Content-Type': r.type });
        return res.end(r.data);
      }
    }
    if (!canQueue(req.method, url.pathname)) return json(res, 503, { error: 'No internet. This change needs the internet; try again when it is back.' });
    const label = String(req.headers['x-offline-label'] ? decodeURIComponent(req.headers['x-offline-label']) : `${req.method} ${url.pathname}`).slice(0, 200);
    if (queue.some(q => q.id === id)) return json(res, 202, { queued: true });
    queue = [...queue, { id, method: req.method, path: pathAndQuery, body: body.toString('base64'), contentType, label, queuedAt: istLocal(now()) }];
    writeJson(files.queue, queue);
    return json(res, 202, { queued: true });
  }

  const backups = () => (fs.existsSync(backupDir) ? fs.readdirSync(backupDir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort() : []);
  const getJson = async p => { const r = await upstream('GET', p); return r?.status === 200 ? JSON.parse(r.data.toString()) : null; };

  // A full copy of the salon's data on this PC, once a day, the last 30 days kept. Written whole or not at all.
  function backup() {
    backingUp ??= (async () => {
      lastBackupTry = now().getTime();
      const file = path.join(backupDir, `${istLocal(now()).slice(0, 10)}.json`);
      if (fs.existsSync(file)) return true;
      const list = await getJson('/api/backup');
      if (!list) return false;
      const tables = {};
      for (const t of list.tables) {
        tables[t] = [];
        for (let after = 0; ;) {
          const page = await getJson(`/api/backup/${encodeURIComponent(t)}?after=${after}&limit=${BACKUP_PAGE}`);
          if (!page) return false;
          tables[t].push(...page);
          if (page.length < BACKUP_PAGE) break;
          after = page[page.length - 1]._rowid;
        }
      }
      fs.mkdirSync(backupDir, { recursive: true });
      fs.writeFileSync(`${file}.part`, JSON.stringify({ made_at: now().toISOString(), tables }));
      fs.renameSync(`${file}.part`, file);
      for (const old of backups().slice(0, -KEEP_BACKUPS)) fs.rmSync(path.join(backupDir, old));
      return true;
    })().finally(() => { backingUp = null; });
    return backingUp;
  }

  function handleStatic(res, url) {
    const root = path.resolve(distDir);
    const file = path.resolve(root, `.${decodeURIComponent(url.pathname)}`);
    const inDist = file.startsWith(root + path.sep);
    const target = inDist && fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(root, 'index.html');
    if (!fs.existsSync(target)) return json(res, 500, { error: 'The counter app is not built. Run: npm run counter' });
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(target)] ?? 'application/octet-stream' });
    fs.createReadStream(target).pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/local/status') return json(res, 200, { online, last_online: lastOnline, last_backup: backups().at(-1)?.slice(0, 10) ?? null, waiting: queue.map(({ id, label, queuedAt }) => ({ id, label, queued_at: queuedAt })), failed });
      if (req.method === 'DELETE' && url.pathname.startsWith('/local/failed/')) {
        failed = failed.filter(f => f.id !== url.pathname.slice('/local/failed/'.length));
        writeJson(files.failed, failed);
        return json(res, 200, { ok: true });
      }
      if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/media/')) return await handleApi(req, res, url);
      return handleStatic(res, url);
    } catch (err) {
      console.error(err);
      if (!res.headersSent) json(res, 500, { error: 'Something went wrong on this PC. Please try again.' });
    }
  });

  const timer = setInterval(() => {
    if (queue.length) flush();
    else if (!online) upstream('GET', '/api/public/info');
    else if (now().getTime() - lastBackupTry > BACKUP_RETRY_MS) backup();
  }, RETRY_MS);
  server.on('close', () => clearInterval(timer));

  return { server, flush, backup };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const config = readJson(path.join(here, 'config.json'), null);
  if (!config?.api || !config?.key) {
    console.error(`Missing ${path.join(here, 'config.json')}. Copy config.example.json to config.json and fill in the counter key.`);
    process.exit(1);
  }
  const port = Number(config.port ?? 5180);
  const { server } = createCounter({ api: config.api.replace(/\/$/, ''), key: config.key, distDir: path.join(here, '..', 'dist'), dataDir: path.join(here, 'data') });
  // Bound to this PC only, so nobody else on the shop Wi-Fi can use the key.
  server.listen(port, '127.0.0.1', () => {
    const url = `http://localhost:${port}`;
    console.log(`Elite Vogue counter: ${url}  (keep this window open)`);
    if (process.argv.includes('--open')) exec(process.platform === 'win32' ? `start "" ${url}` : `open ${url}`);
  });
}
