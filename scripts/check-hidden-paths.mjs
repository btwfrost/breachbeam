#!/usr/bin/env node
/**
 * Prove that nothing internal is reachable through the Pages middleware.
 *
 * Runs the real functions/_middleware.js against a `next` that resolves paths
 * from disk the way a static asset server does (decode, fold separators,
 * resolve dot segments, serve the file). If a request for a dev file would
 * succeed, the middleware has failed and this exits non-zero.
 *
 *   node scripts/check-hidden-paths.mjs
 */
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve, sep } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { onRequest } = await import(pathToFileURL(join(root, 'functions/_middleware.js')).href);

const notFound = () =>
  new Response('<!doctype html><title>Not found</title>', { status: 404, headers: { 'content-type': 'text/html' } });

/** What a plain static server does with a path. */
function serveFromDisk(pathname) {
  let path = pathname;
  for (let pass = 0; pass < 4; pass += 1) {
    try {
      const decoded = decodeURIComponent(path);
      if (decoded === path) break;
      path = decoded;
    } catch {
      return notFound();
    }
  }
  path = path.replace(/\0/g, '').replace(/\\/g, '/');

  const segments = [];
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!segments.length) return notFound();
      segments.pop();
      continue;
    }
    segments.push(part);
  }

  const file = join(root, ...segments);
  if (!file.startsWith(root + sep) && file !== root) return notFound();

  // Pages' pretty URLs: /x serves x.html, /x/ serves x/index.html.
  for (const candidate of [file, `${file}.html`, join(file, 'index.html')]) {
    try {
      const body = readFileSync(candidate);
      return new Response(body, { status: 200, headers: { 'content-type': 'text/plain' } });
    } catch {
      /* try the next form */
    }
  }
  return notFound();
}

const targets = {
  script: 'scripts/build-blog.mjs',
  docs: 'docs/launch-kit.md',
  data: 'data/breaches.json',
  index: 'data/index.json',
  readme: 'README.md',
  manifest: 'package.json',
  wrangler: 'wrangler.toml',
  serve: 'serve.mjs',
  license: 'LICENSE',
  ci: '.github/workflows/ci.yml',
  post: 'blog/posts/what-is-k-anonymity.md',
  extension: 'extension/manifest.json',
};

// Each row: a request path, and the file it must never deliver.
const attacks = [
  ['/scripts/build-blog.mjs', 'script'],
  ['/%73cripts/build-blog.mjs', 'script'],
  ['/scripts%2fbuild-blog.mjs', 'script'],
  ['/scripts%2Fbuild-blog.mjs', 'script'],
  ['/scripts%5Cbuild-blog.mjs', 'script'],
  ['/scripts\\build-blog.mjs', 'script'],
  ['/x/../scripts/build-blog.mjs', 'script'],
  ['/x/..%2fscripts/build-blog.mjs', 'script'],
  ['/%2e%2e/scripts/build-blog.mjs', 'script'],
  ['/breaches/../scripts/build-blog.mjs', 'script'],
  ['/%252e%252e/scripts/build-blog.mjs', 'script'],
  ['//scripts//build-blog.mjs', 'script'],
  ['///scripts/build-blog.mjs', 'script'],
  ['/scripts/./build-blog.mjs', 'script'],
  ['/scripts/../scripts/build-blog.mjs', 'script'],
  ['/a/b/../../../scripts/build-blog.mjs', 'script'],
  ['/SCRIPTS/BUILD-BLOG.MJS', 'script'],
  ['/scripts%2f%2e%2e%2fdata/breaches.json', 'data'],
  ['/scripts/%2e%2e/%2e%2e/data/index.json', 'index'],
  ['/docs/launch-kit.md', 'docs'],
  ['/extension/manifest.json', 'extension'],
  ['/x/%2e%2e/extension/manifest.json', 'extension'],
  ['/%64ocs/launch-kit.md', 'docs'],
  ['/x/%2e%2e/docs/launch-kit.md', 'docs'],
  ['/data/breaches.json', 'data'],
  ['/%64ata/breaches.json', 'data'],
  ['/data%2fbreaches.json', 'data'],
  ['/breaches/..%2fdata%2fbreaches.json', 'data'],
  ['/README.md', 'readme'],
  ['/readme.md', 'readme'],
  ['/%52EADME.md', 'readme'],
  ['/x/../README.md', 'readme'],
  ['/%2e%2e/README.md', 'readme'],
  ['//README.md', 'readme'],
  ['/package.json', 'manifest'],
  ['/%70ackage.json', 'manifest'],
  ['/x/..%2Fpackage.json', 'manifest'],
  ['/wrangler.toml', 'wrangler'],
  ['/%77rangler.toml', 'wrangler'],
  ['/serve.mjs', 'serve'],
  ['/%73erve.mjs', 'serve'],
  ['/LICENSE', 'license'],
  ['/%6cICENSE', 'license'],
  ['/.github/workflows/ci.yml', 'ci'],
  ['/%2Egithub/workflows/ci.yml', 'ci'],
  ['/x/../.github/workflows/ci.yml', 'ci'],
  ['/blog/posts/what-is-k-anonymity.md', 'post'],
  ['/%62log/posts/what-is-k-anonymity.md', 'post'],
  ['/scripts/build-blog.mjs%00.txt', 'script'],
  ['/scripts/build-blog.mjs?raw=1', 'script'],
  ['/x/../../scripts/build-blog.mjs', 'script'],
];

// Requests that must keep working.
const allowed = [
  '/',
  '/breaches/',
  '/breaches/adobe',
  '/breaches/by-the-numbers/',
  '/breaches/stealer-logs/',
  '/styles.css',
  '/app.js',
  '/email.js',
  '/robots.txt',
  '/sitemap.xml',
  '/breaches/feed.xml',
  '/assets/favicon.svg',
  '/assets/og.jpg',
  '/assets/og/adobe.jpg',
  '/favicon.ico',
  '/blog/',
  '/blog/what-is-k-anonymity.html',
  '/api/',
];

let failures = 0;
const fail = (message) => {
  console.log(`FAIL ${message}`);
  failures += 1;
};

for (const [attack, target] of attacks) {
  const request = new Request(`https://breachbeam.com${attack}`);
  const control = serveFromDisk(new URL(request.url).pathname);

  if (control.status !== 200) {
    console.log(`skip ${attack} — the asset server does not resolve it either (${control.status})`);
    continue;
  }

  let response;
  try {
    response = await onRequest({ request, env: {}, next: async () => serveFromDisk(new URL(request.url).pathname) });
  } catch (error) {
    fail(`${attack} threw ${error.message}`);
    continue;
  }

  const body = await response.text();
  if (response.status === 200 && body.length && body === readFileSync(join(root, targets[target]), 'utf8')) {
    fail(`${attack} served ${targets[target]}`);
  } else if (response.status === 200) {
    fail(`${attack} returned 200 (expected the blocked-file 404)`);
  } else {
    console.log(`ok   ${attack} -> ${response.status}`);
  }
}

for (const path of allowed) {
  const request = new Request(`https://breachbeam.com${path}`);
  const response = await onRequest({ request, env: {}, next: async () => serveFromDisk(new URL(request.url).pathname) });
  if (response.status !== 200) fail(`${path} should stay public, got ${response.status}`);
}

console.log(`\n${attacks.length} attack paths, ${allowed.length} public paths, ${failures} failure(s)`);
process.exit(failures ? 1 : 0);
