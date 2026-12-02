#!/usr/bin/env node
/**
 * Static blog generator — no dependencies, no build step at deploy time.
 *
 * Write a post in blog/posts/<slug>.md with a small front-matter block, run
 * `node scripts/build-blog.mjs`, commit. The script produces:
 *
 *   blog/<slug>.html   one article page, with Article + Breadcrumb JSON-LD
 *   blog/index.html    the index, newest first
 *   feed.xml           RSS 2.0
 *   sitemap.xml        every public URL, including the static pages
 *
 * Markdown subset: ##, ###, paragraphs, - lists, > quotes, **bold**, *italic*,
 * `code` and [links](https://example.com). Anything else is treated as text.
 */

import { readFile, writeFile, readdir, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const POSTS = join(ROOT, 'blog', 'posts');
const BREACHES_FILE = join(ROOT, 'data', 'breaches.json');
const SITE = 'https://breachbeam.com';
const SITE_NAME = 'Breachbeam';
const TAGLINE = 'shine a light on leaked passwords';

/* ------------------------------------------------------------------ *
 * Shared chrome
 * ------------------------------------------------------------------ */

const NAV = `    <header class="nav">
      <div class="nav__inner">
        <a class="brand" href="/" aria-label="Breachbeam home">
          <svg class="brand__mark" viewBox="0 0 48 48" aria-hidden="true">
            <path d="M24 4.5 39.5 10.6v12.7c0 10.3-6.4 17.6-15.5 20.2C14.9 40.9 8.5 33.6 8.5 23.3V10.6L24 4.5Z" fill="none" stroke="#b6f24a" stroke-width="2.6" stroke-linejoin="round" />
            <path d="M24 14.6a4.7 4.7 0 0 1 1.9 8.98L27.1 33.4h-6.2l1.2-9.82A4.7 4.7 0 0 1 24 14.6Z" fill="#b6f24a" />
          </svg>
          <span class="brand__word">Breachbeam</span>
        </a>

        <nav class="nav__links" id="nav-links" aria-label="Sections">
          <a href="/#how">How it works</a>
          <a href="/password-generator">Generator</a>
          <a href="/blog/">Blog</a>
          <a href="/breaches">Breaches</a>
          <a href="/security">Security</a>
          <a href="/contact">Contact</a>
        </nav>

        <button class="nav__toggle" type="button" aria-expanded="false" aria-controls="nav-links" aria-label="Open menu"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
        <div class="nav__right">
          <span class="seal"><span class="seal__dot" aria-hidden="true"></span> local-only</span>
          <a class="btn btn--primary btn--sm" href="/#scan">Scan a list</a>
        </div>
      </div>
    </header>`;

const FOOTER = `    <footer class="footer">
      <div class="wrap footer__inner">
        <div class="footer__brand">
          <svg class="brand__mark" viewBox="0 0 48 48" aria-hidden="true">
            <path d="M24 4.5 39.5 10.6v12.7c0 10.3-6.4 17.6-15.5 20.2C14.9 40.9 8.5 33.6 8.5 23.3V10.6L24 4.5Z" fill="none" stroke="#b6f24a" stroke-width="2.6" stroke-linejoin="round" />
            <path d="M24 14.6a4.7 4.7 0 0 1 1.9 8.98L27.1 33.4h-6.2l1.2-9.82A4.7 4.7 0 0 1 24 14.6Z" fill="#b6f24a" />
          </svg>
          <div>
            <p class="footer__word">Breachbeam</p>
            <p class="micro">breachbeam.com · ${TAGLINE}</p>
          </div>
        </div>
        <nav class="footer__nav" aria-label="Site">
          <a href="/password-generator">Generator</a>
          <a href="/firefox">Add-on</a>
          <a href="/vault-audit">Vault audit</a>
          <a href="/blog/">Blog</a>
          <a href="/api/">API</a>
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
          <a href="/security">Security</a>
          <a href="/contact">Contact</a>
          <a href="https://github.com/btwfrost/breachbeam" target="_blank" rel="noreferrer noopener">Source · MIT</a>
        </nav>
        <p class="footer__note">
          Breach data by <a href="https://haveibeenpwned.com/Passwords" target="_blank" rel="noreferrer noopener">Pwned Passwords</a>.
          Independent project, not affiliated with Have I Been Pwned. No passwords stored, ever.
          <span class="footer__legal">© 2026 Breachbeam · <a href="/terms">Terms</a> · <a href="/privacy">Privacy</a></span>
        </p>
      </div>
    </footer>`;

/** Attribute-safe: titles and descriptions are prose and contain quotes. */
const attr = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Never let a `</script>` inside JSON-LD close the tag. */
const jsonScript = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

const HEAD = ({
  title,
  description,
  canonical,
  type = 'website',
  extra = '',
  json,
  image = `${SITE}/assets/og.jpg`,
  imageAlt = 'Breachbeam — which of your passwords are already in the wild',
  imageType = 'image/jpeg',
}) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${attr(title)}</title>
    <meta name="description" content="${attr(description)}">
    <meta name="theme-color" content="#08090b">
    <link rel="canonical" href="${canonical}">
    <meta property="og:site_name" content="${SITE_NAME}">
    <meta property="og:title" content="${attr(title)}">
    <meta property="og:description" content="${attr(description)}">
    <meta property="og:type" content="${type}">
    <meta property="og:url" content="${canonical}">
    <meta name="robots" content="index,follow,max-image-preview:large">
    <meta property="og:image" content="${image}">
    <meta property="og:image:type" content="${imageType}">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:image:alt" content="${attr(imageAlt)}">
    <meta property="og:locale" content="en_US">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:image" content="${image}">
    <meta name="twitter:image:alt" content="${attr(imageAlt)}">
    <link rel="alternate" type="application/rss+xml" title="${SITE_NAME}" href="/feed.xml">
    <link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
    <link rel="icon" type="image/png" sizes="48x48" href="/assets/icon-48.png">
    <link rel="icon" type="image/png" sizes="96x96" href="/assets/icon-96.png">
    <link rel="icon" type="image/png" sizes="144x144" href="/assets/icon-144.png">
    <link rel="icon" type="image/png" sizes="192x192" href="/assets/icon-192.png">
    <link rel="icon" type="image/svg+xml" href="/assets/favicon.svg">
    <link rel="apple-touch-icon" sizes="180x180" href="/assets/apple-touch-icon.png">
    <link rel="mask-icon" href="/assets/favicon.svg" color="#b6f24a">
    <link rel="manifest" href="/site.webmanifest">
    <link rel="stylesheet" href="/styles.css?v=__V__">
    <!-- Cloudflare Web Analytics: cookieless, aggregate-only, served by Cloudflare. -->
    <script type="module" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "75f9a82a0b6142ba8317570473954ee0"}'></script>${extra}
    <script type="application/ld+json">${jsonScript(json)}</script>
  </head>`;

/* ------------------------------------------------------------------ *
 * Markdown
 * ------------------------------------------------------------------ */

const escapeHtml = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function inline(text) {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*]+)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
}

const slugify = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

function renderMarkdown(source) {
  const blocks = source.trim().split(/\n{2,}/);
  const out = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((line) => line.trimEnd());
    const first = lines[0];

    if (first.startsWith('### ')) {
      out.push(`<h3 id="${slugify(first.slice(4))}">${inline(first.slice(4))}</h3>`);
      continue;
    }
    if (first.startsWith('## ')) {
      const text = first.slice(3);
      out.push(`<h2 id="${slugify(text)}">${inline(text)}</h2>`);
      continue;
    }
    if (first.startsWith('> ')) {
      const text = lines.map((line) => line.replace(/^> ?/, '')).join(' ');
      out.push(`<blockquote><p>${inline(text)}</p></blockquote>`);
      continue;
    }
    if (first.startsWith('```')) {
      const inner = lines.slice(1).filter((line) => !line.trim().startsWith('```'));
      out.push(`<pre><code>${escapeHtml(inner.join('\n'))}</code></pre>`);
      continue;
    }
    if (first.startsWith('- ')) {
      const items = lines
        .filter((line) => line.startsWith('- '))
        .map((line) => `<li>${inline(line.slice(2))}</li>`);
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }
    if (/^\d+\.\s/.test(first)) {
      const items = lines
        .filter((line) => /^\d+\.\s/.test(line))
        .map((line) => `<li>${inline(line.replace(/^\d+\.\s+/, ''))}</li>`);
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }
    out.push(`<p>${inline(lines.join(' '))}</p>`);
  }
  return out.join('\n          ');
}

