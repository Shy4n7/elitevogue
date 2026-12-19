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

// A write replayed with the same key gets the first answer back instead of running twice.
export async function idempotent(c: Ctx, next: Next) {
  const key = c.req.header(IDEMPOTENCY_HEADER);
  if (c.req.method === 'GET' || !key) return next();
  if (key.length > 100) return c.json({ error: 'Bad request id' }, 400);
  const seen = await c.env.DB.prepare('SELECT status, body FROM idempotency WHERE key = ?').bind(key).first<{ status: number; body: string }>();
  if (seen) return c.body(seen.body, seen.status as 200, { 'Content-Type': 'application/json' });
  await next();
  if (c.res.status >= 500) return;
  const body = await c.res.clone().text();
  await c.env.DB.prepare('INSERT OR IGNORE INTO idempotency (key, status, body, at) VALUES (?, ?, ?, ?)').bind(key, c.res.status, body, nowIst()).run();
}

// When the counter was offline, the time the change was really made, else now.
export function madeAt(c: Ctx): string {
  const queued = c.req.header(QUEUED_AT_HEADER) ?? '';
  const [date, time] = queued.split('T');
  const now = nowIst();
  return isDate(date) && isTime(time) && queued <= now ? queued : now;
}
