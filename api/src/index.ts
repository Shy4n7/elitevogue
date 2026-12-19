import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { HttpError, type Env } from './db';
import { pub } from './public';
import { counter } from './counter';
import { dispatchDue } from './messages';
import { demoAvatar } from './avatar';

const app = new Hono<{ Bindings: Env }>();

app.use('/api/*', async (c, next) => {
  const allowed = c.env.ALLOWED_ORIGINS.split(',').map(s => s.trim());
  return cors({ origin: o => (allowed.includes(o) ? o : allowed[0]), allowMethods: ['GET', 'POST', 'PUT', 'DELETE'] })(c, next);
});

app.route('/api/public', pub);
app.route('/api', counter);

// Stylist photos and other uploads. Demo stylists get a generated placeholder.
app.get('/media/*', async c => {
  const key = c.req.path.replace(/^\/media\//, '');
  if (key.startsWith('demo/')) {
    return c.body(demoAvatar(key), 200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' });
  }
  const obj = await c.env.MEDIA.get(key);
  if (!obj) return c.notFound();
  return c.body(obj.body, 200, { 'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream', 'Cache-Control': 'public, max-age=86400' });
});

app.get('/', c => c.text('Elite Vogue API'));

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400);
  console.error(err);
  return c.json({ error: 'Something went wrong. Please try again.' }, 500);
});

export default {
  fetch: app.fetch,
  // Every 15 minutes: send reminders and other messages that are due.
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(dispatchDue(env));
  },
};
