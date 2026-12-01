/**
 * POST /api/email — Cloudflare Pages Function.
 *
 * Looks an email address up in Have I Been Pwned's breach catalogue.
 *
 * This is the one check that cannot happen in the browser: the breach index is
 * keyed by the account itself, so k-anonymity does not apply and the address has
 * to be sent to a server. It goes to this function, then to HIBP with the
 * owner's API key, and is never written to a database, a log or a cache. The
 * response is a list of public breach records — nothing about the visitor.
 *
 * Required secret: HIBP_API_KEY (Have I Been Pwned API v3 key).
 */

import { verifyChallenge, challengeFailed } from '../_turnstile.js';

const HIBP_ENDPOINT = 'https://haveibeenpwned.com/api/v3/breachedaccount/';
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const MAX_BREACHES = 40;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Best-effort, per-isolate rate limiting. Cloudflare may run several isolates. */
const recent = new Map();

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

function rateLimited(key) {
  const now = Date.now();
  const hits = (recent.get(key) || []).filter((time) => now - time < WINDOW_MS);
  if (hits.length >= MAX_PER_WINDOW) {
    recent.set(key, hits);
    return true;
  }
  hits.push(now);
  recent.set(key, hits);
  if (recent.size > 5000) recent.clear();
  return false;
}

function normalise(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

/** Keep only the fields the page renders, and never trust their types. */
function shape(breach) {
  return {
    name: String(breach.Name || ''),
    title: String(breach.Title || breach.Name || 'Unknown breach'),
    domain: breach.Domain ? String(breach.Domain) : '',
    date: breach.BreachDate ? String(breach.BreachDate).slice(0, 10) : '',
    pwnCount: Number.isFinite(breach.PwnCount) ? breach.PwnCount : 0,
    dataClasses: Array.isArray(breach.DataClasses)
      ? breach.DataClasses.slice(0, 12).map((entry) => String(entry))
      : [],
    verified: breach.IsVerified === true,
    sensitive: breach.IsSensitive === true,
  };
}

export async function onRequestPost(context) {
  const { request, env } = context;

  const key = env && env.HIBP_API_KEY;
  if (!key) return json(503, { error: 'email_check_not_configured' });

  let payload;
  try {
    payload = await request.json();
  } catch {
    return json(400, { error: 'invalid_body' });
  }

  const email = normalise(payload && payload.email);
  if (!email || email.length > 254 || !EMAIL.test(email)) {
    return json(422, { error: 'invalid_email' });
  }

  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  if (rateLimited(ip)) return json(429, { error: 'rate_limited' });

  // Bots stop here, before a Have I Been Pwned lookup is spent.
  const challenge = await verifyChallenge(request, env);
  if (!challenge.ok) {
    console.warn('email_challenge_failed', challenge.reason);
    return challengeFailed();
  }

  const url = new URL(HIBP_ENDPOINT + encodeURIComponent(email));
  url.searchParams.set('truncateResponse', 'false');

  let response;
  try {
    response = await fetch(url, {
      headers: {
        'hibp-api-key': key,
        'user-agent': 'Breachbeam-EmailCheck/1.0 (+https://breachbeam.com)',
        accept: 'application/json',
      },
    });
  } catch {
    return json(503, { error: 'upstream_unreachable' });
  }

  // HIBP answers 404 when the address is not in any breach — that is a good result.
  if (response.status === 404) return json(200, { email, breaches: [], truncated: false });
  if (response.status === 401 || response.status === 403) {
    return json(503, { error: 'email_check_unavailable' });
  }
  if (response.status === 429) return json(429, { error: 'upstream_rate_limited' });
  if (!response.ok) return json(503, { error: 'upstream_error' });

  let data;
  try {
    data = await response.json();
  } catch {
    return json(503, { error: 'upstream_error' });
  }
  if (!Array.isArray(data)) return json(503, { error: 'upstream_error' });

  const breaches = data
    .filter((breach) => breach && typeof breach === 'object')
    .map(shape)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, MAX_BREACHES);

  return json(200, { email, breaches, truncated: data.length > MAX_BREACHES });
}

export async function onRequestGet() {
  return new Response('Method Not Allowed', {
    status: 405,
    headers: { allow: 'POST', 'cache-control': 'no-store' },
  });
}
