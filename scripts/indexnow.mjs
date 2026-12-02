#!/usr/bin/env node
/**
 * Tell IndexNow which pages changed in the commit that was just pushed.
 *
 * Bing, Yandex and the search products built on them accept a single POST, and
 * no account is needed: the key is public, and its presence in <key>.txt at the
 * host root is the proof of ownership. On a domain this new, waiting for a
 * crawler to wander onto 80 URLs is the slow part.
 *
 * Run by .github/workflows/breaches.yml after the refresh is pushed. It never
 * fails the workflow — a search engine being unavailable is not a reason to
 * break the directory refresh.
 */

import { execFileSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const HOST = 'breachbeam.com';
const ENDPOINT = 'https://api.indexnow.org/indexnow';
const MAX_URLS = 100;

const keyFile = (await readdir(ROOT)).find((name) => /^[a-f0-9]{32}\.txt$/.test(name));
if (!keyFile) {
  console.log('indexnow: no key file at the project root, skipping');
  process.exit(0);
}
const key = keyFile.replace(/\.txt$/, '');

/** `--all` is for the first submission, and any time the whole site changes
    shape: it reads the sitemap instead of guessing from the commit. */
if (process.argv.includes('--all')) {
  const xml = await readFile(new URL('../sitemap.xml', import.meta.url), 'utf8');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  let accepted = 0;
  for (let i = 0; i < locs.length; i += MAX_URLS) {
    const urlList = locs.slice(i, i + MAX_URLS);
    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          host: HOST,
          key,
          keyLocation: `https://${HOST}/${keyFile}`,
          urlList,
        }),
      });
      accepted += response.ok || response.status === 202 ? urlList.length : 0;
      console.log(`indexnow: submitted ${urlList.length} URL(s), HTTP ${response.status}`);
    } catch (error) {
      console.log(`indexnow: batch failed (${error.message}); not fatal`);
    }
  }
  console.log(`indexnow: ${accepted} of ${locs.length} URL(s) accepted`);
  process.exit(0);
}

const changed = (() => {
  try {
    // `git show` lists the files in HEAD and, unlike a HEAD~1 diff, works in the
    // shallow single-commit checkout actions/checkout makes by default.
    return execFileSync('git', ['show', '--pretty=format:', '--name-only', 'HEAD'], {
      cwd: ROOT,
      encoding: 'utf8',
    })
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
})();

if (!changed.length) {
  console.log('indexnow: no changed files, skipping');
  process.exit(0);
}

const urls = new Set();
for (const file of changed) {
  if (!file.startsWith('breaches/') || !file.endsWith('.html')) continue;
  const rest = file.slice('breaches/'.length, -'.html'.length);
  if (rest === 'index') urls.add(`https://${HOST}/breaches/`);
  else if (rest.endsWith('/index')) urls.add(`https://${HOST}/breaches/${rest.slice(0, -'/index'.length)}/`);
  else urls.add(`https://${HOST}/breaches/${rest}`);
}

// The aggregates and the hub pages change whenever the catalogue does, even
// though their own files may not show up as modified.
if (changed.includes('data/breaches.json') || changed.includes('data/index.json')) {
  urls.add(`https://${HOST}/breaches/`);
  urls.add(`https://${HOST}/breaches/by-the-numbers/`);
  urls.add(`https://${HOST}/breaches/stealer-logs/`);
}

if (!urls.size) {
  console.log('indexnow: no page URLs changed, skipping');
  process.exit(0);
}

const urlList = [...urls].slice(0, MAX_URLS);
try {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      host: HOST,
      key,
      keyLocation: `https://${HOST}/${keyFile}`,
      urlList,
    }),
  });
  // 200 and 202 both mean accepted.
  console.log(`indexnow: submitted ${urlList.length} URL(s), HTTP ${response.status}`);
} catch (error) {
  console.log(`indexnow: submission failed (${error.message}); not fatal`);
}
