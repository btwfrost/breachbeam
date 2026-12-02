/**
 * Site-wide edge middleware.
 *
 * Three jobs the static config cannot do on Cloudflare Pages:
 *
 *  1. Redirect www to the apex host. A `_redirects` rule for a domain is skipped
 *     whenever a static file matches the path, so the request has to be handled
 *     before assets are resolved.
 *  2. Hide development files that live in the same directory as the site
 *     (`wrangler.toml`, `serve.mjs`, repository metadata). A matching static
 *     asset always wins over a `_redirects` 404 rule, so those requests are
 *     stopped here instead.
 *  3. Stamp every HTML page with the deployment's commit hash, replacing the
 *     `__V__` placeholder in `styles.css?v=__V__` and friends. Pages pins a
 *     four-hour cache on CSS and JS, so an asset URL that never changes keeps
 *     serving an old file after a deploy; this makes the stamp automatic.
 *
 * Everything else falls straight through to the assets and functions.
 */

const APEX = 'breachbeam.com';
const PLACEHOLDER = '__V__';
const SITE_KEY = '__TURNSTILE_SITE_KEY__';

const HIDDEN = new Set([
  '/.gitattributes',
  '/.gitignore',
  '/_headers',
  '/_redirects',
  '/license',
  '/package-lock.json',
  '/package.json',
  '/readme.md',
  '/security.md',
  '/serve.mjs',
  '/wrangler.jsonc',
  '/wrangler.toml',
]);

function notFound() {
  return new Response(
    '<!doctype html><meta charset="utf-8"><title>Not found</title>' +
      '<meta name="robots" content="noindex"><p>Not found. <a href="/">Back to Breachbeam</a>.</p>',
    {
      status: 404,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'x-robots-tag': 'noindex',
      },
    }
  );
}

/** A stable, unique stamp for this deployment. */
function assetVersion(env) {
  const sha = (env && env.CF_PAGES_COMMIT_SHA) || '';
  if (sha) return sha.slice(0, 10);
  const branch = (env && env.CF_PAGES_BRANCH) || 'dev';
  return `dev-${branch}`;
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  const host = url.hostname.toLowerCase();

  // Redirect to the apex by name, never by rewriting an attacker-controlled Host.
  if (host === `www.${APEX}`) {
    return Response.redirect(`https://${APEX}${url.pathname}${url.search}`, 301);
  }

  // Pages decodes the path when it resolves an asset, so matching the encoded
  // form let `/%52EADME.md` through while this code saw no `/readme`. Decode
  // first (twice, because a double-encoded request is decoded twice on the way
  // in), then match. A malformed escape is left as-is rather than thrown on.
  let path = url.pathname;
  for (let pass = 0; pass < 2; pass += 1) {
    let decoded;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      break;
    }
    if (decoded === path) break;
    path = decoded;
  }
  path = path.toLowerCase().replace(/\/{2,}/g, '/');

  if (
    HIDDEN.has(path) ||
    path.startsWith('/.git') ||
    path.startsWith('/functions/') ||
    path.startsWith('/scripts/') ||
    path.startsWith('/docs/') ||
    path.startsWith('/data/') ||
    path.startsWith('/.github/') ||
    path.startsWith('/blog/posts/')
  ) {
    return notFound();
  }

  const response = await context.next();

  const type = response.headers.get('content-type') || '';
  if (!type.includes('text/html')) return response;

  let body = await response.text();
  if (!body.includes(PLACEHOLDER) && !body.includes(SITE_KEY)) return response;

  body = body.replaceAll(PLACEHOLDER, assetVersion(context.env));
  // The Turnstile site key is public by design; the secret never leaves Functions.
  body = body.replaceAll(SITE_KEY, (context.env && context.env.site_key_turn) || '');

  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('etag');

  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
