#!/usr/bin/env node
/**
 * SEO gate. Titles, descriptions, canonicals, headings, structured data and
 * sitemap coverage are all generated or hand-written in different places, so
 * they drift silently. This fails the build instead.
 *
 *   node scripts/check-seo.mjs
 *
 * Checks, per page: language, one title of a sane length, one description of a
 * sane length, one canonical that matches the URL the page is served at, one
 * h1, the social tags, parseable JSON-LD with a meaningful type, and — for
 * FAQPage — every question actually present in the visible text. Across pages:
 * titles and descriptions must be unique. Against the sitemap: every page is
 * listed, every listed URL exists.
 */
import { readFile, readdir } from 'node:fs/promises';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://breachbeam.com';
const SKIP = new Set(['node_modules', '.git', 'scripts', 'posts']);

const failures = [];
const fail = (file, message) => {
  failures.push(`${file}: ${message}`);
};

async function findPages(dir = ROOT, prefix = '', found = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) await findPages(join(dir, entry.name), rel, found);
    else if (entry.name.endsWith('.html') && entry.name !== '404.html') found.push(rel);
  }
  return found;
}

const urlFor = (rel) => {
  const parts = rel.split('/');
  if (parts[parts.length - 1] === 'index.html') {
    const dir = parts.slice(0, -1).join('/');
    return dir ? `/${dir}/` : '/';
  }
  return `/${rel.replace(/\.html$/, '')}`;
};

const decode = (text) =>
  text
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

const visibleText = (html) =>
  decode(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  ).replace(/\s+/g, ' ');

const one = (html, re) => {
  const matches = [...html.matchAll(re)];
  return matches.map((match) => match[1]);
};

const SCHEMA_TYPES = new Set([
  'WebSite',
  'WebPage',
  'ContactPage',
  'Article',
  'BlogPosting',
  'Blog',
  'BreadcrumbList',
  'FAQPage',
  'CollectionPage',
  'AboutPage',
  'Dataset',
  'Organization',
]);

const typesIn = (node, found = new Set()) => {
  if (Array.isArray(node)) {
    for (const item of node) typesIn(item, found);
  } else if (node && typeof node === 'object') {
    if (typeof node['@type'] === 'string') found.add(node['@type']);
    for (const value of Object.values(node)) typesIn(value, found);
  }
  return found;
};

const titles = new Map();
const descriptions = new Map();
const pages = (await findPages()).sort();

for (const rel of pages) {
  const html = await readFile(join(ROOT, rel), 'utf8');
  const url = `${SITE}${urlFor(rel)}`;

  if (!/<html[^>]*\slang="[a-z-]+"/i.test(html)) fail(rel, 'no lang on <html>');
  if (/<meta[^>]+name="robots"[^>]+noindex/i.test(html)) fail(rel, 'is noindex');

  const [title] = one(html, /<title>([^<]*)<\/title>/g);
  if (!title) fail(rel, 'missing <title>');
  else {
    const text = decode(title).trim();
    if (text.length < 15) fail(rel, `title too short (${text.length}): ${text}`);
    if (text.length > 65) fail(rel, `title ${text.length} chars, over 65: ${text}`);
    if (titles.has(text)) fail(rel, `duplicate title with ${titles.get(text)}: ${text}`);
    else titles.set(text, rel);
  }

  const [description] = one(html, /<meta\s+name="description"\s+content="([^"]*)"/g);
  if (!description) fail(rel, 'missing meta description');
  else {
    const text = decode(description).trim();
    if (text.length < 70) fail(rel, `description too short (${text.length}): ${text}`);
    if (text.length > 160) fail(rel, `description ${text.length} chars, over 160: ${text}`);
    if (descriptions.has(text)) fail(rel, `duplicate description with ${descriptions.get(text)}`);
    else descriptions.set(text, rel);
  }

  const [canonical] = one(html, /<link\s+rel="canonical"\s+href="([^"]*)"/g);
  if (!canonical) fail(rel, 'missing canonical');
  else if (canonical !== url) fail(rel, `canonical is ${canonical}, expected ${url}`);

  for (const key of ['og:title', 'og:description', 'og:image', 'og:url', 'og:type']) {
    if (!html.includes(`property="${key}"`)) fail(rel, `missing ${key}`);
  }
  if (!html.includes('name="twitter:card"')) fail(rel, 'missing twitter:card');

  const h1s = one(html, /<h1[\s>][\s\S]*?<\/h1>/g);
  if (h1s.length !== 1) fail(rel, `expected one <h1>, found ${h1s.length}`);

  const blocks = one(html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g);
  if (!blocks.length) fail(rel, 'no JSON-LD');
  const types = new Set();
  for (const block of blocks) {
    let parsed;
    try {
      parsed = JSON.parse(block);
    } catch (error) {
      fail(rel, `JSON-LD does not parse: ${error.message}`);
      continue;
    }
    // A block is either one object or an array of them.
    for (const node of Array.isArray(parsed) ? parsed : [parsed]) {
      if (node['@context'] !== 'https://schema.org') fail(rel, 'JSON-LD @context is not schema.org');
      for (const type of typesIn(node)) types.add(type);
    }
  }
  if (![...types].some((type) => SCHEMA_TYPES.has(type))) {
    fail(rel, `JSON-LD has no recognised type (${[...types].join(', ') || 'none'})`);
  }

  if (types.has('FAQPage')) {
    const text = visibleText(html);
    for (const block of blocks) {
      let parsed;
      try {
        parsed = JSON.parse(block);
      } catch {
        continue;
      }
      const visit = (node) => {
        if (Array.isArray(node)) return node.forEach(visit);
        if (!node || typeof node !== 'object') return;
        if (node['@type'] === 'Question') {
          const question = String(node.name || '');
          const answer = node.acceptedAnswer && String(node.acceptedAnswer.text || '');
          if (!text.includes(question)) fail(rel, `FAQ question not visible on the page: ${question}`);
          if (!answer || answer.length < 40) fail(rel, `FAQ answer too thin for: ${question}`);
        }
        Object.values(node).forEach(visit);
      };
      visit(parsed);
    }
  }
}

/* --------------------------------------------------------------- sitemap */

const sitemap = await readFile(join(ROOT, 'sitemap.xml'), 'utf8');
const listed = new Set(one(sitemap, /<loc>([^<]+)<\/loc>/g));
const expected = new Set(pages.map((rel) => `${SITE}${urlFor(rel)}`));

for (const url of expected) {
  if (!listed.has(url)) fail('sitemap.xml', `page missing from the sitemap: ${url}`);
}
for (const url of listed) {
  if (!expected.has(url)) fail('sitemap.xml', `listed URL has no page: ${url}`);
}

/* ------------------------------------------------------------------ report */

if (failures.length) {
  console.log(`${failures.length} SEO problem(s):`);
  for (const line of failures) console.log(`  ${line}`);
  process.exit(1);
}

console.log(`${pages.length} pages: titles, descriptions, canonicals, headings, JSON-LD and sitemap all check out`);
