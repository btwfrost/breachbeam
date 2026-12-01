// Tiny static server for the local preview. Nothing here ships with the site.
// It mirrors Cloudflare Pages behaviour where it matters: clean URLs and the
// security headers from `_headers` (so CSP is tested locally, not in production).
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const host = '127.0.0.1';
const port = Number(process.env.PORT) || 4517;

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
};

/** Read the site-wide header block (the one starting with `/*`) from _headers. */
async function globalHeaders() {
  const headers = {};
  try {
    const source = await readFile(join(root, '_headers'), 'utf8');
    const block = source.split(/\r?\n\r?\n/).find((part) => part.trimStart().startsWith('/*'));
    if (!block) return headers;
    for (const line of block.split(/\r?\n/).slice(1)) {
      const index = line.indexOf(':');
      if (index < 1) continue;
      const name = line.slice(0, index).trim();
      const value = line.slice(index + 1).trim();
      if (name && value) headers[name] = value;
    }
  } catch {
    /* no _headers file: serve without them */
  }
  return headers;
}

const baseHeaders = await globalHeaders();

async function resolveFile(pathname) {
  const candidates = [pathname];
  if (pathname.endsWith('/')) candidates.push(`${pathname}index.html`);
  // `/blog` has no .html of its own: it is the directory index, as on Pages.
  else if (!extname(pathname)) candidates.push(`${pathname}.html`, `${pathname}/index.html`);

  for (const candidate of candidates) {
    const filePath = normalize(join(root, candidate));
    if (!filePath.startsWith(root)) return null;
    const info = await stat(filePath).catch(() => null);
    if (info && info.isFile()) return filePath;
  }
  return null;
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${host}:${port}`);
    const pathname = decodeURIComponent(url.pathname);

    const filePath = (await resolveFile(pathname)) || (await resolveFile('/404.html'));

    if (!filePath) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
      return;
    }

    let body = await readFile(filePath);
    // Production stamps asset URLs with the deploy hash and injects the Turnstile
    // site key (functions/_middleware.js); the test key always passes locally.
    if (filePath.endsWith('.html')) body = Buffer.from(body.toString('utf8').replaceAll('__V__', 'dev').replaceAll('__TURNSTILE_SITE_KEY__', '1x00000000000000000000AA'), 'utf8');
    const isMissing = filePath.endsWith('404.html') && !pathname.startsWith('/404');
    res.writeHead(isMissing ? 404 : 200, {
      ...baseHeaders,
      'content-type': types[extname(filePath).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(body);
  } catch {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }).end('Server error');
  }
}).listen(port, host, () => {
  console.log(`Breachbeam preview ready on http://${host}:${port} (pid ${process.pid})`);
});
