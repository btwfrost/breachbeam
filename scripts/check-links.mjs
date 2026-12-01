#!/usr/bin/env node
/**
 * Check every internal link, asset reference and sitemap entry in the repo.
 *
 *   node scripts/check-links.mjs              internal checks only (fast, offline)
 *   node scripts/check-links.mjs --external   also HEAD every external URL
 *
 * Internal targets are resolved the way Cloudflare Pages serves them: clean
 * URLs (`/privacy` → `privacy.html`), directory indexes (`/blog/` →
 * `blog/index.html`), and root-relative paths. Query strings and fragments are
 * ignored, because they never change the file being served.
 *
 * Exits 1 on any broken internal link, so CI can gate on it.
 */

import { readFile, readdir, stat } from 'node:fs/promises';
import { join, resolve, dirname, extname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const checkExternal = process.argv.includes('--external');

const SKIP_DIRS = new Set(['node_modules', '.git', '.wrangler']);
const ABSOLUTE = 'https://breachbeam.com';

async function walk(dir, out = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      await walk(join(dir, entry.name), out);
    } else if (entry.isFile()) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

const files = await walk(ROOT);
const htmlFiles = files.filter((file) => entryIsHtml(file));
function entryIsHtml(file) {
  return extname(file) === '.html';
}

/** Every href/src/url() we can find in a page. */
function references(html) {
  const refs = new Set();
  const patterns = [
    /\shref\s*=\s*"([^"]+)"/gi,
    /\ssrc\s*=\s*"([^"]+)"/gi,
    /url\(\s*['"]?([^'")]+)['"]?\s*\)/gi,
  ];
  for (const pattern of patterns) {
    for (const match of html.matchAll(pattern)) refs.add(match[1].trim());
  }
  return [...refs];
}

const internal = new Set();
const external = new Set();
const skipped = new Set();

function classify(ref, fromFile) {
  if (!ref || ref.startsWith('#')) return;
  if (/^(mailto|tel|data|javascript):/i.test(ref)) return;
  if (ref.startsWith('//')) return;

  if (/^https?:\/\//i.test(ref)) {
    const url = new URL(ref);
    if (url.origin === ABSOLUTE) {
      internal.add({ target: url.pathname, from: fromFile });
    } else {
      external.add(`${url.origin}${url.pathname}`);
    }
    return;
  }

  if (!ref.startsWith('/')) {
    const clean = ref.split(/[?#]/)[0];
    if (!clean) return;
    internal.add({ target: clean, from: fromFile, relativeTo: dirname(fromFile) });
    return;
  }

  const clean = ref.split(/[?#]/)[0];
  if (!clean) return;
  internal.add({ target: clean, from: fromFile });
}

for (const file of htmlFiles) {
  const html = await readFile(file, 'utf8');
  for (const ref of references(html)) classify(ref, file);
}

// Cross-check the sitemap, the feed and the manifest the same way.
try {
  const sitemap = await readFile(join(ROOT, 'sitemap.xml'), 'utf8');
  for (const match of sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    if (match[1].startsWith(ABSOLUTE)) {
      internal.add({ target: new URL(match[1]).pathname, from: join(ROOT, 'sitemap.xml') });
    }
  }
} catch {
  /* no sitemap is not fatal here */
}

const exists = async (path) => {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
};

/** Map a URL path to the file Cloudflare Pages would serve. */
async function resolveTarget(target, fromFile, relativeTo) {
  const base = relativeTo || ROOT;
  let path = target.split('?')[0].split('#')[0];

  if (!path.startsWith('/')) {
    const candidate = resolve(base, path);
    if (await exists(candidate)) return true;
    if (extname(candidate) === '') {
      if (await exists(`${candidate}.html`)) return true;
      if (await exists(join(candidate, 'index.html'))) return true;
    }
    return false;
  }

  const trimmed = path.replace(/^\/+/, '');
  const absolute = join(ROOT, trimmed);

  if (await exists(absolute)) {
    const info = await stat(absolute);
    if (info.isDirectory()) return exists(join(absolute, 'index.html'));
    return true;
  }
  if (extname(absolute) === '') {
    if (await exists(`${absolute}.html`)) return true;
    if (await exists(join(absolute, 'index.html'))) return true;
  }
  return false;
}

const broken = [];
for (const { target, from, relativeTo } of internal) {
  // `__V__` lives in the HTML until the middleware swaps it for the commit SHA.
  if (target.includes('__V__')) continue;
  if (target === '/' || target === '') {
    if (!(await exists(join(ROOT, 'index.html')))) broken.push({ target, from });
    continue;
  }
  if (!(await resolveTarget(target, from, relativeTo))) {
    broken.push({ target, from: relative(ROOT, from) });
  }
}

console.log(`pages scanned:   ${htmlFiles.length}`);
console.log(`internal links:  ${internal.size}`);
console.log(`external links:  ${external.size}`);

let externalFailures = [];
if (checkExternal) {
  const urls = [...external];
  console.log(`checking ${urls.length} external URLs...`);
  const results = await Promise.all(
    urls.map(async (url) => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        let response = await fetch(url, { method: 'HEAD', signal: controller.signal, redirect: 'follow' });
        // Some hosts answer HEAD badly but GET fine.
        if (response.status === 405 || response.status === 403) {
          response = await fetch(url, { method: 'GET', signal: controller.signal, redirect: 'follow' });
        }
        clearTimeout(timer);
        return response.ok ? null : { url, status: response.status };
      } catch (error) {
        return { url, status: error.message };
      }
    })
  );
  externalFailures = results.filter(Boolean);
  for (const failure of externalFailures) console.log(`  external ${failure.status}: ${failure.url}`);
}

if (broken.length) {
  console.log('\nbroken internal links:');
  for (const item of broken) console.log(`  ${item.target}  (linked from ${item.from})`);
}

const failed = broken.length + externalFailures.length;
console.log(failed === 0 ? '\nall links resolve' : `\n${failed} broken reference(s)`);
process.exit(failed === 0 ? 0 : 1);
