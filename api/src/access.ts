import type { Context, Next } from 'hono';
import { nowIst, isDate, isTime } from './time';
import type { Env } from './db';

type Ctx = Context<{ Bindings: Env }>;

export const KEY_HEADER = 'X-Counter-Key';
export const IDEMPOTENCY_HEADER = 'X-Idempotency-Key';
export const QUEUED_AT_HEADER = 'X-Queued-At';

function sameKey(given: string, expected: string): boolean {
  const enc = new TextEncoder();
  const a = enc.encode(given);
  const b = enc.encode(expected);
  return a.byteLength === b.byteLength && crypto.subtle.timingSafeEqual(a, b);
}

// Counter routes answer only the salon's local counter, which holds the key.
export async function requireCounterKey(c: Ctx, next: Next) {
  const expected = c.env.COUNTER_KEY;
  const given = c.req.header(KEY_HEADER) ?? '';
  if (!expected || !sameKey(given, expected)) return c.json({ error: 'This screen is only for the salon counter.' }, 401);
  return next();
}

// A write sent twice with the same key (a double click, or a replay after a dropped connection)
// runs once. The key is claimed before the work starts, so a copy arriving meanwhile is turned
// away; a refused write releases it so the corrected form can be sent again.
export async function idempotent(c: Ctx, next: Next) {
  const key = c.req.header(IDEMPOTENCY_HEADER);
  if (c.req.method === 'GET' || !key) return next();
  if (key.length > 100) return c.json({ error: 'Bad request id' }, 400);
  const db = c.env.DB;
  const claimed = await db.prepare(`INSERT OR IGNORE INTO idempotency (key, status, body, at) VALUES (?, 0, '', ?)`).bind(key, nowIst()).run();
  if (!claimed.meta.changes) {
    const seen = await db.prepare('SELECT status, body FROM idempotency WHERE key = ?').bind(key).first<{ status: number; body: string }>();
    if (seen?.status) return c.body(seen.body, seen.status as 200, { 'Content-Type': 'application/json' });
    return c.json({ error: 'Still saving this. Please wait a moment.', pending: true }, 409);
  }
  try {
    await next();
  } finally {
    if (c.res.status >= 200 && c.res.status < 300) {
      await db.prepare('UPDATE idempotency SET status = ?, body = ? WHERE key = ?').bind(c.res.status, await c.res.clone().text(), key).run();
    } else {
      await db.prepare('DELETE FROM idempotency WHERE key = ?').bind(key).run();
    }
  }
}

// When the counter was offline, the time the change was really made, else now.
export function madeAt(c: Ctx): string {
  const queued = c.req.header(QUEUED_AT_HEADER) ?? '';
  const [date, time] = queued.split('T');
  const now = nowIst();
  return isDate(date) && isTime(time) && queued <= now ? queued : now;
}
