// Checks for the booking form's bot check, without calling Cloudflare. Run: npm test -w api
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { isHuman, turnstileOn } from '../src/turnstile.ts';

const env = { TURNSTILE_SITE_KEY: 'site', TURNSTILE_SECRET: 'secret', TURNSTILE_HOSTNAMES: 'salon.example' };
const good = { success: true, action: 'booking', hostname: 'salon.example' };
const realFetch = globalThis.fetch;
const answer = (body, status = 200) => { globalThis.fetch = async () => new Response(JSON.stringify(body), { status }); };
afterEach(() => { globalThis.fetch = realFetch; });

test('the check is off until both keys are set', () => {
  assert.equal(turnstileOn({ ...env, TURNSTILE_SECRET: undefined }), false);
  assert.equal(turnstileOn({ ...env, TURNSTILE_SITE_KEY: '' }), false);
  assert.equal(turnstileOn(env), true);
});

test('a token Cloudflare accepts for this form on this site passes', async () => {
  answer(good);
  assert.equal(await isHuman(env, 'token', '1.2.3.4'), true);
});

test('a token is refused when Cloudflare says no, or it is for another form or site', async () => {
  for (const bad of [{ success: false }, { action: 'login' }, { hostname: 'evil.example' }]) {
    answer({ ...good, ...bad });
    assert.equal(await isHuman(env, 'token', ''), false, JSON.stringify(bad));
  }
});

test('missing, oversized or non-text tokens are refused without asking Cloudflare', async () => {
  globalThis.fetch = async () => { throw new Error('should not be called'); };
  for (const bad of [undefined, '', 'x'.repeat(2049), { a: 1 }]) assert.equal(await isHuman(env, bad, ''), false);
});

test('if Cloudflare cannot be reached or answers with an error, the booking is refused', async () => {
  globalThis.fetch = async () => { throw new Error('offline'); };
  assert.equal(await isHuman(env, 'token', ''), false);
  answer(good, 500);
  assert.equal(await isHuman(env, 'token', ''), false);
});