/* ------------------------------------------------------------------ *
 * Front matter
 * ------------------------------------------------------------------ */

function parsePost(file, raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) throw new Error(`${file}: missing front matter`);
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const at = line.indexOf(':');
    if (at < 1) continue;
    meta[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  const slug = file.replace(/\.md$/, '');
  for (const key of ['title', 'description', 'date']) {
    if (!meta[key]) throw new Error(`${file}: front matter is missing "${key}"`);
  }
  const body = match[2];
  const words = body.split(/\s+/).filter(Boolean).length;
  if (meta.description.length > 165) {
    console.warn(`  ! ${file}: description is ${meta.description.length} chars (aim for 120–160)`);
  }
  const seo = meta.seoTitle || meta.title;
  if (seo.length > 61) {
    console.warn(`  ! ${file}: SEO title is ${seo.length} chars (aim for under 60)`);
  }
  return {
    slug,
    title: meta.title,
    seoTitle: meta.seoTitle || '',
    description: meta.description,
    date: meta.date,
    tag: meta.tag || 'Guide',
    body,
    minutes: Math.max(2, Math.round(words / 220)),
    words,
  };
}

const displayDate = (iso) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

/* ------------------------------------------------------------------ *
 * Pages
 * ------------------------------------------------------------------ */

function articlePage(post, all) {
  const canonical = `${SITE}/blog/${post.slug}`;
  const related = all.filter((p) => p.slug !== post.slug).slice(0, 3);
  const json = [
    {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: post.title,
      description: post.description,
      datePublished: post.date,
      dateModified: post.date,
      author: { '@type': 'Organization', name: SITE_NAME, url: `${SITE}/` },
      publisher: {
        '@type': 'Organization',
        name: SITE_NAME,
        url: `${SITE}/`,
        logo: { '@type': 'ImageObject', url: `${SITE}/assets/logo.svg` },
      },
      mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
      isPartOf: { '@type': 'Blog', name: 'Breachbeam notes', url: `${SITE}/blog/` },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE}/` },
        { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE}/blog/` },
        { '@type': 'ListItem', position: 3, name: post.title, item: canonical },
      ],
    },
  ];

  // Google truncates around 60 characters: an optional `seoTitle` keeps the
  // headline on the page intact while the tab title stays short.
  const base = post.seoTitle || post.title;
  const fullTitle = `${base} — ${SITE_NAME}`;
  const pageTitle = fullTitle.length <= 61 ? fullTitle : base;

  return `${HEAD({
    title: pageTitle,
    description: post.description,
    canonical,
    type: 'article',
    extra: `\n    <meta property="article:published_time" content="${post.date}">`,
    json,
  })}
  <body>
    <a class="skip" href="#main">Skip to the article</a>

${NAV}

    <main class="article" id="main">
      <div class="wrap wrap--narrow">
        <nav class="crumbs" aria-label="Breadcrumb">
          <a href="/">Home</a><span aria-hidden="true">/</span><a href="/blog/">Blog</a><span aria-hidden="true">/</span><span aria-current="page">${post.title}</span>
        </nav>

        <p class="article__tag">${post.tag}</p>
        <h1 class="article__title">${post.title}</h1>
        <p class="article__meta">
          <time datetime="${post.date}">${displayDate(post.date)}</time>
          <span aria-hidden="true">·</span> ${post.minutes} min read
          <span aria-hidden="true">·</span> Breachbeam
        </p>

        <div class="prose article__body">
          ${renderMarkdown(post.body)}
        </div>

        <aside class="callout callout--cta">
          <p class="callout__label">Try it</p>
          <p>Paste a list into the scanner and it tells you which passwords are already public — hashed in your browser, never uploaded.</p>
          <p class="callout__actions">
            <a class="btn btn--primary" href="/#scan">Scan a password list</a>
            <a class="btn btn--ghost" href="/password-generator">Generate a strong password</a>
          </p>
        </aside>

        <section class="related" aria-labelledby="related-title">
          <h2 class="related__title" id="related-title">Keep reading</h2>
          <ul class="related__list">
${related
  .map(
    (item) => `            <li><a href="/blog/${item.slug}">${item.title}</a><span class="related__date">${displayDate(item.date)}</span></li>`
  )
  .join('\n')}
          </ul>
        </section>
      </div>
    </main>

${FOOTER}

    <script src="/nav.js?v=__V__" defer></script>
  </body>
</html>
`;
}

function indexPage(posts) {
  const canonical = `${SITE}/blog/`;
  const json = {
    '@context': 'https://schema.org',
    '@type': 'Blog',
    name: 'Breachbeam notes',
    description: 'Practical writing about password hygiene, breach data and staying out of credential-stuffing lists.',
    url: canonical,
    publisher: { '@type': 'Organization', name: SITE_NAME, url: `${SITE}/` },
    blogPost: posts.map((post) => ({
      '@type': 'BlogPosting',
      headline: post.title,
      description: post.description,
      datePublished: post.date,
      url: `${SITE}/blog/${post.slug}`,
    })),
  };

  return `${HEAD({
    title: `Notes on passwords and breaches — ${SITE_NAME}`,
    description:
      'Short, practical writing about password hygiene, leaked-password data and what to do after a breach. No scare tactics, no affiliate links.',
    canonical,
    json,
  })}
  <body>
    <a class="skip" href="#main">Skip to the posts</a>

${NAV}

    <main id="main">
      <div class="wrap">
        <header class="page-head">
          <p class="eyebrow">Notes</p>
          <h1 class="page-head__title">Passwords, breaches, and what actually helps</h1>
          <p class="page-head__lede">
            Short pieces about password hygiene and leaked-password data, written from the same
            position as the scanner: your password should never be something a server has to see.
          </p>
        </header>

        <ul class="posts">
${posts
  .map(
    (post) => `          <li class="post-card">
            <a class="post-card__link" href="/blog/${post.slug}">
              <p class="post-card__meta"><span class="post-card__tag">${post.tag}</span><time datetime="${post.date}">${displayDate(post.date)}</time><span>${post.minutes} min</span></p>
              <h2 class="post-card__title">${post.title}</h2>
              <p class="post-card__desc">${post.description}</p>
              <span class="post-card__more">Read<span aria-hidden="true"> →</span></span>
            </a>
          </li>`
  )
  .join('\n')}
        </ul>

        <p class="posts__feed">Prefer a feed reader? <a href="/feed.xml">RSS</a>.</p>
      </div>
    </main>

${FOOTER}

    <script src="/nav.js?v=__V__" defer></script>
  </body>
</html>
`;
}

/* ------------------------------------------------------------------ *
 * Feed and sitemap
 * ------------------------------------------------------------------ */

const rfc822 = (iso) => new Date(`${iso}T09:00:00Z`).toUTCString();

