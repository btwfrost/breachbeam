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

/**
 * Files that are never public, matched by name wherever they appear. Name
 * matching matters: a prefix check alone is defeated by `..` between the root
 * and the file.
 */
const HIDDEN_NAMES = new Set([
  '.env',
  '.env.local',
  '.dev.vars',
  '.gitattributes',
  '.gitignore',
  '_headers',
  '_redirects',
  'license',
  'package-lock.json',
  'package.json',
  'readme.md',
  'security.md',
  'serve.mjs',
  'wrangler.jsonc',
  'wrangler.toml',
]);

/** Root directories whose whole tree is internal. */
const HIDDEN_ROOTS = [
  '/.git',
  '/functions',
  '/scripts',
  '/docs',
  '/data',
  '/.github',
  '/blog/posts',
  // The Firefox add-on source and its packaged zip; published through AMO, not
  // through the site.
  '/extension',
  '/dist',
];

/**
 * Resolve a request path to the form the asset server will actually read.
 *
 * Cloudflare decodes before it looks for a file, so the checks have to look at
 * the decoded path too — repeatedly, since `%252e` decodes to `%2e` and then to
 * `.`. Backslashes are folded, because some stacks treat them as separators,
 * and `.`/`..` are resolved here rather than trusted to URL canonicalisation:
 * a path that climbs above the root is refused outright.
 */
function normalisePath(raw) {
  const clean = (value) => value.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\\/g, '/');
  let path = clean(raw);

  for (let pass = 0; pass < 4; pass += 1) {
    let decoded;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      break; // malformed escape: leave it encoded, it will not resolve to a file
    }
    if (decoded === path) break;
    path = clean(decoded);
  }

  const segments = [];
  let escaped = false;
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!segments.length) escaped = true;
      else segments.pop();
      continue;
    }
    segments.push(part);
  }

  return { path: `/${segments.join('/')}`, escaped };
}

function isHiddenPath(path, escaped) {
  if (escaped) return true;
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (HIDDEN_NAMES.has(name)) return true;
  return HIDDEN_ROOTS.some((root) => path === root || path.startsWith(`${root}/`));
}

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

  const normalised = normalisePath(url.pathname);
  if (isHiddenPath(normalised.path.toLowerCase(), normalised.escaped)) {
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
