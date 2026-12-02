#!/usr/bin/env node
/**
 * Function tests: the catalogue endpoint, the email endpoint's gates, and the
 * rate limiter's fairness. These used to be ad-hoc checks run by hand against
 * the deployed site; keeping them here means CI fails if the field whitelist or
 * the fail-closed Turnstile check regresses.
 *
 *   node scripts/check-api.mjs
 *
 * No network: `fetch` is stubbed for every case that would reach HIBP.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const load = (path) => import(pathToFileURL(join(ROOT, path)).href);

const catalogue = await load('functions/api/breaches.js');
const email = await load('functions/api/email.js');
const { createLimiter } = await load('functions/_ratelimit.js');

const FACTS = new Set([
  'Name',
  'Title',
  'Domain',
  'BreachDate',
  'AddedDate',
  'PwnCount',
  'DataClasses',
  'IsVerified',
  'IsSensitive',
  'IsFabricated',
  'IsRetired',
  'IsSpamList',
  'IsMalware',
  'IsStealerLog',
  'IsSubscriptionFree',
]);

function withFetch(handler) {
  const real = globalThis.fetch;
  globalThis.fetch = handler;
  return () => {
    globalThis.fetch = real;
  };
}

const ip = (address) => ({ 'cf-connecting-ip': address });

/* ------------------------------------------------------------- catalogue */

test('the catalogue returns facts only, never HIBP prose', async () => {
  const record = {
    Name: 'Adobe',
    Title: 'Adobe',
    Description: 'HIBP prose that must not be republished',
    LogoPath: 'https://example.invalid/adobe.png',
    PwnCount: 152445165,
    DataClasses: ['Email addresses', 'Passwords'],
    IsVerified: true,
  };
  const restore = withFetch(async () => new Response(JSON.stringify([record]), { status: 200 }));
  const response = await catalogue.onRequest({
    request: new Request('https://breachbeam.com/api/breaches', { headers: ip('10.0.0.1') }),
    env: { HIBP_API_KEY: 'test-key' },
  });
  restore();

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.breaches.length, 1);
  for (const field of Object.keys(body.breaches[0])) {
    assert.ok(FACTS.has(field), `unexpected field ${field}`);
  }
  assert.equal(body.breaches[0].Name, 'Adobe');
  assert.equal(body.breaches[0].Description, undefined);
  assert.match(response.headers.get('cache-control'), /max-age=\d+/);
});

test('the catalogue is unavailable without a key, and read-only', async () => {
  const noKey = await catalogue.onRequest({
    request: new Request('https://breachbeam.com/api/breaches', { headers: ip('10.0.0.2') }),
    env: {},
  });
  assert.equal(noKey.status, 503);

  const post = await catalogue.onRequest({
    request: new Request('https://breachbeam.com/api/breaches', { method: 'POST', headers: ip('10.0.0.3') }),
    env: { HIBP_API_KEY: 'test-key' },
  });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, OPTIONS');

  // A cross-origin preflight has to succeed, or the documented browser use
  // of the API fails even though GET is allowed.
  const preflight = await catalogue.onRequest({
    request: new Request('https://breachbeam.com/api/breaches', {
      method: 'OPTIONS',
      headers: { ...ip('10.0.0.3'), origin: 'https://example.com' },
    }),
    env: {},
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
  assert.match(preflight.headers.get('access-control-allow-methods'), /GET/);
});

test('an upstream failure is reported as 503, not thrown', async () => {
  const restore = withFetch(async () => new Response('nope', { status: 500 }));
  const response = await catalogue.onRequest({
    request: new Request('https://breachbeam.com/api/breaches', { headers: ip('10.0.0.4') }),
    env: { HIBP_API_KEY: 'test-key' },
  });
  restore();
  assert.equal(response.status, 503);
});

/* ---------------------------------------------------------------- limiter */

test('a rejected key does not spend the isolate budget', () => {
  const take = createLimiter({ maxPerKey: 1, windowMs: 60_000, maxGlobal: 2, globalWindowMs: 60_000 });
  assert.equal(take('a').ok, true);
  assert.deepEqual(take('a'), { ok: false, reason: 'key' });
  // If the rejected call had charged the isolate, this would be refused.
  assert.equal(take('b').ok, true);
  assert.deepEqual(take('c'), { ok: false, reason: 'global' });
});

/* ------------------------------------------------------------------ email */

const emailRequest = (origin, address = 'someone@example.com', extra = {}) =>
  new Request('https://breachbeam.com/api/email', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}), ...extra },
    body: JSON.stringify({ email: address }),
  });

test('the email check refuses a foreign origin', async () => {
  const response = await email.onRequestPost({
    request: emailRequest('https://evil.example', 'someone@example.com', ip('10.1.0.1')),
    env: { HIBP_API_KEY: 'test-key' },
  });
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: 'forbidden_origin' });
});

test('the email check requires JSON and a plausible address', async () => {
  const notJson = new Request('https://breachbeam.com/api/email', {
    method: 'POST',
    headers: { 'content-type': 'text/plain', 'cf-connecting-ip': '10.1.0.2' },
    body: 'email=someone@example.com',
  });
  const wrongType = await email.onRequestPost({ request: notJson, env: { HIBP_API_KEY: 'test-key' } });
  assert.equal(wrongType.status, 415);

  const badEmail = await email.onRequestPost({
    request: emailRequest(null, 'not-an-address', ip('10.1.0.3')),
    env: { HIBP_API_KEY: 'test-key' },
  });
  assert.equal(badEmail.status, 422);
});

test('Turnstile fails closed on a public host with no secret', async () => {
  const response = await email.onRequestPost({
    request: emailRequest('https://breachbeam.com', 'someone@example.com', ip('10.1.0.4')),
    env: { HIBP_API_KEY: 'test-key' },
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'challenge_unavailable' });
});

test('loopback may run without a secret, and a miss is a good result', async () => {
  const restore = withFetch(async () => new Response('', { status: 404 }));
  const response = await email.onRequestPost({
    request: new Request('http://localhost:8788/api/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.1.0.5' },
      body: JSON.stringify({ email: 'someone@example.com' }),
    }),
    env: { HIBP_API_KEY: 'test-key' },
  });
  restore();
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.breaches, []);
  assert.equal(body.truncated, false);
});

test('a missing HIBP key is a clear 503', async () => {
  const response = await email.onRequestPost({
    request: emailRequest('https://breachbeam.com', 'someone@example.com', ip('10.1.0.6')),
    env: {},
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'email_check_not_configured' });
});
