#!/usr/bin/env node
/**
 * Render scripts/og-card.html into assets/og.jpg, the 1200x630 share card.
 *
 *   node scripts/build-og.mjs            render and overwrite assets/og.jpg
 *
 * JPEG, not PNG: the card is opaque and Chrome's PNG encoder spends about three
 * times the bytes on the gradients for no visible gain at share size. The same
 * reasoning applies to the per-breach cards (scripts/build-breach-og.mjs).
 *   node scripts/build-og.mjs --serve    just host the card and print the URL
 *   node scripts/build-og.mjs --out x.png
 *
 * No dependencies: the card is plain HTML/CSS, and any installed Chromium
 * (Chrome, Edge, Chromium, Brave) can screenshot it headlessly. Set CHROME_PATH
 * to force a specific binary.
 */

import { createServer } from 'node:http';
import { readFile, writeFile, stat, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const CARD = join(HERE, 'og-card.html');
const WIDTH = 1200;
const HEIGHT = 630;

const argv = process.argv.slice(2);
const serveOnly = argv.includes('--serve');
const outIndex = argv.indexOf('--out');
const OUT = outIndex >= 0 && argv[outIndex + 1] ? resolve(process.cwd(), argv[outIndex + 1]) : join(ROOT, 'assets', 'og.jpg');

/* ---------------------------------------------------------------- browser */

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

/* ---------------------------------------------------------------- server */

function startServer() {
  const html = readFile(CARD);
  return new Promise((done) => {
    const server = createServer(async (req, res) => {
      try {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end(await html);
      } catch (error) {
        res.writeHead(500, { 'content-type': 'text/plain' });
        res.end(String(error));
      }
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      done({ server, url: `http://127.0.0.1:${port}/` });
    });
  });
}

/* ------------------------------------------------------------------- png */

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
  const profile = await mkdtemp(join(tmpdir(), 'breachbeam-og-'));
  const base = [
    `--user-data-dir=${profile}`,
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    `--window-size=${WIDTH},${HEIGHT}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--virtual-time-budget=1500',
    '--run-all-compositor-stages-before-draw',
    `--screenshot=${target}`,
  ];

  let lastError = null;
  // Chrome 112+ prefers --headless=new; older builds only understand --headless.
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
    throw new Error(`The browser did not produce a screenshot.${lastError ? ` ${lastError.message}` : ''}`);
  }
}

/* ------------------------------------------------------------------ main */

const { server, url } = await startServer();
console.log(`card source: ${CARD}`);
console.log(`serving:     ${url}`);

if (serveOnly) {
  console.log('\nOpen that URL, tweak scripts/og-card.html, reload. Ctrl+C when done.');
  await new Promise(() => {});
}

let browser = null;
try {
  browser = findBrowser();
} catch (error) {
  server.close();
  console.error(`\n${error.message}\n`);
  process.exit(1);
}

if (!browser) {
  server.close();
  console.error(
    [
      '',
      'No Chromium-based browser found, so the card cannot be rendered automatically.',
      '',
      'Install Chrome, Edge, Chromium or Brave, or point CHROME_PATH at one:',
      '  CHROME_PATH="/path/to/chrome" node scripts/build-og.mjs',
      '',
      'You can also render it by hand:',
      '  node scripts/build-og.mjs --serve',
      '  ...then screenshot the printed URL at 1200x630 and save it over assets/og.jpg.',
    ].join('\n')
  );
  process.exit(1);
}

const target = join(await mkdtemp(join(tmpdir(), 'breachbeam-shot-')), 'og.jpg');
try {
  console.log(`rendering:   ${browser}`);
  await screenshot(browser, url, target);

  const image = await readFile(target);
  const size = jpegSize(image);
  if (!size) throw new Error('The browser wrote something other than a JPEG.');
  if (size.width !== WIDTH || size.height !== HEIGHT) {
    throw new Error(`Rendered ${size.width}x${size.height}; expected ${WIDTH}x${HEIGHT}.`);
  }

  await writeFile(OUT, image);
  const { size: bytes } = await stat(OUT);
  console.log(`wrote:       ${OUT} (${size.width}x${size.height}, ${Math.round(bytes / 1024)} KB)`);
} finally {
  server.close();
  await rm(dirname(target), { recursive: true, force: true });
}