function feed(posts) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Breachbeam notes</title>
    <link>${SITE}/blog/</link>
    <description>Practical writing about password hygiene, breach data and credential stuffing.</description>
    <language>en</language>
    <lastBuildDate>${rfc822(posts[0]?.date || '2026-12-01')}</lastBuildDate>
    <atom:link href="${SITE}/feed.xml" rel="self" type="application/rss+xml" />
${posts
  .map(
    (post) => `    <item>
      <title>${escapeHtml(post.title)}</title>
      <link>${SITE}/blog/${post.slug}</link>
      <guid isPermaLink="true">${SITE}/blog/${post.slug}</guid>
      <pubDate>${rfc822(post.date)}</pubDate>
      <category>${escapeHtml(post.tag)}</category>
      <description>${escapeHtml(post.description)}</description>
    </item>`
  )
  .join('\n')}
  </channel>
</rss>
`;
}

const STATIC_PAGES = [
  { path: '/', priority: '1.0', changefreq: 'weekly' },
  { path: '/password-generator', priority: '0.9', changefreq: 'monthly' },
  { path: '/firefox', priority: '0.8', changefreq: 'monthly' },
  { path: '/vault-audit', priority: '0.7', changefreq: 'monthly' },
  { path: '/blog/', priority: '0.8', changefreq: 'weekly' },
  { path: '/api/', priority: '0.7', changefreq: 'monthly' },
  { path: '/security', priority: '0.7', changefreq: 'monthly' },
  { path: '/contact', priority: '0.6', changefreq: 'yearly' },
  { path: '/privacy', priority: '0.5', changefreq: 'yearly' },
  { path: '/terms', priority: '0.5', changefreq: 'yearly' },
];

function sitemap(posts, breaches = [], extras = [], lastmod = '') {
  // The catalogue's own date, not today's: a build that stamps the clock makes
  // CI's "generated files are up to date" check fail for any push that crosses
  // midnight UTC, and gives every URL a lastmod that moves without changing.
  const today = lastmod || new Date().toISOString().slice(0, 10);
  const directory = breaches.length
    ? [`  <url>
    <loc>${SITE}/breaches/</loc>
    <lastmod>${today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.9</priority>
  </url>`]
    : [];
  const urls = [
    ...STATIC_PAGES.map(
      (page) => `  <url>
    <loc>${SITE}${page.path}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${page.changefreq}</changefreq>
    <priority>${page.priority}</priority>
  </url>`
    ),
    ...posts.map(
      (post) => `  <url>
    <loc>${SITE}/blog/${post.slug}</loc>
          <lastmod>${post.date}</lastmod>
      <changefreq>yearly</changefreq>
      <priority>0.6</priority>
    </url>`
    ),
    ...directory,
    ...extras.map(
      (extra) => `  <url>
    <loc>${SITE}${extra.path}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>${extra.priority}</priority>
  </url>`
    ),
    ...breaches.map(
      (breach) => `  <url>
    <loc>${SITE}/breaches/${breach.slug}</loc>
    <lastmod>${breach.added || breach.date}</lastmod>
    <changefreq>yearly</changefreq>
    <priority>0.5</priority>
  </url>`
    ),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`;
}

/* ------------------------------------------------------------------ *
 * Breach directory
 *
 * data/breaches.json is the only source. scripts/update-breaches.mjs
 * refreshes it from Have I Been Pwned; this section turns it into pages.
 * ------------------------------------------------------------------ */

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const monthYear = (iso) => {
  const [year, month] = iso.split('-');
  return `${MONTHS[Number(month) - 1]} ${year}`;
};

/** Rounded on purpose: the exact number is in the data file, but a reader only
    needs the scale, and rounding keeps us honest about source drift. */
const humanCount = (count) => {
  if (count >= 1e9) return `${(count / 1e9).toFixed(1).replace(/\.0$/, '')} billion`;
  if (count >= 1e6) return `${(count / 1e6).toFixed(1).replace(/\.0$/, '')} million`;
  if (count >= 1e3) return `${Math.round(count / 1e3)} thousand`;
  return String(count);
};

