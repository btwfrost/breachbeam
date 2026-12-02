#!/usr/bin/env node
/**
 * Tell IndexNow which pages changed, so Bing, Yandex and the search products
 * built on them hear about it without waiting for a crawl.
 *
 * Bing and Yandex accept a single POST and no account is needed: the key is
 * public, and its presence in <key>.txt at the host root is the proof of
 * ownership. On a domain this new, waiting for a crawler to wander onto 80 URLs
 * is the slow part.
 *
 *   node scripts/indexnow.mjs                 # pages touched by HEAD
 *   node scripts/indexnow.mjs --from=<sha>    # pages changed since <sha>
 *   node scripts/indexnow.mjs --all           # every URL in sitemap.xml
 *   node scripts/indexnow.mjs --dry           # print the URLs, send nothing
 *
 * `.github/workflows/indexnow.yml` runs the `--from` form on every push to
 * main, which is what makes this automatic. The daily catalogue refresh calls
 * the default form after it commits. A submission is never fatal: a search
 * engine being unavailable is not a reason to break a build.
 */

import { execFileSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const HOST = 'breachbeam.com';
const ENDPOINT = 'https://api.indexnow.org/indexnow';
const MAX_URLS = 100;

const ALL = process.argv.includes('--all');
const DRY = process.argv.includes('--dry');
const fromArg = process.argv.find((arg) => arg.startsWith('--from='));
const from = fromArg ? fromArg.slice('--from='.length) : '';

/** A change to any of these rewrites every page, so every URL is submitted. */
const GLOBAL_FILES = ['styles.css', 'nav.js', 'scripts/build-blog.mjs', '_headers'];

const keyFile = (await readdir(ROOT)).find((name) => /^[a-f0-9]{32}\.txt$/.test(name));
if (!keyFile) {
  console.log('indexnow: no key file at the project root, skipping');
  process.exit(0);
}
const key = keyFile.replace(/\.txt$/, '');

/** The public page a repository file produces, or null if it produces none. */
function pageFor(file) {
  if (file === 'index.html') return '/';
  if (file === '404.html') return null;
  const root = file.match(/^([a-z0-9-]+)\.html$/);
  if (root) return `/${root[1]}`;
  if (file === 'blog/index.html') return '/blog/';
  if (file === 'breaches/index.html') return '/breaches/';
  const post = file.match(/^blog\/posts\/([a-z0-9-]+)\.md$/);
  if (post) return `/blog/${post[1]}`;
  const blog = file.match(/^blog\/([a-z0-9-]+)\.html$/);
  if (blog) return `/blog/${blog[1]}`;
  const hub = file.match(/^breaches\/([a-z0-9-]+)\/index\.html$/);
  if (hub) return `/breaches/${hub[1]}/`;
  const record = file.match(/^breaches\/([a-z0-9-]+)\.html$/);
  if (record) return `/breaches/${record[1]}`;
  return null;
}

function gitFiles(args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' })
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  } catch {
    return null;
  }
}

async function sitemapUrls() {
  const xml = await readFile(new URL('../sitemap.xml', import.meta.url), 'utf8');
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
}

/** URLs implied by a list of changed files, or null when everything changed. */
function urlsFor(changed) {
  if (!changed.length) return [];
  if (changed.some((file) => GLOBAL_FILES.includes(file))) return null;

  const pages = new Set();
  for (const file of changed) {
    const page = pageFor(file);
    if (page) pages.add(`https://${HOST}${page}`);
  }
  // The aggregates and the hub pages change whenever the catalogue does, even
  // though their own files may not show up as modified.
  if (changed.includes('data/breaches.json') || changed.includes('data/index.json')) {
    for (const path of ['/breaches/', '/breaches/by-the-numbers/', '/breaches/stealer-logs/']) {
      pages.add(`https://${HOST}${path}`);
    }
  }
  return [...pages];
}

async function submit(urlList) {
  if (!urlList.length) {
    console.log('indexnow: no page URLs changed, skipping');
    return 0;
  }
  if (DRY) {
    console.log(`indexnow: would submit ${urlList.length} URL(s):`);
    for (const url of urlList) console.log(`  ${url}`);
    return urlList.length;
  }
  let accepted = 0;
  for (let i = 0; i < urlList.length; i += MAX_URLS) {
    const batch = urlList.slice(i, i + MAX_URLS);
    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          host: HOST,
          key,
          keyLocation: `https://${HOST}/${keyFile}`,
          urlList: batch,
        }),
      });
      // 200 and 202 both mean accepted.
      const ok = response.ok || response.status === 202;
      if (ok) accepted += batch.length;
      console.log(`indexnow: submitted ${batch.length} URL(s), HTTP ${response.status}`);
    } catch (error) {
      console.log(`indexnow: batch failed (${error.message}); not fatal`);
    }
  }
  return accepted;
}

/* --all, or a `--from` whose commit is not in this checkout (a force push or a
   shallow clone): the safe answer is the whole sitemap. */
if (ALL) {
  const urls = await sitemapUrls();
  const accepted = await submit(urls);
  console.log(`indexnow: ${accepted} of ${urls.length} URL(s) accepted`);
  process.exit(0);
}

if (from) {
  const changed = gitFiles(['diff', '--name-only', `${from}..HEAD`]);
  if (!changed) {
    console.log(`indexnow: ${from.slice(0, 7)} is not in this checkout, submitting the sitemap`);
    const urls = await sitemapUrls();
    const accepted = await submit(urls);
    console.log(`indexnow: ${accepted} of ${urls.length} URL(s) accepted`);
    process.exit(0);
  }
  const urls = urlsFor(changed);
  const list = urls || (await sitemapUrls());
  const accepted = await submit(list);
  console.log(`indexnow: ${accepted} of ${list.length} URL(s) accepted`);
  process.exit(0);
}

/* No arguments: the pages in HEAD, for the workflow that commits the catalogue. */
const changed = gitFiles(['show', '--pretty=format:', '--name-only', 'HEAD']) || [];
const urls = urlsFor(changed);
const list = urls || (await sitemapUrls());
const accepted = await submit(list);
console.log(`indexnow: ${accepted} of ${list.length} URL(s) accepted`);
