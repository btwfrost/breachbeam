/**
 * Site-wide edge middleware.
 *
 * Two jobs the static config cannot do on Cloudflare Pages:
 *
 *  1. Redirect www to the apex host. A `_redirects` rule for a domain is skipped
 *     whenever a static file matches the path, so the request has to be handled
 *     before assets are resolved.
 *  2. Hide development files that live in the same directory as the site
 *     (`wrangler.toml`, `serve.mjs`, repository metadata). A matching static
 *     asset always wins over a `_redirects` 404 rule, so those requests are
 *     stopped here instead.
 *
 * Everything else falls straight through to the assets and functions.
 */

const APEX = 'breachbeam.com';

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

export async function onRequest(context) {
  const url = new URL(context.request.url);
  const host = url.hostname.toLowerCase();

  if (host.startsWith('www.')) {
    return Response.redirect(`https://${host.slice(4)}${url.pathname}${url.search}`, 301);
  }

  const path = url.pathname.toLowerCase().replace(/\/{2,}/g, '/');
  if (HIDDEN.has(path) || path.startsWith('/.git') || path.startsWith('/functions/')) {
    return notFound();
  }

  return context.next();
}
