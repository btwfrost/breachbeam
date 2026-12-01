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

import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const POSTS = join(ROOT, 'blog', 'posts');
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
          <a href="/blog/">Blog</a>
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

const HEAD = ({ title, description, canonical, type = 'website', extra = '', json }) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${attr(title)}</title>
    <meta name="description" content="${attr(description)}" />
    <meta name="theme-color" content="#08090b" />
    <link rel="canonical" href="${canonical}" />
    <meta property="og:site_name" content="${SITE_NAME}" />
    <meta property="og:title" content="${attr(title)}" />
    <meta property="og:description" content="${attr(description)}" />
    <meta property="og:type" content="${type}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="https://breachbeam.com/assets/og.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="Breachbeam — which of your passwords are already in the wild" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:image" content="https://breachbeam.com/assets/og.png" />
    <meta name="twitter:image:alt" content="Breachbeam — which of your passwords are already in the wild" />
    <link rel="alternate" type="application/rss+xml" title="${SITE_NAME}" href="/feed.xml" />
    <link rel="icon" href="/assets/favicon.svg" type="image/svg+xml" />
    <link rel="mask-icon" href="/assets/favicon.svg" color="#b6f24a" />
    <link rel="manifest" href="/site.webmanifest" />
    <link rel="stylesheet" href="/styles.css?v=__V__" />${extra}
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
    extra: `\n    <meta property="article:published_time" content="${post.date}" />`,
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
  { path: '/blog/', priority: '0.8', changefreq: 'weekly' },
  { path: '/security', priority: '0.7', changefreq: 'monthly' },
  { path: '/contact', priority: '0.6', changefreq: 'yearly' },
  { path: '/privacy', priority: '0.5', changefreq: 'yearly' },
  { path: '/terms', priority: '0.5', changefreq: 'yearly' },
];

function sitemap(posts) {
  const today = new Date().toISOString().slice(0, 10);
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
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`;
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
  await writeFile(join(ROOT, 'feed.xml'), feed(posts), 'utf8');
  await writeFile(join(ROOT, 'sitemap.xml'), sitemap(posts), 'utf8');
  const latest = await injectLatest(posts);

  console.log(`built ${posts.length} posts → blog/*.html, blog/index.html, feed.xml, sitemap.xml`);
  if (latest) console.log('  refreshed the homepage “Latest notes” strip');
  for (const post of posts) console.log(`  /blog/${post.slug}  (${post.words} words)`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
