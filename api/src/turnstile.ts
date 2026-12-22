import type { Env } from './db';

// Cloudflare Turnstile on the public booking form: the page gets a one-time token and it is checked here,
// on the server. Off until both keys are set, so the site works before they exist.
type Keys = Pick<Env, 'TURNSTILE_SITE_KEY' | 'TURNSTILE_SECRET' | 'TURNSTILE_HOSTNAMES'>;

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const ACTION = 'booking'; // must match the action in apps/site/src/HumanCheck.tsx
const MAX_TOKEN = 2048;

export const turnstileOn = (env: Keys) => Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET);

// Any doubt (no token, another site's token, Cloudflare not answering) counts as not human.
export async function isHuman(env: Keys, token: unknown, ip: string): Promise<boolean> {
  if (typeof token !== 'string' || !token || token.length > MAX_TOKEN) return false;
  const hostnames = (env.TURNSTILE_HOSTNAMES ?? '').split(',').map(h => h.trim()).filter(Boolean);
  try {
    const res = await fetch(VERIFY_URL, {
      method: 'POST',
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET ?? '', response: token, ...(ip ? { remoteip: ip } : {}) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return false;
    const r = await res.json() as { success?: boolean; action?: string; hostname?: string };
    return r.success === true && r.action === ACTION && hostnames.includes(r.hostname ?? '');
  } catch {
    return false;
  }
}
