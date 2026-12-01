# Security policy

Breachbeam is a static site plus one small Cloudflare Pages Function. The browser does the
sensitive work; the server never receives a password.

## Reporting a vulnerability

Email **security@breachbeam.com** with:

- the affected URL or file,
- steps to reproduce,
- the impact you believe it has,
- how you would like to be credited (or "anonymous").

Please do not open a public issue for a live vulnerability. Give us a chance to fix it before
publishing — 90 days is a reasonable default, sooner if a fix ships sooner.

We aim to acknowledge within **3 working days** and give an initial assessment within **10**.
There is no paid bounty, but good-faith reports are credited if you want that.

## Safe harbour

We will not pursue legal action for good-faith research that stays in scope: no access to other
people's data, no denial of service, no social engineering of our providers or users, and no
testing against third-party services we rely on (Cloudflare, Pwned Passwords, Resend). If you are
unsure, ask first at the address above.

## Out of scope

- Missing security headers on assets that are not HTML.
- Reports that require a compromised device, a malicious browser extension, or physical access.
- The fact that a five-character SHA-1 prefix is sent to the breach API — that is the documented
  design (k-anonymity), explained at <https://breachbeam.com/security>.
- Email authentication for the sending domain, until DNS records are configured.
- Automated scanner output without a demonstrated impact.

## What is in place

- HTTPS only, TLS 1.2+, HSTS (2 years, preload).
- Strict Content Security Policy: `default-src 'none'`, same-origin scripts and styles, one allowed
  outbound origin (`api.pwnedpasswords.com`).
- `frame-ancestors 'none'` / `X-Frame-Options: DENY`, `no-referrer`, COOP/CORP same-origin,
  restrictive `Permissions-Policy`.
- No cookies, no localStorage/sessionStorage/IndexedDB writes, no analytics, no third-party scripts.
- Contact form: same-origin POST check, JSON-only, length limits, honeypot, per-IP rate limiting,
  server-side API key, HTML-escaped email body.
- No runtime dependencies; all third-party credentials live as Cloudflare secrets.

## Supported versions

The live deployment from `main` is the only supported version.