/** Compact form for titles, where characters are scarce: 152M, 1.3B, 812k. */
const shortCount = (count) => {
  if (count >= 1e9) return `${(count / 1e9).toFixed(1).replace(/\.0$/, '')}B`;
  if (count >= 1e6) return `${(count / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
  if (count >= 1e3) return `${Math.round(count / 1e3)}k`;
  return String(count);
};

/** Google shows roughly 60 characters of a title; take the first option that fits. */
const fitTitle = (candidates, limit = 65) =>
  candidates.find((candidate) => candidate.length <= limit) || candidates[candidates.length - 1];

/** Search engines cut descriptions around 160 characters. Never mid-word. */
const clamp = (value, limit = 158) => {
  if (value.length <= limit) return value;
  const cut = value.slice(0, limit - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > limit * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
};

/** Descriptions are written to fit rather than cut: a sentence that ends in
    "what actually…" is worse than a shorter sentence that ends. */
const fitDescription = (...variants) =>
  variants.find((text) => text.length <= 158) || clamp(variants[variants.length - 1]);

async function readBreaches() {
  const raw = JSON.parse(await readFile(BREACHES_FILE, 'utf8'));
  const breaches = (raw.breaches || []).filter((breach) => breach && breach.slug && breach.name && breach.date);
  breaches.sort((a, b) => (a.date < b.date ? 1 : -1));
  return { ...raw, breaches };
}

/** Aggregate figures written by the daily refresh; optional, and skipped if absent. */
async function readIndex() {
  try {
    return JSON.parse(await readFile(join(ROOT, 'data', 'index.json'), 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Advice, narrowed by what actually leaked and by what kind of incident it is.
 *
 * A stealer log is an infected device, not a company falling over, and that
 * changes the first thing a reader should do. Everything else is ordered by how
 * much damage the exposed data can cause, worst first.
 */
function adviceFor(breach) {
  const classes = new Set(breach.dataClasses.map((c) => c.toLowerCase()));
  const has = (...names) => names.some((name) => classes.has(name));

  if (breach.kind === 'stealer') {
    return [
      'Treat every password saved in a browser on that machine as public, and change them from a different device — changing them on the infected one hands the new ones over too.',
      'Scan the device before signing in anywhere again. A stealer log means something was running on it, and the malware may still be there.',
      'Sign out of active sessions for the accounts that matter, then sign back in. A new password does not always end sessions that were already open.',
      'Check the address in the scanner above: one infected device usually reaches more than one site.',
      'If a card number is in the log, watch for small test charges and ask the issuer to replace the card.',
    ];
  }

  const steps = [];
  if (has('passwords')) {
    steps.push('Change the password on this account if you have not already, then change it anywhere else you reused it. Reuse is what turns one breach into many.');
    steps.push('Replace it with something a password manager generates rather than an edit of the old one — a number on the end of a leaked password is still a leaked password.');
  } else {
    steps.push('You cannot change what was taken, but you can change what it unlocks: tighten the account’s password, recovery email and two-factor settings.');
  }

  if (has('government issued ids', 'passports', 'drivers licences')) {
    steps.push('Government ID numbers are the most damaging item here. In the US, freeze your credit with all three bureaus (free and reversible), watch for accounts opened in your name, and report identity theft at IdentityTheft.gov.');
  }
  if (has('partial credit card data', 'credit cards', 'bank account numbers')) {
    steps.push('Ask the issuer to replace the card rather than only watching it. A partial number with its expiry is enough for card-not-present fraud, and a replacement breaks that.');
  }
  if (has('security questions and answers')) {
    steps.push('Those answers are public now. Change them anywhere you reused the same one, and use a generated answer kept in your password manager instead of a real fact.');
  }
  if (has('dates of birth')) {
    steps.push('A date of birth is a standard identity-verification answer. Be suspicious of anyone who quotes it back to you, and never confirm it to an inbound caller.');
  }
  if (has('private messages')) {
    steps.push('Private messages are used for sextortion and blackmail. Do not pay, do not reply, and report the account — the same script goes to thousands of people.');
  }
  if (has('phone numbers')) {
    steps.push('Move two-factor authentication off SMS where you can. A known number makes SIM-swap and interception attacks easier.');
  }
  if (has('physical addresses')) {
    steps.push('Treat your address as known rather than private. Do not confirm it to anyone who calls you, and expect post and delivery scams that use it.');
  }
  if (has('email addresses')) {
    steps.push(`Expect convincing phishing that references ${escapeHtml(breach.name)}. A leaked address plus the name of the breached service is all an attacker needs to sound like them.`);
  }
  if (has('password hints')) {
    steps.push('Treat the hint as public information. If it described how you build passwords, stop using that pattern anywhere.');
  }
  if (has('names', 'usernames', 'geographic locations')) {
    steps.push('Be wary of messages that already know your name, username or city — that combination is used to make a scam look verified.');
  }
  steps.push('Check the address itself against the full Have I Been Pwned index — one breach rarely travels alone.');
  return steps;
}

/** "a, b and c" — a comma list reads badly in a meta description. */
const sentenceList = (items) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/**
 * The other entries worth reading next: an explicit `related` list in the data,
 * then anything else recorded against the same domain. A breach of the same
 * company is the only relationship that is safe to infer automatically.
 */
function relatedFor(breach, breaches) {
  const bySlug = new Map(breaches.map((item) => [item.slug, item]));
  const chosen = new Map();
  for (const slug of breach.related || []) {
    const hit = bySlug.get(slug);
    if (hit && hit.slug !== breach.slug) chosen.set(hit.slug, hit);
  }
  if (breach.domain) {
    for (const item of breaches) {
      if (item.slug !== breach.slug && item.domain && item.domain === breach.domain) chosen.set(item.slug, item);
    }
  }
  return [...chosen.values()].slice(0, 3);
}

/** What to call the record, in one place, so the card, page and feed agree. */
const kindLabel = (breach) =>
  breach.kind === 'stealer' ? 'Stealer log' : breach.kind === 'combo' ? 'Compilation' : 'Breach';

/** The notes that answer whatever a reader of this record asks next. */
function readingFor(breach, posts) {
  const kind = breach.kind || 'breach';
  const hasPasswords = breach.dataClasses.some((item) => /password/i.test(item));
  const slugs =
    kind === 'stealer'
      ? ['what-to-do-after-a-data-breach', 'how-to-check-if-your-passwords-have-leaked']
      : kind === 'combo'
        ? ['why-reused-passwords-get-breached', 'how-to-check-if-your-passwords-have-leaked']
        : hasPasswords
          ? [
              'passphrases-vs-passwords',
              'why-reused-passwords-get-breached',
              'audit-a-password-manager-export',
            ]
          : ['what-to-do-after-a-data-breach', 'how-to-read-a-breach-notification-email'];
  const bySlug = new Map(posts.map((post) => [post.slug, post]));
  return slugs.map((slug) => bySlug.get(slug)).filter(Boolean).slice(0, 3);
}

function breachPage(breach, directory, posts = []) {
  const kind = breach.kind || 'breach';
  const canonical = `${SITE}/breaches/${breach.slug}`;
  // Each breach has its own share card, rendered by scripts/build-breach-og.mjs.
  const card = `${SITE}/assets/og/${breach.slug}.jpg`;
  const exposed = sentenceList(breach.dataClasses.slice(0, 3).map((item) => item.toLowerCase()));
  // Titles carry what a searcher is looking for — which breach, and how big —
  // and shrink gracefully when the breach's name is itself long.
  const count = shortCount(breach.accounts);
  const title =
    kind === 'stealer'
      ? fitTitle([
          `${breach.name} stealer log (${monthYear(breach.date)}): ${count} logins`,
          `${breach.name} stealer log: ${count} logins`,
          `${breach.name}: stolen logins explained`,
        ])
      : kind === 'combo'
        ? fitTitle([
            `${breach.name} credential compilation: ${count} entries`,
            `${breach.name}: ${count} leaked entries`,
            `${breach.name}: a credential compilation`,
          ])
        : fitTitle([
            `${breach.name} data breach (${monthYear(breach.date)}): ${count} accounts`,
            `${breach.name} breach (${monthYear(breach.date)}): ${count} accounts`,
            `${breach.name} (${monthYear(breach.date)}): ${count} accounts`,
            `${breach.name} data breach: ${count} accounts`,
            `${breach.name} data breach`,
          ]);
  const description = fitDescription(
    kind === 'stealer'
      ? `${breach.name} is a set of logins lifted by infostealer malware in ${monthYear(breach.date)}, about ${humanCount(breach.accounts)} accounts. What it means, and what to do.`
      : kind === 'combo'
        ? `${breach.name} is a compilation of credentials from earlier breaches, not one company's breach: about ${humanCount(breach.accounts)} entries. What to do with it.`
        : `The ${breach.name} breach of ${monthYear(breach.date)} exposed ${exposed} across about ${humanCount(breach.accounts)} accounts. What happened, and what actually helps.`,
    kind === 'stealer'
      ? `${breach.name} stealer logs: about ${humanCount(breach.accounts)} logins lifted by malware in ${monthYear(breach.date)}. What to do.`
      : kind === 'combo'
        ? `${breach.name}: about ${humanCount(breach.accounts)} leaked credentials compiled from earlier breaches. What to do.`
        : `The ${breach.name} breach of ${monthYear(breach.date)} exposed ${exposed}, about ${humanCount(breach.accounts)} accounts. What actually helps.`,
    kind === 'stealer'
      ? `${breach.name}: about ${humanCount(breach.accounts)} stolen logins from infected devices (${monthYear(breach.date)}).`
      : `${breach.name} breach (${monthYear(breach.date)}): ${exposed}, about ${humanCount(breach.accounts)} accounts.`,
  );

  // A stealer log is not a company being breached, and saying it was is simply
  // wrong — so the page says what it is, and links to the explainer.
  const hubBlock =
    kind === 'stealer'
      ? `<p><strong>This is not a company breach.</strong> It is a log lifted from infected devices, and one log
            holds logins for hundreds of sites. <a href="/breaches/stealer-logs/">What a stealer log is</a>.</p>`
      : kind === 'combo'
        ? `<p><strong>This is not a breach of one company.</strong> It is a compilation of credentials from earlier
            breaches, so every pair in it was already exposed somewhere else.</p>`
        : '';

  const reading = readingFor(breach, posts);
  const readingBlock = reading.length
    ? `<section class="related" aria-labelledby="reading-title">
          <h2 class="related__title" id="reading-title">Related reading</h2>
          <ul class="related__list">
${reading
  .map(
    (post) => `            <li><a href="/blog/${post.slug}">${escapeHtml(post.title)}</a><span class="related__date">${post.date}</span></li>`
  )
  .join('\n')}
          </ul>
        </section>

        `
    : '';

  const related = relatedFor(breach, directory.breaches);
  const relatedBlock = related.length
    ? `<section class="related" aria-labelledby="related-title">
          <h2 class="related__title" id="related-title">Related breaches</h2>
          <ul class="related__list">
${related
  .map(
    (item) => `            <li><a href="/breaches/${item.slug}">${escapeHtml(item.name)}</a><span class="related__date">${monthYear(item.date)}</span></li>`
  )
  .join('\n')}
          </ul>
        </section>

        `
    : '';
  // A record page is a short reference article: it has a headline, a date, a
  // publisher and prose. Saying so is what makes it eligible for an article
  // result, and the breadcrumb graph gives the trail.
  const json = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE}/` },
          { '@type': 'ListItem', position: 2, name: 'Breaches', item: `${SITE}/breaches/` },
          { '@type': 'ListItem', position: 3, name: breach.name, item: canonical },
        ],
      },
      {
        '@type': 'Article',
        headline: title,
        description,
        url: canonical,
        mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
        datePublished: breach.date,
        dateModified: breach.added || breach.date,
        author: { '@type': 'Organization', name: SITE_NAME, url: `${SITE}/` },
        publisher: {
          '@type': 'Organization',
          name: SITE_NAME,
          url: `${SITE}/`,
          logo: { '@type': 'ImageObject', url: `${SITE}/assets/logo.svg` },
        },
        image: card,
        about: { '@type': 'Thing', name: `${breach.name} data breach` },
        isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: `${SITE}/` },
      },
    ],
  };

  const extra = `\n    <meta property="article:published_time" content="${breach.date}">\n    <meta property="article:modified_time" content="${breach.added || breach.date}">`;

  return `${HEAD({
    title,
    description,
    canonical,
    type: 'article',
    extra,
    json,
    image: card,
    imageType: 'image/jpeg',
    imageAlt: `${breach.name} — ${count} accounts, ${monthYear(breach.date)}`,
  })}
  <body>
