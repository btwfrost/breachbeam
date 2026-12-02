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
      // The catalogue is public facts and documented at /api/, so a page on
      // another origin can read it. The per-IP limiter still applies.
      'access-control-allow-origin': '*',
      'cross-origin-resource-policy': 'cross-origin',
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

  // Only the facts the directory needs. HIBP's descriptions are its prose, and
  // this repository deliberately does not republish them; the response used to
  // carry all of it (1.1 MB per call) as a free, keyless mirror.
  const FIELDS = [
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
  ];
  const facts = catalogue.map((record) => {
    const shaped = {};
    for (const field of FIELDS) if (record && record[field] !== undefined) shaped[field] = record[field];
    return shaped;
  });

  return json(
    200,
    {
      updated: new Date().toISOString().slice(0, 10),
      source: 'Have I Been Pwned',
      breaches: facts,
    },
    { 'cache-control': `public, max-age=${CACHE_SECONDS}` }
  );
}

export function onRequest({ request, env }) {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, OPTIONS',
        'access-control-max-age': '86400',
        'cache-control': 'no-store',
      },
    });
  }
  if (request.method === 'GET') return catalogue(request, env);
  return new Response('Method not allowed', {
    status: 405,
    headers: {
      allow: 'GET, OPTIONS',
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
    },
  });
}
