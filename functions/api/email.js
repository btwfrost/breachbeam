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
 * Every lookup costs quota, and the endpoint answers "is this address in a
 * breach?" for anyone who can reach it, so it is the most abuse-prone route on
 * the site. It is gated by: same-origin, JSON only, an 8 KB body cap, a
 * per-IP and per-isolate rate limit, Turnstile, and the zone rate-limiting rule
 * in front of /api/.
 *
 * Required secret: HIBP_API_KEY (Have I Been Pwned API v3 key).
 */

import { verifyChallenge, challengeFailed, challengeUnavailable } from '../_turnstile.js';
import { createLimiter, clientKey } from '../_ratelimit.js';

const HIBP_ENDPOINT = 'https://haveibeenpwned.com/api/v3/breachedaccount/';
const MAX_BREACHES = 40;
const MAX_BODY_BYTES = 8192;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** 5 per IP per 10 minutes; 300 per isolate per hour as a spend ceiling. */
const take = createLimiter({
  maxPerKey: 5,
  windowMs: 10 * 60 * 1000,
  maxGlobal: 300,
  globalWindowMs: 60 * 60 * 1000,
});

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
  try {
    return await handle(context);
  } catch (error) {
    // A thrown error here would become a platform error page, which is both
    // ugly and a leak of internals. Answer in JSON instead.
    console.error('email_unhandled', error && error.name, error && error.message);
    return json(500, { error: 'internal_error' });
  }
}

async function handle({ request, env }) {
  const key = env && env.HIBP_API_KEY;
  if (!key) return json(503, { error: 'email_check_not_configured' });

  const url = new URL(request.url);

  // Same-origin only: another site must not be able to spend this quota with
  // its visitors' addresses, or use the endpoint as a silent oracle.
  const origin = request.headers.get('origin');
  if (origin) {
    let host = '';
    try {
      host = new URL(origin).host;
    } catch {
      return json(403, { error: 'forbidden_origin' });
    }
    if (host !== url.host) return json(403, { error: 'forbidden_origin' });
  }

  const contentType = request.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    return json(415, { error: 'unsupported_media_type' });
  }

  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_BODY_BYTES) return json(413, { error: 'payload_too_large' });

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

  const limit = take(clientKey(request));
  if (!limit.ok) {
    return json(429, { error: limit.reason === 'global' ? 'quota_exhausted' : 'rate_limited' });
  }

  // Bots stop here, before a Have I Been Pwned lookup is spent.
  const challenge = await verifyChallenge(request, env);
  if (!challenge.ok) {
    console.warn('email_challenge_failed', challenge.reason);
    return challenge.reason === 'not_configured' ? challengeUnavailable() : challengeFailed();
  }

  const target = new URL(HIBP_ENDPOINT + encodeURIComponent(email));
  target.searchParams.set('truncateResponse', 'false');

  let response;
  try {
    response = await fetch(target, {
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
