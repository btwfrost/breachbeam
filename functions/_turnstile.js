/**
 * Cloudflare Turnstile verification, shared by /api/contact and /api/email.
 *
 * Both endpoints cost money or quota — a Resend send, a Have I Been Pwned
 * lookup — so a token is checked before either one is called. The browser
 * renders the widget with the site key (public, injected into the HTML by
 * `_middleware.js`); the secret stays here as `site_key_sec`.
 *
 * If no secret is configured the check fails closed: a public host with no
 * secret is a misconfiguration, and skipping the challenge there turns both
 * endpoints into unauthenticated spend. Loopback is the one exception, so
 * `wrangler pages dev` and local previews still work without a secret.
 */

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TIMEOUT_MS = 6000;

function isLoopback(request) {
  try {
    const host = new URL(request.url).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

/** @returns {Promise<{ok: boolean, configured: boolean, reason?: string}>} */
export async function verifyChallenge(request, env) {
  const secret = env.site_key_sec || env.TURNSTILE_SECRET || '';
  if (!secret) {
    // A browser on this machine cannot be given a secret, and never could be
    // challenged: allow it, and refuse everyone else rather than spend quota
    // unchallenged.
    if (isLoopback(request)) return { ok: true, configured: false, reason: 'not_configured_local' };
    console.error('turnstile_not_configured');
    return { ok: false, configured: false, reason: 'not_configured' };
  }

  const token = (request.headers.get('cf-turnstile-response') || '').trim();
  if (!token || token.length > 2048) {
    return { ok: false, configured: true, reason: 'missing_token' };
  }

  const form = new FormData();
  form.append('secret', secret);
  form.append('response', token);
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) form.append('remoteip', ip);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(VERIFY_URL, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });
    if (!response.ok) {
      console.error('turnstile_http', response.status);
      return { ok: false, configured: true, reason: 'verify_http' };
    }
    const result = await response.json();
    if (result && result.success === true) return { ok: true, configured: true };
    const codes = (result && result['error-codes']) || [];
    return { ok: false, configured: true, reason: codes.join(',') || 'failed' };
  } catch (error) {
    console.error('turnstile_error', error && error.message);
    return { ok: false, configured: true, reason: 'verify_unreachable' };
  } finally {
    clearTimeout(timer);
  }
}

/** The challenge could not be run at all — a server fault, not a bad token. */
export function challengeUnavailable() {
  return new Response(JSON.stringify({ error: 'challenge_unavailable' }), {
    status: 503,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

/** Identical failure shape from both endpoints: no detail for an attacker. */
export function challengeFailed() {
  return new Response(JSON.stringify({ error: 'challenge_failed' }), {
    status: 403,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}