${NAV}

    <main class="article" id="main">
      <div class="wrap wrap--narrow">
        <nav class="crumbs" aria-label="Breadcrumb">
          <a href="/">Home</a><span aria-hidden="true">/</span><a href="/breaches">Breaches</a><span aria-hidden="true">/</span><span aria-current="page">${escapeHtml(breach.name)}</span>
        </nav>

        <p class="article__tag">${kindLabel(breach)} record</p>
        <h1 class="article__title">${
          kind === 'stealer'
            ? `${escapeHtml(breach.name)}: stolen logins, explained`
            : kind === 'combo'
              ? `${escapeHtml(breach.name)}: a compilation, not a breach`
              : `${escapeHtml(breach.name)} data breach`
        }</h1>
        <p class="article__meta">
          <span>${kind === 'breach' ? 'Breached' : 'Published'}</span>
          <time datetime="${breach.date}">${monthYear(breach.date)}</time>
          <span aria-hidden="true">·</span> about ${humanCount(breach.accounts)} accounts${
            breach.domain ? `\n          <span aria-hidden="true">·</span> ${escapeHtml(breach.domain)}` : ''
          }${
            breach.added && breach.added.slice(0, 7) !== breach.date.slice(0, 7)
              ? `\n          <span aria-hidden="true">·</span> added to the catalogue ${displayDate(breach.added)}`
              : ''
          }
        </p>

        <div class="prose article__body">
          <p class="lead">${escapeHtml(breach.summary)}</p>

          <h2 id="exposed">What was exposed</h2>
          <ul class="data-tags">
${breach.dataClasses.map((item) => `            <li>${escapeHtml(item)}</li>`).join('\n')}
          </ul>
          <p>Roughly <strong>${humanCount(breach.accounts)}</strong> accounts are in this set.${
            breach.verified === false
              ? ' Have I Been Pwned lists it as unverified: the data is real, but where it came from could not be established beyond reasonable doubt.'
              : ''
          }</p>

          <h2 id="what-to-do">What to do</h2>
          <ol>
${adviceFor(breach).map((step) => `            <li>${step}</li>`).join('\n')}
          </ol>

          <h2 id="check">Check whether yours is in it</h2>
          <p>
            The scanner above checks passwords without sending them anywhere: it hashes each one in your
            browser and asks only for the first five characters of the hash. If a password from this
            breach is still in use, it shows up there in seconds.
          </p>

          <p>
            If you would rather start from the address that was exposed, the
            <a href="/#email-check">address check</a> tells you which breaches that address appears in.
          </p>

          ${hubBlock}

          <p class="micro">
            Dates and account counts follow
            <a href="https://haveibeenpwned.com/Breach/${encodeURIComponent(breach.hibp || breach.name)}" target="_blank" rel="noreferrer noopener">Have I Been Pwned</a>.
            Breachbeam is independent and not affiliated with HIBP.
          </p>
        </div>

        ${relatedBlock}${readingBlock}<aside class="callout callout--cta">
          <p class="callout__label">Next</p>
          <p>Scan the passwords you still use, then replace whatever came back exposed.</p>
          <p class="callout__actions">
            <a class="btn btn--primary" href="/#scan">Scan a password list</a>
            <a class="btn btn--ghost" href="/password-generator">Generate replacements</a>
          </p>
          <p class="micro">Auditing a whole vault export? <a href="/vault-audit">Work through the vault audit</a>.</p>
        </aside>
      </div>
    </main>

${FOOTER}

    <script src="/nav.js?v=__V__" defer></script>
  </body>
</html>
`;
}

/**
 * The Breachbeam Index — the whole catalogue added up.
 *
 * The directory publishes about sixty breaches because that is what a reader
 * can use. This page answers a different question: what does the entire
 * catalogue look like, year by year? Only derived numbers are published, never
 * HIBP's records or prose.
 */
function numbersPage(index, directory) {
  if (!index || !Array.isArray(index.years) || !index.years.length) return null;

  const canonical = `${SITE}/breaches/by-the-numbers/`;
  const title = `The Breachbeam Index: what ${index.records} breaches add up to`;
  const description = `${index.records} public breaches with ${humanCount(index.accounts)} account entries between them: how many included passwords, how many were stealer logs, and the year-by-year record.`;
  const fmt = (value) => Number(value).toLocaleString('en-US');
  const pct = (value) => `${Math.round((value / index.records) * 100)}%`;

  const years = index.years.filter((row) => Number(row.year) >= 2015);
  const max = Math.max(...years.map((row) => row.accounts), 1);
  const WIDTH = 720;
  const BASE = 200;
  const HEIGHT = 170;
  const step = (WIDTH - 16) / years.length;
  const bars = years
    .map((row, position) => {
      const height = Math.max(2, Math.round((row.accounts / max) * HEIGHT));
      const x = 8 + position * step + step * 0.18;
      const width = step * 0.64;
      return `            <rect x="${x.toFixed(1)}" y="${BASE - height}" width="${width.toFixed(1)}" height="${height}" fill="#b6f24a"><title>${row.year}: ${humanCount(row.accounts)} account entries across ${row.breaches} breaches</title></rect>
            <text x="${(x + width / 2).toFixed(1)}" y="${BASE + 20}" text-anchor="middle" font-size="11" fill="#8b94a2">${row.year.slice(2)}</text>`;
    })
    .join('\n');

  const largest = directory.breaches.find((breach) => breach.name === index.largest.name);
  const latest = years[years.length - 1];

  return `${HEAD({
    title,
    description,
    canonical,
    json: {
      '@context': 'https://schema.org',
      '@type': 'Dataset',
      name: 'The Breachbeam Index',
      description,
      url: canonical,
      creator: { '@type': 'Organization', name: SITE_NAME, url: SITE },
      temporalCoverage: `${index.years[0].year}/${latest.year}`,
    },
  })}
  <body class="page-doc">
