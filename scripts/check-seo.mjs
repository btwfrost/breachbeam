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
// `extension` is the Firefox add-on: its popup is not a page of the site, has no
// canonical URL of its own, and is checked by web-ext lint instead.
const SKIP = new Set(['node_modules', '.git', 'scripts', 'posts', 'extension', 'dist']);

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

/** The local file behind a site-relative or absolute URL. */
const fileFor = (href) => join(ROOT, decodeURIComponent(href.replace(SITE, '').split('?')[0]));

function pngSize(buffer) {
  if (buffer.length < 24 || buffer.toString('ascii', 1, 4) !== 'PNG') return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

// The same icon is referenced by every page; read each file once.
const fileCache = new Map();
function readLocal(href) {
  const file = fileFor(href);
  if (!fileCache.has(file)) fileCache.set(file, readFile(file).catch(() => null));
  return fileCache.get(file);
}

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
  if (!/<meta[^>]+name="robots"[^>]+max-image-preview:large/.test(html)) {
    fail(rel, 'robots meta does not allow max-image-preview:large');
  }

  // Google Search does not list SVG among the favicon formats it supports, and
  // it reads the icon from the home page: a square raster icon of at least 48x48
  // must be declared, every declared file must exist, and every size must match
  // the file. An SVG-only favicon silently leaves the result with no icon.
  const iconTags = [...html.matchAll(/<link[^>]*rel="(?:icon|apple-touch-icon)"[^>]*>/g)].map((match) => match[0]);
  const pngIcons = iconTags
    .filter((tag) => /type="image\/png"/.test(tag))
    .map((tag) => ({
      href: (tag.match(/href="([^"]+)"/) || [])[1],
      sizes: (tag.match(/sizes="([^"]+)"/) || [])[1] || '',
    }));
  if (!pngIcons.length) fail(rel, 'no PNG favicon (Google does not support SVG favicons)');

  let largest = 0;
  for (const icon of pngIcons) {
    const declared = Number((icon.sizes.match(/^(\d+)x(\d+)$/) || [])[1] || 0);
    if (!declared) {
      fail(rel, `favicon sizes unreadable: ${icon.sizes}`);
      continue;
    }
    largest = Math.max(largest, declared);
    const buffer = await readLocal(icon.href);
    if (!buffer) {
      fail(rel, `favicon file missing: ${icon.href}`);
      continue;
    }
    const size = pngSize(buffer);
    if (!size) fail(rel, `favicon is not a PNG: ${icon.href}`);
    else if (size.width !== declared || size.height !== declared) {
      fail(rel, `favicon ${icon.href} is ${size.width}x${size.height}, declared ${icon.sizes}`);
    }
  }
  if (largest < 48) fail(rel, 'largest PNG favicon is smaller than 48x48');

  const apple = iconTags.find((tag) => /rel="apple-touch-icon"/.test(tag));
  if (!apple) fail(rel, 'no apple-touch-icon');
  else {
    const [href] = one(apple, /href="([^"]+)"/g);
    const buffer = href ? await readLocal(href) : null;
    if (!buffer) fail(rel, `apple-touch-icon missing: ${href}`);
    else if (pngSize(buffer)?.width !== 180) fail(rel, 'apple-touch-icon is not 180x180');
  }

  const [ogImage] = one(html, /<meta property="og:image" content="([^"]+)"/g);
  if (ogImage && (ogImage.startsWith('/') || ogImage.startsWith(SITE))) {
    const file = await readLocal(ogImage);
    if (!file) fail(rel, `og:image file missing: ${ogImage}`);
    else {
      // A card renamed to .jpg but declared as PNG (or the reverse) is ignored
      // by some scrapers, so the declared type has to match the bytes.
      const [ogType] = one(html, /<meta property="og:image:type" content="([^"]+)"/g);
      const isPng = file.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      const isJpeg = file[0] === 0xff && file[1] === 0xd8;
      if (ogType === 'image/png' && !isPng) fail(rel, `og:image declares PNG but ${ogImage} is not`);
      if (ogType === 'image/jpeg' && !isJpeg) fail(rel, `og:image declares JPEG but ${ogImage} is not`);
    }
  }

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

/* ---------------------------------------------------------------- assets */

const icoFile = await readFile(join(ROOT, 'favicon.ico')).catch(() => null);
if (!icoFile) fail('favicon.ico', 'missing at the site root');
else if (icoFile.length < 6 || icoFile.readUInt16LE(2) !== 1 || icoFile.readUInt16LE(4) < 1) {
  fail('favicon.ico', 'not an ICO with at least one image');
}

const manifest = JSON.parse(await readFile(join(ROOT, 'site.webmanifest'), 'utf8'));
const manifestSizes = new Set();
for (const icon of manifest.icons || []) {
  const buffer = await readLocal(icon.src);
  if (!buffer) {
    fail('site.webmanifest', `icon missing: ${icon.src}`);
    continue;
  }
  if (icon.type !== 'image/png') continue;
  const size = pngSize(buffer);
  const declared = Number(String(icon.sizes || '').split('x')[0]);
  if (!size || !declared) fail('site.webmanifest', `unreadable PNG icon: ${icon.src}`);
  else if (size.width !== declared || size.height !== declared) {
    fail('site.webmanifest', `${icon.src} is ${size.width}x${size.height}, declared ${icon.sizes}`);
  } else manifestSizes.add(declared);
}
for (const size of [192, 512]) {
  if (!manifestSizes.has(size)) fail('site.webmanifest', `no ${size}x${size} PNG icon`);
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
