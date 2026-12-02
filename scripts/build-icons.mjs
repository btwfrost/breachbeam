#!/usr/bin/env node
/**
 * Render assets/favicon.svg into the raster icons a browser and Google Search
 * need, and pack the small ones into /favicon.ico.
 *
 *   node scripts/build-icons.mjs
 *
 * Why this exists: Google Search does not list SVG among the favicon formats it
 * supports (BMP, GIF, ICO, PNG, JPEG, PPM, TIFF). A link rel="icon" pointing at
 * an SVG therefore leaves the result with no site icon. Google wants a square
 * icon, at least 8x8 and preferably larger than 48x48, declared on the home page.
 * So this writes 48, 96, 144, 192 and 512 pixel PNGs, a 180 pixel Apple touch
 * icon, and a 16/32/48 ICO for the /favicon.ico fallback.
 *
 * The PNGs are committed; Pages has no build step. Re-run this only when the
 * mark changes, and commit the outputs.
 *
 * No dependencies: any installed Chromium (Chrome, Edge, Chromium, Brave) can
 * screenshot the mark headlessly. Set CHROME_PATH to force a specific binary.
 */

import { createServer } from 'node:http';
import { writeFile, mkdir, mkdtemp, rm, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const SVG = join(ROOT, 'assets', 'favicon.svg');

// 1024 is the master copy handed out as "the" logo: press kits, store listings
// and avatars all accept it and scale down cleanly.
const PNG_SIZES = [48, 96, 144, 192, 512, 1024];
const APPLE_SIZE = 180;
const ICO_SIZES = [16, 32, 48];
// The Firefox add-on manifest asks for 48, 96 and 128; AMO shows the 48 in the
// toolbar list and the 128 on the listing, so they are rendered from the same
// mark rather than upscaled from one PNG.
const EXTENSION_SIZES = [48, 96, 128];

/* ---------------------------------------------------------------- mark */

const mark = await readFile(SVG, 'utf8');
const inner = mark
  .replace(/^[\s\S]*?<svg[^>]*>/, '')
  .replace(/<\/svg>[\s\S]*$/, '')
  .replace(/\swidth="[^"]*"/g, '')
  .replace(/\sheight="[^"]*"/g, '');

/** The mark at an exact pixel size, filling the viewport with no margin. */
const page = (size) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><style>
  html, body { margin: 0; padding: 0; width: ${size}px; height: ${size}px; overflow: hidden; background: #08090b; }
  svg { display: block; width: ${size}px; height: ${size}px; }
</style></head>
<body><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}">${inner}</svg></body></html>
`;

/* -------------------------------------------------------------- browser */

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

/* ------------------------------------------------------------- render */

function startServer(pages) {
  return new Promise((done) => {
    const server = createServer((req, res) => {
      const size = Number(new URL(req.url, 'http://127.0.0.1').searchParams.get('size'));
      if (!pages.has(size)) {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('no such size');
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(pages.get(size));
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      done({ server, url: `http://127.0.0.1:${port}/` });
    });
  });
}

function pngSize(buffer) {
  if (buffer.length < 24 || buffer.toString('ascii', 1, 4) !== 'PNG') return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function screenshot(browser, url, size, target) {
  const profile = await mkdtemp(join(tmpdir(), 'breachbeam-icon-'));
  const base = [
    `--user-data-dir=${profile}`,
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    `--window-size=${size},${size}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--virtual-time-budget=1000',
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
    throw new Error(`No screenshot at ${size}px.${lastError ? ` ${lastError.message}` : ''}`);
  }
}

/* ----------------------------------------------------------------- ico */

/**
 * ICO with PNG payloads, which every browser since Vista reads. A size of 256
 * is stored as 0 in the directory byte; ours are smaller, but the check is here
 * so the format cannot be silently wrong if a size is added.
 */
function ico(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // 1 = icon
  header.writeUInt16LE(entries.length, 4);

  const dir = Buffer.alloc(16 * entries.length);
  let offset = 6 + dir.length;
  entries.forEach((entry, index) => {
    const at = index * 16;
    dir.writeUInt8(entry.size >= 256 ? 0 : entry.size, at);
    dir.writeUInt8(entry.size >= 256 ? 0 : entry.size, at + 1);
    dir.writeUInt8(0, at + 2); // palette
    dir.writeUInt8(0, at + 3); // reserved
    dir.writeUInt16LE(1, at + 4); // colour planes
    dir.writeUInt16LE(32, at + 6); // bits per pixel
    dir.writeUInt32LE(entry.png.length, at + 8);
    dir.writeUInt32LE(offset, at + 12);
    offset += entry.png.length;
  });

  return Buffer.concat([header, dir, ...entries.map((entry) => entry.png)]);
}

/* ---------------------------------------------------------------- main */

const sizes = [...new Set([...PNG_SIZES, ...ICO_SIZES, APPLE_SIZE, ...EXTENSION_SIZES])].sort(
  (a, b) => a - b
);
const pages = new Map(sizes.map((size) => [size, page(size)]));

let browser = null;
try {
  browser = findBrowser();
} catch (error) {
  console.error(`\n${error.message}\n`);
  process.exit(1);
}
if (!browser) {
  console.error(
    '\nNo Chromium-based browser found. Install Chrome, Edge, Chromium or Brave, or set CHROME_PATH.\n'
  );
  process.exit(1);
}

const output = await mkdtemp(join(tmpdir(), 'breachbeam-icons-'));
const { server, url } = await startServer(pages);
const rendered = new Map();

try {
  console.log(`rendering:   ${browser}`);
  for (const size of sizes) {
    const target = join(output, `${size}.png`);
    await screenshot(browser, `${url}?size=${size}`, size, target);
    const png = await readFile(target);
    const measured = pngSize(png);
    if (!measured) throw new Error(`The browser wrote a non-PNG for ${size}px.`);
    if (measured.width !== size || measured.height !== size) {
      throw new Error(`Rendered ${measured.width}x${measured.height} for ${size}px.`);
    }
    rendered.set(size, png);
  }

  for (const size of PNG_SIZES) {
    const file = join(ROOT, 'assets', `icon-${size}.png`);
    await writeFile(file, rendered.get(size));
    console.log(`wrote:       assets/icon-${size}.png (${Math.round(rendered.get(size).length / 1024)} KB)`);
  }

  const extensionIcons = join(ROOT, 'extension', 'icons');
  await mkdir(extensionIcons, { recursive: true });
  for (const size of EXTENSION_SIZES) {
    const file = join(extensionIcons, `icon-${size}.png`);
    await writeFile(file, rendered.get(size));
    console.log(`wrote:       extension/icons/icon-${size}.png (${size}x${size})`);
  }

  const apple = join(ROOT, 'assets', 'apple-touch-icon.png');
  await writeFile(apple, rendered.get(APPLE_SIZE));
  console.log(`wrote:       assets/apple-touch-icon.png (${APPLE_SIZE}x${APPLE_SIZE})`);

  const icoFile = join(ROOT, 'favicon.ico');
  const packed = ico(ICO_SIZES.map((size) => ({ size, png: rendered.get(size) })));
  await writeFile(icoFile, packed);
  console.log(`wrote:       favicon.ico (${ICO_SIZES.join('/')}, ${Math.round(packed.length / 1024)} KB)`);
} finally {
  server.close();
  await rm(output, { recursive: true, force: true });
}