${NAV}

    <main id="main">
      <div class="wrap wrap--narrow">
        <nav class="crumbs" aria-label="Breadcrumb">
          <a href="/">Home</a><span aria-hidden="true">/</span><a href="/breaches">Breaches</a><span aria-hidden="true">/</span><span aria-current="page">By the numbers</span>
        </nav>

        <header class="page-head">
          <p class="eyebrow">The Breachbeam Index</p>
          <h1 class="page-head__title">What ${fmt(index.records)} breaches add up to</h1>
          <p class="page-head__lede">
            Every breach in the Have I Been Pwned catalogue, counted rather than listed: the yearly
            record, what kind of data keeps appearing, and what has changed. It is recalculated from
            the catalogue every morning.
          </p>
        </header>

        <dl class="dir-stats">
          <div><dt>Breaches</dt><dd>${fmt(index.records)}</dd></div>
          <div><dt>Account entries</dt><dd>${humanCount(index.accounts)}</dd></div>
          <div><dt>Median breach</dt><dd>${fmt(index.median)}</dd></div>
          <div><dt>Included passwords</dt><dd>${pct(index.withPasswords)}</dd></div>
        </dl>

        <figure class="chart">
          <figcaption class="chart__caption">Account entries per year of breach</figcaption>
          <svg viewBox="0 0 ${WIDTH} 226" role="img" aria-label="Bar chart of account entries by year of breach. The table below has the same numbers.">
            <line x1="8" y1="${BASE + 0.5}" x2="${WIDTH - 8}" y2="${BASE + 0.5}" stroke="#22262e" />
${bars}
          </svg>
        </figure>

        <div class="table-scroll">
        <table class="years">
          <caption>Breaches by year, as the catalogue stands on ${displayDate(index.generated)}.</caption>
          <thead>
            <tr><th scope="col">Year</th><th scope="col">Breaches</th><th scope="col">Account entries</th><th scope="col">With passwords</th><th scope="col">Stealer logs</th></tr>
          </thead>
          <tbody>
${index.years
  .map(
    (row) => `            <tr><td>${row.year}</td><td>${fmt(row.breaches)}</td><td>${fmt(row.accounts)}</td><td>${fmt(row.passwords)}</td><td>${fmt(row.stealerLogs)}</td></tr>`
  )
  .join('\n')}
          </tbody>
        </table>
        </div>

        <div class="prose">
          <h2 id="what-the-numbers-show">What the numbers show</h2>
          <p>
            <strong>${pct(index.withPasswords)} of breaches included passwords</strong> (${fmt(
              index.withPasswords
            )} of ${fmt(index.records)}), and ${pct(index.withEmail)} included email addresses. Passwords are the
            item that turns a breach into a credential-stuffing list; an address on its own is mainly a
            phishing target.
          </p>
          <p>
            Card data appears in ${fmt(index.withCard)} breaches and government-issued ID numbers in ${fmt(
              index.withGovernmentId
            )}. Those are smaller numbers and far more damaging per record: an ID number cannot be reset
            the way a password can.
          </p>
          <p>
            ${fmt(index.stealerLogs)} of the records are stealer logs rather than breaches of a company — logs
            lifted from infected devices. <a href="/breaches/stealer-logs/">What that means</a>.
          </p>
          <p>
            The largest single record is
            ${
              largest
                ? `<a href="/breaches/${largest.slug}">${escapeHtml(index.largest.name)}</a>`
                : escapeHtml(index.largest.name)
            }
            at ${humanCount(index.largest.accounts)} account entries, dated ${monthYear(index.largest.date)}.
            In ${latest.year}${Number(latest.year) === new Date().getUTCFullYear() ? ' so far' : ''} the catalogue
            holds ${fmt(latest.breaches)} breaches and ${humanCount(latest.accounts)} account entries.
          </p>

          <h2 id="how-this-is-counted">How this is counted</h2>
          <p>
            These are Have I Been Pwned's own figures, counted across every record it publishes except the
            ones it flags as sensitive, fabricated, retired, spam or malware. A "breach" is one record, not
            one incident: the same leak can appear twice under different names.
          </p>
          <p>
            Account entries are <strong>summed per breach</strong>, so an address that appears in three
            breaches is counted three times. That number measures how much data is in circulation, not how
            many distinct people were affected — a distinction most breach coverage skips.
          </p>
          <p>
            Dates are when the breach happened, as recorded by HIBP, not when it was disclosed or added to
            the catalogue. ${latest.year} is incomplete. The counts are regenerated by the same daily job
            that refreshes the directory, so they cannot drift from the data.
          </p>
        </div>

        <aside class="callout callout--cta">
          <p class="callout__label">Next</p>
          <p>Read the record behind the numbers, or check whether a password you still use is in one of them.</p>
          <p class="callout__actions">
            <a class="btn btn--primary" href="/breaches">Breach directory</a>
            <a class="btn btn--ghost" href="/#scan">Scan a password list</a>
          </p>
        </aside>

        <p class="micro">
          Source: <a href="https://haveibeenpwned.com/PwnedWebsites" target="_blank" rel="noreferrer noopener">Have I Been Pwned</a>.
          Derived figures only; Breachbeam is independent and not affiliated with HIBP.
          Full data: <a href="/breaches/feed.xml">breach feed</a>.
        </p>
      </div>
    </main>

${FOOTER}

    <script src="/nav.js?v=__V__" defer></script>
  </body>
