/**
 * GET /api/breaches — the Have I Been Pwned breach catalogue, read-only.
 *
 * The directory pages themselves are static: they are generated from
 * `data/breaches.json`, and the daily GitHub Action refreshes that file from
 * this endpoint, which is what lets the site update without any secret living
 * in the repository. The HIBP key stays here, in the Pages environment.
 *
 * Cost control matters because one call to HIBP returns the whole catalogue:
 * the upstream response is cached in the colo for six hours, so a busy day
 * costs a handful of requests rather than one per visitor, and the per-IP
 * limiter keeps a single client from turning the endpoint into a proxy.
 *
 * Required secret: HIBP_API_KEY (Have I Been Pwned API v3 key).
 */

import { createLimiter, clientKey } from '../_ratelimit.js';

const HIBP_ENDPOINT = 'https://haveibeenpwned.com/api/v3/breaches';
const CACHE_SECONDS = 6 * 60 * 60;

/** 20 catalogue reads per IP per hour: the action needs one. */
const take = createLimiter({
  maxPerKey: 20,
  windowMs: 60 * 60 * 1000,
  maxGlobal: 400,
  globalWindowMs: 60 * 60 * 1000,
});

function json(status, body, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extra,
    },
  });
}

async function catalogue(request, env) {
  const key = env && env.HIBP_API_KEY;
  if (!key) {
    return json(503, { error: 'The breach catalogue source is not configured.' });
  }

  const limit = take(clientKey(request));
  if (!limit.ok) {
    return json(429, { error: limit.reason === 'global' ? 'quota_exhausted' : 'rate_limited' }, { 'retry-after': '600' });
  }

  let upstream;
  try {
    upstream = await fetch(HIBP_ENDPOINT, {
      headers: {
        'hibp-api-key': key,
        'user-agent': 'Breachbeam breach directory',
        accept: 'application/json',
      },
      // Cache the catalogue at the edge; HIBP updates it a few times a month.
      cf: { cacheTtl: CACHE_SECONDS, cacheEverything: true },
    });
  } catch {
    return json(503, { error: 'The breach catalogue source is unreachable.' });
  }

  if (!upstream.ok) {
    return json(503, { error: 'The breach catalogue source refused the request.' });
  }

  let catalogue;
  try {
    catalogue = await upstream.json();
  } catch {
    return json(503, { error: 'The breach catalogue source returned unreadable data.' });
  }

  if (!Array.isArray(catalogue)) {
    return json(503, { error: 'The breach catalogue source returned an unexpected shape.' });
  }

  return json(
    200,
    {
      updated: new Date().toISOString().slice(0, 10),
      source: 'Have I Been Pwned',
      breaches: catalogue,
    },
    { 'cache-control': `public, max-age=${CACHE_SECONDS}` }
  );
}

export function onRequest({ request, env }) {
  if (request.method === 'GET') return catalogue(request, env);
  return new Response('Method not allowed', {
    status: 405,
    headers: { allow: 'GET', 'cache-control': 'no-store' },
  });
}
