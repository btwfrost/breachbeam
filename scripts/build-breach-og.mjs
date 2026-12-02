#!/usr/bin/env node
/**
 * Render one 1200x630 share card per breach into assets/og/<slug>.png.
 *
 *   node scripts/build-breach-og.mjs
 *
 * Why: every breach page used the same generic share image, so a link to
 * "Adobe" and a link to the homepage previewed identically. Each card now
 * carries the breach's own name, date, account count and data classes, which is
 * what makes a shared link worth clicking.
 *
 * The cards are JPEG, not PNG. The art is opaque, and Chrome's PNG encoder
 * spends about three times the bytes on the gradients for no visible gain —
 * roughly 40 KB per card instead of 120 KB, across sixty-plus committed files.
 *
 * The cards are committed (Pages has no build step). Re-run after the daily
 * catalogue refresh adds or renames a breach, then commit the new PNGs.
 *
 * No dependencies: any installed Chromium can screenshot the template. Set
 * CHROME_PATH to force a specific binary.
 */

import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const TEMPLATE = join(HERE, 'og-breach.html');
const DATA = join(ROOT, 'data', 'breaches.json');
const OUT_DIR = join(ROOT, 'assets', 'og');
const WIDTH = 1200;
const HEIGHT = 630;
const EXT = 'jpg';

/* ---------------------------------------------------------------- text */

const escapeHtml = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function shortCount(value) {
  const number = Number(value) || 0;
  if (number >= 1_000_000_000) return `${(number / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
  if (number >= 1_000_000) return `${(number / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (number >= 1_000) return `${(number / 1_000).toFixed(0)}K`;
  return String(number);
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function monthYear(date) {
  const [year, month] = String(date).split('-');
  const name = MONTHS[Number(month) - 1] || '';
  return `${name} ${year}`.trim();
}

const KIND_LABEL = { stealer: 'stealer log', combo: 'compilation', breach: 'breach' };

function sizeClass(name) {
  if (name.length <= 14) return 't-xl';
  if (name.length <= 24) return 't-lg';
  if (name.length <= 34) return 't-md';
  return 't-sm';
}

/* --------------------------------------------------------------- build */

const template = await readFile(TEMPLATE, 'utf8');
const directory = JSON.parse(await readFile(DATA, 'utf8'));
const breaches = Array.isArray(directory) ? directory : directory.breaches;

const pages = new Map();
for (const breach of breaches) {
  const classes = Array.isArray(breach.dataClasses) ? breach.dataClasses : [];
  const kind = KIND_LABEL[breach.kind] || 'breach';
  const chips = classes
    .slice(0, 3)
    .map((item) => `      <span class="chip">${escapeHtml(String(item).toLowerCase())}</span>`)
    .join('\n');

  const html = template
    .replace('__SIZE__', sizeClass(breach.name))
    .replace('__NAME__', escapeHtml(breach.name))
    .replace('__KICKER__', escapeHtml(`${shortCount(breach.accounts)} ACCOUNTS · ${monthYear(breach.date)}`.toUpperCase()))
    .replace('__CHIPS__', chips)
    .replace('__KIND__', escapeHtml(kind))
    .replace('__ACCOUNTS__', escapeHtml(shortCount(breach.accounts)))
    .replace('__DATE__', escapeHtml(monthYear(breach.date)))
    .replace('__FIELDS__', String(classes.length));

  pages.set(breach.slug, html);
}

/* ------------------------------------------------------------- browser */

const CANDIDATES = {
  win32: [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe',
  ],
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  ],
  linux: ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'],
};

function onPath(names) {
  const dirs = (process.env.PATH || '').split(process.platform === 'win32' ? ';' : ':');
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', ''] : [''];
  for (const name of names) {
    for (const dir of dirs) {
      if (!dir) continue;
      for (const ext of exts) {
        const full = join(dir, name + ext);
        if (existsSync(full)) return full;
      }
    }
  }
  return null;
}

function findBrowser() {
  if (process.env.CHROME_PATH) {
    if (!existsSync(process.env.CHROME_PATH)) {
      throw new Error(`CHROME_PATH points at ${process.env.CHROME_PATH}, which does not exist.`);
    }
    return process.env.CHROME_PATH;
  }
  const named = onPath(['chrome', 'google-chrome', 'chromium', 'chromium-browser', 'msedge', 'brave']);
  if (named) return named;
  for (const candidate of CANDIDATES[process.platform] || []) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function startServer() {
  return new Promise((done) => {
    const server = createServer((req, res) => {
      const slug = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname.replace(/^\//, ''));
      const html = pages.get(slug);
      if (!html) {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('no such card');
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(html);
    });
    server.listen(0, '127.0.0.1', () => {
      done({ server, url: `http://127.0.0.1:${server.address().port}/` });
    });
  });
}

/** Width and height from the first start-of-frame marker. */
function jpegSize(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let pos = 2;
  while (pos + 9 < buffer.length) {
    if (buffer[pos] !== 0xff) {
      pos += 1;
      continue;
    }
    const marker = buffer[pos + 1];
    const length = buffer.readUInt16BE(pos + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: buffer.readUInt16BE(pos + 5), width: buffer.readUInt16BE(pos + 7) };
    }
    pos += 2 + length;
  }
  return null;
}

async function screenshot(browser, url, target) {
  const profile = await mkdtemp(join(tmpdir(), 'breachbeam-breach-og-'));
  const base = [
    `--user-data-dir=${profile}`,
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    `--window-size=${WIDTH},${HEIGHT}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--virtual-time-budget=1200',
    '--run-all-compositor-stages-before-draw',
    `--screenshot=${target}`,
  ];

  let lastError = null;
  for (const mode of ['--headless=new', '--headless']) {
    try {
      await run(browser, [mode, ...base, url], { timeout: 60000 });
      if (existsSync(target)) break;
    } catch (error) {
      lastError = error;
    }
  }
  await rm(profile, { recursive: true, force: true });
  if (!existsSync(target)) {
    throw new Error(`No screenshot for ${url}.${lastError ? ` ${lastError.message}` : ''}`);
  }
}

/* ---------------------------------------------------------------- main */

let browser = null;
try {
  browser = findBrowser();
} catch (error) {
  console.error(`\n${error.message}\n`);
  process.exit(1);
}
if (!browser) {
  console.error('\nNo Chromium-based browser found. Install Chrome, Edge, Chromium or Brave, or set CHROME_PATH.\n');
  process.exit(1);
}

await mkdir(OUT_DIR, { recursive: true });
const output = await mkdtemp(join(tmpdir(), 'breachbeam-breach-og-'));
const { server, url } = await startServer();

let done = 0;
try {
  console.log(`rendering:   ${browser}`);
  for (const breach of breaches) {
    const target = join(output, `${breach.slug}.${EXT}`);
    await screenshot(browser, `${url}${breach.slug}`, target);
    const image = await readFile(target);
    const size = jpegSize(image);
    if (!size) throw new Error(`The browser wrote something other than a JPEG for ${breach.slug}.`);
    if (size.width !== WIDTH || size.height !== HEIGHT) {
      throw new Error(`Rendered ${size.width}x${size.height} for ${breach.slug}; expected ${WIDTH}x${HEIGHT}.`);
    }
    await writeFile(join(OUT_DIR, `${breach.slug}.${EXT}`), image);
    done += 1;
    if (done % 10 === 0) console.log(`  ${done}/${breaches.length} cards`);
  }
  console.log(`wrote:       ${done} cards → assets/og/`);
} finally {
  server.close();
  await rm(output, { recursive: true, force: true });
}