</html>
`;
}

/**
 * One explainer for the class of record that is most often mislabelled: a log
 * of credentials from infected machines, which is not a company being hacked.
 */
function stealerLogPage(directory) {
  const entries = directory.breaches
    .filter((breach) => breach.kind === 'stealer')
    .sort((a, b) => b.accounts - a.accounts);
  if (!entries.length) return null;

  const canonical = `${SITE}/breaches/stealer-logs/`;
  const title = 'What a stealer log is — and why it is not a company breach';
  const description =
    'Stealer logs are logins lifted from infected devices by malware: not a breach of one company, and the most reusable credentials in circulation.';

  return `${HEAD({
    title,
    description,
    canonical,
    json: {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE}/` },
        { '@type': 'ListItem', position: 2, name: 'Breaches', item: `${SITE}/breaches/` },
        { '@type': 'ListItem', position: 3, name: 'Stealer logs', item: canonical },
      ],
    },
  })}
  <body class="page-doc">
${NAV}

    <main id="main">
      <div class="wrap wrap--narrow">
        <nav class="crumbs" aria-label="Breadcrumb">
          <a href="/">Home</a><span aria-hidden="true">/</span><a href="/breaches">Breaches</a><span aria-hidden="true">/</span><span aria-current="page">Stealer logs</span>
        </nav>

        <header class="page-head">
          <p class="eyebrow">Explainer</p>
          <h1 class="page-head__title">A stealer log is not a company breach</h1>
          <p class="page-head__lede">
            Most entries in the directory are a company losing a database. These are different: malware on
            someone's own computer wrote down their logins, and the file was sold.
          </p>
        </header>

        <div class="prose">
          <h2 id="what-it-is">What is in one</h2>
          <p>
            An <strong>infostealer</strong> is malware that runs on a person's computer and copies what a
            browser has saved: usernames, passwords, cookies, autofill entries and sometimes card numbers.
            The output is a text file — a stealer log — listing a URL and the credentials used there for
            every site the browser had stored.
          </p>
          <p>
            Because the machine belonged to one person, a single log can contain logins for hundreds of
            different companies. That is why these records have no domain and no company to notify: nobody
            was breached in the way a database breach means it.
          </p>

          <h2 id="why-it-matters">Why they matter more than one breach</h2>
          <p>
            A stolen password hash has to be cracked. A stealer log has the password in plain text, together
            with the site it belongs to, already paired. Nothing needs to be broken — the log is a working
            list of logins, which is exactly what credential stuffing consumes.
          </p>
          <p>
            Cookies are the quieter problem: a stolen session cookie can let someone into an account without
            ever knowing the password, which is why signing out of active sessions matters as much as
            changing it.
          </p>

          <h2 id="what-to-do">If your address is in one</h2>
          <ol>
            <li>Change the passwords saved in the browser on that device, from a different device.</li>
            <li>Scan the device for malware before using it to sign in anywhere again.</li>
            <li>Sign out of active sessions for the accounts that matter, then sign back in.</li>
            <li>Turn on two-factor authentication, and prefer an app or a security key over SMS.</li>
            <li>Check the address in the scanner: one infected device usually means more than one site.</li>
          </ol>

          <h2 id="in-this-directory">Stealer logs in this directory</h2>
          <ul class="related__list">
${entries
  .map(
    (breach) => `            <li><a href="/breaches/${breach.slug}">${escapeHtml(breach.name)}</a><span class="related__date">about ${humanCount(breach.accounts)} accounts</span></li>`
  )
  .join('\n')}
          </ul>
          <p class="micro">
            Counts follow Have I Been Pwned. A log is dated by when it appeared, not by when any one
            machine was infected.
          </p>
        </div>

        <aside class="callout callout--cta">
          <p class="callout__label">Check</p>
          <p>Scan the passwords you still use, or look up an address against the full index.</p>
          <p class="callout__actions">
            <a class="btn btn--primary" href="/#scan">Scan a password list</a>
            <a class="btn btn--ghost" href="/breaches/by-the-numbers/">By the numbers</a>
          </p>
        </aside>
      </div>
    </main>

${FOOTER}

    <script src="/nav.js?v=__V__" defer></script>
  </body>
</html>
`;
}

function breachIndexPage(directory) {
  const { breaches, updated } = directory;
  const total = breaches.reduce((sum, breach) => sum + breach.accounts, 0);
  const years = [...new Set(breaches.map((breach) => breach.date.slice(0, 4)))].sort().reverse();
  const newest = breaches[0];
  const title = 'Data breach directory — every major breach, in one place';
  const description = clamp(`A directory of ${breaches.length} major breaches with dates, account counts and what was exposed — the record behind the passwords in Have I Been Pwned, updated daily.`);
  const canonical = `${SITE}/breaches/`;
  const json = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: title,
    url: canonical,
    description,
    isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: SITE },
  };

  return `${HEAD({
    title,
    description,
    canonical,
    json,
    extra: '\n    <link rel="alternate" type="application/rss+xml" title="Breachbeam breach directory" href="/breaches/feed.xml">',
  })}
  <body>
${NAV}

    <main id="main">
      <div class="wrap">
        <header class="page-head">
          <p class="eyebrow">Breach directory</p>
          <h1 class="page-head__title">The breaches behind the passwords</h1>
          <p class="page-head__lede">
            One page per breach: when it happened, what was taken and what is worth doing about it.
            Dates and counts follow Have I Been Pwned, and this list refreshes itself — no one edits it
            by hand.
          </p>
        </header>

        <nav class="dir-links" aria-label="More in the directory">
          <a href="/breaches/by-the-numbers/">By the numbers</a>
          <a href="/breaches/stealer-logs/">What a stealer log is</a>
          <a href="/breaches/feed.xml">RSS</a>
        </nav>

        <dl class="dir-stats">
          <div><dt>Breaches</dt><dd>${breaches.length}</dd></div>
          <div><dt>Account entries</dt><dd>${humanCount(total)}</dd></div>
          <div><dt>Newest</dt><dd>${escapeHtml(newest.name)}, ${monthYear(newest.date)}</dd></div>
          <div><dt>Refreshed</dt><dd>${displayDate(updated)}</dd></div>
        </dl>

        <form class="filters" id="breach-filters" role="search" action="/breaches/" method="get">
          <div class="field">
            <label for="breach-search">Search</label>
            <input id="breach-search" name="q" type="search" autocomplete="off" placeholder="Name or data type">
          </div>
          <div class="field">
            <label for="breach-year">Year</label>
            <select id="breach-year" name="year">
              <option value="">All years</option>
${years.map((year) => `              <option value="${year}">${year}</option>`).join('\n')}
            </select>
          </div>
          <div class="filters__toggle">
            <label class="check">
              <input type="checkbox" id="breach-passwords" name="passwords" value="1">
              <span>Only breaches with passwords</span>
            </label>
          </div>
          <p class="filters__count" id="breach-count" aria-live="polite">Showing all ${breaches.length} breaches.</p>
        </form>

        <ul class="posts" id="breach-list">
${breaches
  .map(
    (breach) => `          <li class="post-card" data-breach data-name="${attr(breach.name.toLowerCase())}" data-year="${breach.date.slice(0, 4)}" data-classes="${attr(breach.dataClasses.join(' ').toLowerCase())}">
            <a class="post-card__link" href="/breaches/${breach.slug}">
              <p class="post-card__meta"><span class="post-card__tag">${kindLabel(breach)}</span><time datetime="${breach.date}">${monthYear(breach.date)}</time><span>about ${humanCount(breach.accounts)} accounts</span></p>
              <h2 class="post-card__title">${escapeHtml(breach.name)}</h2>
              <p class="post-card__desc">${escapeHtml(breach.summary)}</p>
              <span class="post-card__more">Read<span aria-hidden="true"> →</span></span>
            </a>
          </li>`
  )
  .join('\n')}
        </ul>

        <p class="micro" id="breach-empty" hidden>
          No breach matches those filters. <a href="/breaches/">Clear them</a>.
        </p>

        <aside class="callout callout--cta">
          <p class="callout__label">Check yours</p>
          <p>
            A breach only matters to you if a password you still use is in it. The scanner checks that
            without uploading anything.
          </p>
          <p class="callout__actions">
            <a class="btn btn--primary" href="/#scan">Scan a password list</a>
            <a class="btn btn--ghost" href="/blog/how-to-read-a-breach-notification-email">Reading a breach notice</a>
          </p>
        </aside>

        <p class="micro">
          Account entries are summed per breach, so an address in two breaches is counted twice.
          Last refreshed ${escapeHtml(updated)}. Source:
          <a href="https://haveibeenpwned.com/PwnedWebsites" target="_blank" rel="noreferrer noopener">Have I Been Pwned</a>.
          Breachbeam is independent and not affiliated with HIBP. New here? Subscribe to the
          <a href="/breaches/feed.xml">breach feed</a>.
        </p>
      </div>
    </main>

${FOOTER}

    <script src="/nav.js?v=__V__" defer></script>
    <script src="/directory.js?v=__V__" defer></script>
  </body>
</html>
`;
}

