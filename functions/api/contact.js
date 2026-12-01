/**
 * POST /api/contact — Cloudflare Pages Function.
 *
 * Sends a contact-form message to the site owner through Resend. No database,
 * no logging of message bodies, no third-party tracker. The browser never
 * talks to the email provider directly.
 */

import { verifyChallenge, challengeFailed } from '../_turnstile.js';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const LIMITS = { name: 100, email: 254, message: 5000, topic: 40 };

/** Best-effort, per-isolate rate limiting. Cloudflare may run several isolates. */
const recent = new Map();

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

/**
 * Normalise a field. Single-line fields lose every control character —
 * including CR/LF, so nothing can be injected into a mail header.
 * Multiline fields keep newlines but still drop the rest.
 */
function clean(value, max, multiline = false) {
  if (typeof value !== 'string') return '';
  const normalised = value.replace(/\r\n?/g, '\n');
  const stripped = multiline
    ? normalised.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    : normalised.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s{2,}/g, ' ');
  return stripped.trim().slice(0, max);
}

function escapeHtml(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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

export async function onRequestPost(context) {
  try {
    return await handle(context);
  } catch (error) {
    // Never let a malformed request become a platform error page.
    console.error('contact_unhandled', error && error.name, error && error.message);
    return json(500, { error: 'internal_error' });
  }
}

async function handle({ request, env }) {
  const url = new URL(request.url);

  // Same-origin only: a form post must not be usable from another site.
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

  // Refuse oversized bodies before parsing them.
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > 16384) return json(413, { error: 'payload_too_large' });

  let payload;
  try {
    payload = await request.json();
  } catch {
    return json(400, { error: 'invalid_json' });
  }

  if (!payload || typeof payload !== 'object') return json(400, { error: 'invalid_body' });

  // Honeypot: real people never fill a hidden field.
  if (clean(payload.website, 200)) return json(200, { ok: true });

  const name = clean(payload.name, LIMITS.name);
  const email = clean(payload.email, LIMITS.email);
  const topic = clean(payload.topic, LIMITS.topic) || 'general';
  const message = clean(payload.message, LIMITS.message, true);
  const consent = payload.consent === true;

  if (name.length < 2) return json(422, { error: 'invalid_name', field: 'name' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return json(422, { error: 'invalid_email', field: 'email' });
  }
  if (message.length < 10) return json(422, { error: 'invalid_message', field: 'message' });
  if (!consent) return json(422, { error: 'consent_required', field: 'consent' });

  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  if (rateLimited(ip)) return json(429, { error: 'rate_limited' });

  // Bots stop here, before Resend is charged for a send.
  const challenge = await verifyChallenge(request, env);
  if (!challenge.ok) {
    console.warn('contact_challenge_failed', challenge.reason);
    return challengeFailed();
  }

  const apiKey = env.RESEND_API_KEY;
  if (!apiKey) return json(503, { error: 'email_not_configured' });

  // Defaults mean the form works with only the API key configured; both are
  // overridable with CONTACT_TO / CONTACT_FROM in the Pages environment.
  const to = env.CONTACT_TO || 'hello@breachbeam.com';
  const from = env.CONTACT_FROM || 'Breachbeam <contact@breachbeam.com>';

  const safe = {
    name: escapeHtml(name),
    email: escapeHtml(email),
    topic: escapeHtml(topic),
    message: escapeHtml(message).replace(/\n/g, '<br />'),
  };

  const subject = `[Breachbeam] ${topic} — ${name}`.replace(/[\r\n]/g, ' ').slice(0, 150);

  const text = [
    `Topic: ${topic}`,
    `From: ${name} <${email}>`,
    '',
    message,
    '',
    '—',
    'Sent from the Breachbeam contact form.',
  ].join('\n');

  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;line-height:1.6;color:#111">
  <p style="margin:0 0 12px"><strong>Topic:</strong> ${safe.topic}</p>
  <p style="margin:0 0 12px"><strong>From:</strong> ${safe.name} &lt;${safe.email}&gt;</p>
  <hr style="border:0;border-top:1px solid #ddd;margin:16px 0" />
  <p style="margin:0">${safe.message}</p>
  <hr style="border:0;border-top:1px solid #ddd;margin:16px 0" />
  <p style="margin:0;color:#666;font-size:12px">Sent from the Breachbeam contact form.</p>
</div>`;

  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [to],
        reply_to: email,
        subject,
        text,
        html,
      }),
    });

    if (!response.ok) {
      console.error('resend_failed', response.status);
      return json(503, { error: 'send_failed' });
    }
  } catch (error) {
    console.error('resend_error', error && error.message);
    return json(503, { error: 'send_failed' });
  }

  return json(200, { ok: true });
}

// Any other method is rejected here; Cloudflare Pages answers unhandled
// methods with 405 on its own, but an explicit answer keeps the JSON shape.
export async function onRequestGet() {
  return json(405, { error: 'method_not_allowed' });
}
