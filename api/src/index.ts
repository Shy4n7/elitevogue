import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { HttpError, type Env } from './db';
import { pub } from './public';
import { counter } from './counter';
import { dispatchDue, queueBirthdays } from './messages';
import { demoAvatar } from './avatar';
import { requireCounterKey, idempotent } from './access';

const app = new Hono<{ Bindings: Env }>();

app.use('/api/*', async (c, next) => {
  const allowed = c.env.ALLOWED_ORIGINS.split(',').map(s => s.trim());
  return cors({ origin: o => (allowed.includes(o) ? o : allowed[0]), allowMethods: ['GET', 'POST', 'PUT', 'DELETE'] })(c, next);
});

app.route('/api/public', pub);
app.use('/api/*', requireCounterKey, idempotent);
app.route('/api', counter);

// Stylist photos and other uploads. Demo stylists get a generated placeholder.
app.get('/media/*', async c => {
  const key = c.req.path.replace(/^\/media\//, '');
  if (key.startsWith('demo/')) {
    return c.body(demoAvatar(key), 200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' });
  }
  const row = await c.env.DB.prepare('SELECT content_type, data FROM media WHERE key = ?').bind(key).first<{ content_type: string; data: number[] | ArrayBuffer }>();
  if (!row) return c.notFound();
  const bytes = row.data instanceof ArrayBuffer ? new Uint8Array(row.data) : new Uint8Array(row.data);
  return c.body(bytes, 200, { 'Content-Type': row.content_type, 'Cache-Control': 'public, max-age=86400' });
});

// Everything else is the booking website, served from static assets. The counter runs on the salon PC.
// Real files (scripts, styles, images) are served before the Worker runs; this handles page routes.
app.get('*', async c => {
  const url = new URL(c.req.url);
  if (url.pathname.startsWith('/api/')) return c.json({ error: 'Not found' }, 404);
  if (!c.env.ASSETS) return c.text('Elite Vogue API');
  return c.env.ASSETS.fetch(new Request(new URL('/', url.origin)));
});

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400);
  console.error(err);
  return c.json({ error: 'Something went wrong. Please try again.' }, 500);
});

export default {
  fetch: app.fetch,
  // Every 15 minutes: send reminders and other messages that are due.
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(queueBirthdays(env).then(() => dispatchDue(env)));
  },
};