function breachFeed(directory) {
  const { breaches } = directory;
  // Newest *addition* first, not newest breach. HIBP regularly adds records for
  // old breaches, and a 2013 breach added today is news to a subscriber —
  // ordering by breach date buried it at position forty.
  const stamp = (breach) => breach.added || breach.date;
  const items = [...breaches]
    .sort((a, b) => (stamp(a) < stamp(b) ? 1 : stamp(a) > stamp(b) ? -1 : 0))
    .slice(0, 40)
    .map(
      // "June 2026 Stealer Logs (June 2026)" reads badly, so the date only
      // appears when the name does not already carry it.
      (breach) => `    <item>
      <title>${escapeHtml(
        `${breach.name}${
          breach.kind === 'breach' ? ' data breach' : breach.kind === 'combo' ? ': a credential compilation' : ''
        }${breach.name.includes(breach.date.slice(0, 4)) ? '' : ` (${monthYear(breach.date)})`}`
      )}</title>
      <link>${SITE}/breaches/${breach.slug}</link>
      <guid isPermaLink="true">${SITE}/breaches/${breach.slug}</guid>
      <pubDate>${rfc822(stamp(breach))}</pubDate>
      <description>${escapeHtml(
        `${breach.kind && breach.kind !== 'breach' ? `Published ${monthYear(breach.date)}` : `Breached ${monthYear(breach.date)}`}${
          breach.added && breach.added.slice(0, 7) !== breach.date.slice(0, 7)
            ? `, added to the catalogue ${displayDate(breach.added)}`
            : ''
        }. ${breach.summary}`
      )}</description>
    </item>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Breachbeam breach directory</title>
    <link>${SITE}/breaches/</link>
    <description>Major data breaches with dates, account counts and what was exposed.</description>
    <language>en</language>
    <lastBuildDate>${rfc822(directory.updated || new Date().toISOString().slice(0, 10))}</lastBuildDate>
    <atom:link href="${SITE}/breaches/feed.xml" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`;
}

/** Same contract as injectLatest: the region between the markers is owned by
    this script, and index.html only supplies the surrounding section. */
async function injectBreaches(breaches) {
  const file = join(ROOT, 'index.html');
  const html = await readFile(file, 'utf8');
  const START = '<!-- breaches:start -->';
  const END = '<!-- breaches:end -->';
  const from = html.indexOf(START);
  const to = html.indexOf(END);
  if (from < 0 || to < 0 || to < from) return false;

  const items = breaches
    .slice(0, 3)
    .map(
      (breach) => `          <li>
            <a href="/breaches/${breach.slug}">
              <span class="latest__tag">Breach</span>
              <span class="latest__title">${escapeHtml(breach.name)} — about ${humanCount(breach.accounts)} accounts</span>
              <span class="latest__date">${breach.date.slice(0, 7)}</span>
            </a>
          </li>`
    )
    .join('\n');

  const block = `${START}
          <ul class="latest" aria-label="Recent breaches">
${items}
            <li class="latest__all"><a href="/breaches">Breach directory →</a></li>
          </ul>
          ${END}`;

  const next = html.slice(0, from) + block + html.slice(to + END.length);
  await writeFile(file, next, 'utf8');
  return true;
}

/**
 * The email check gets HIBP's breach names back, and the directory has a page
 * for some of them. This hands the browser a name → slug map so a result can
 * link to the record instead of dead-ending, without a second request.
 *
 * It is a non-executable `application/json` block, so the strict CSP does not
 * apply to it and no inline script is added.
 */
async function injectSlugMap(breaches) {
  const file = join(ROOT, 'index.html');
  const html = await readFile(file, 'utf8');
  const START = '<!-- slugs:start -->';
  const END = '<!-- slugs:end -->';
  const from = html.indexOf(START);
  const to = html.indexOf(END);
  if (from < 0 || to < 0 || to < from) return false;

  const map = {};
  for (const breach of breaches) {
    if (breach.hibp) map[breach.hibp.toLowerCase()] = breach.slug;
    map[breach.name.toLowerCase()] = breach.slug;
  }
  const block = `${START}<script type="application/json" id="breach-slugs">${jsonScript(map)}</script>${END}`;
  const next = html.slice(0, from) + block + html.slice(to + END.length);
  if (next === html) return false;
  await writeFile(file, next, 'utf8');
  return true;
}

/* ------------------------------------------------------------------ *
 * Run
 * ------------------------------------------------------------------ */

/**
 * Keep the homepage's "Latest notes" strip in step with the posts.
 * The region between the markers is owned by this script — edit the markup
 * below, not index.html, or the next build will overwrite it.
 */
async function injectLatest(posts) {
  const file = join(ROOT, 'index.html');
  const html = await readFile(file, 'utf8');
  const START = '<!-- latest:start -->';
  const END = '<!-- latest:end -->';
  const from = html.indexOf(START);
  const to = html.indexOf(END);
  if (from < 0 || to < 0 || to < from) return false;

  const items = posts
    .slice(0, 3)
    .map(
      (post) => `          <li>
            <a href="/blog/${post.slug}">
              <span class="latest__tag">${escapeHtml(post.tag || 'Note')}</span>
              <span class="latest__title">${escapeHtml(post.title)}</span>
              <span class="latest__date">${post.date}</span>
            </a>
          </li>`
    )
    .join('\n');

  const block = `${START}
          <ul class="latest" aria-label="Latest notes">
${items}
            <li class="latest__all"><a href="/blog">All notes →</a></li>
          </ul>
          ${END}`;

  const next = html.slice(0, from) + block + html.slice(to + END.length);
  if (next === html) return false;
  await writeFile(file, next, 'utf8');
  return true;
}

async function main() {
  await mkdir(POSTS, { recursive: true });
  const files = (await readdir(POSTS)).filter((file) => file.endsWith('.md'));

  const posts = [];
  for (const file of files) {
    const raw = await readFile(join(POSTS, file), 'utf8');
    posts.push(parsePost(file, raw));
  }
  posts.sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!posts.length) throw new Error('no posts found in blog/posts');

  for (const post of posts) {
    await writeFile(join(ROOT, 'blog', `${post.slug}.html`), articlePage(post, posts), 'utf8');
  }
  await writeFile(join(ROOT, 'blog', 'index.html'), indexPage(posts), 'utf8');

  const directory = await readBreaches();
  const index = await readIndex();
  await mkdir(join(ROOT, 'breaches'), { recursive: true });
  for (const breach of directory.breaches) {
    await writeFile(join(ROOT, 'breaches', `${breach.slug}.html`), breachPage(breach, directory, posts), 'utf8');
  }
  await writeFile(join(ROOT, 'breaches', 'index.html'), breachIndexPage(directory), 'utf8');
  await writeFile(join(ROOT, 'breaches', 'feed.xml'), breachFeed(directory), 'utf8');

  const numbers = numbersPage(index, directory);
  const stealer = stealerLogPage(directory);
  if (numbers) {
    await mkdir(join(ROOT, 'breaches', 'by-the-numbers'), { recursive: true });
    await writeFile(join(ROOT, 'breaches', 'by-the-numbers', 'index.html'), numbers, 'utf8');
  }
  if (stealer) {
    await mkdir(join(ROOT, 'breaches', 'stealer-logs'), { recursive: true });
    await writeFile(join(ROOT, 'breaches', 'stealer-logs', 'index.html'), stealer, 'utf8');
  }

  // A breach dropped from the catalogue must not leave its page behind.
  const published = new Set(directory.breaches.map((breach) => `${breach.slug}.html`));
  published.add('index.html');
  for (const file of await readdir(join(ROOT, 'breaches'))) {
    if (file.endsWith('.html') && !published.has(file)) {
      await rm(join(ROOT, 'breaches', file));
      console.log(`  removed stale page breaches/${file}`);
    }
  }

  await writeFile(join(ROOT, 'feed.xml'), feed(posts), 'utf8');
  const extras = [
    numbers ? { path: '/breaches/by-the-numbers/', priority: '0.7' } : null,
    stealer ? { path: '/breaches/stealer-logs/', priority: '0.6' } : null,
  ].filter(Boolean);
  await writeFile(join(ROOT, 'sitemap.xml'), sitemap(posts, directory.breaches, extras, directory.updated), 'utf8');
  const latest = await injectLatest(posts);
  const breachStrip = await injectBreaches(directory.breaches);
  const slugs = await injectSlugMap(directory.breaches);

  console.log(`built ${posts.length} posts → blog/*.html, blog/index.html, feed.xml, sitemap.xml`);
  console.log(`built ${directory.breaches.length} breach pages → breaches/*.html`);
  if (numbers) console.log('  rebuilt /breaches/by-the-numbers/ from data/index.json');
  if (stealer) console.log('  rebuilt /breaches/stealer-logs/');
  if (latest) console.log('  refreshed the homepage “Latest notes” strip');
  if (breachStrip) console.log('  refreshed the homepage “Recent breaches” strip');
  if (slugs) console.log('  refreshed the email-check name → slug map');
  for (const post of posts) console.log(`  /blog/${post.slug}  (${post.words} words)`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
