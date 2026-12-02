#!/usr/bin/env node
/**
 * Render the Chrome Web Store images from the real popup.
 *
 *   node scripts/build-store-shots.mjs
 *
 * Output (all full-bleed, no padding, no rounded corners, as the store asks):
 *
 *   extension/screenshots/chrome-password.png    1280x800
 *   extension/screenshots/chrome-passphrase.png  1280x800
 *   extension/screenshots/chrome-promo.png        440x280
 *
 * The popup is served over loopback from extension/ and framed at its real
 * 360px width, so the screenshots show the shipped UI rather than a mock-up.
 * Needs an installed Chrome/Chromium (puppeteer-core, no download); set
 * CHROME_PATH to point at one.
 */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, 'extension');
const OUT = join(SOURCE, 'screenshots');

const CHROME =
  process.env.CHROME_PATH ||
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].find((path) => existsSync(path));

if (!CHROME) {
  console.error('No Chrome found. Set CHROME_PATH.');
  process.exit(1);
}

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png' };

/** The marketing page the popup is composited onto. */
function shotPage(mode) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>shot</title>
    <style>
      * { box-sizing: border-box; }
      html, body { margin: 0; width: 1280px; height: 800px; overflow: hidden; }
      body {
        background: #08090b;
        color: #e7eaee;
        font-family: ui-sans-serif, system-ui, "Segoe UI", Roboto, Arial, sans-serif;
        display: flex;
        align-items: center;
      }
      .grid {
        position: absolute;
        inset: 0;
        background-image:
          linear-gradient(to right, rgba(182, 242, 74, 0.055) 1px, transparent 1px),
          linear-gradient(to bottom, rgba(182, 242, 74, 0.055) 1px, transparent 1px);
        background-size: 40px 40px;
        mask-image: radial-gradient(70% 80% at 22% 30%, #000 30%, transparent 100%);
        -webkit-mask-image: radial-gradient(70% 80% at 22% 30%, #000 30%, transparent 100%);
      }
      .glow {
        position: absolute;
        width: 900px;
        height: 900px;
        left: -260px;
        top: -380px;
        background: radial-gradient(circle, rgba(182, 242, 74, 0.14), transparent 62%);
      }
      .copy { position: relative; width: 600px; margin-left: 88px; }
      .brand { display: flex; align-items: center; gap: 14px; margin-bottom: 46px; }
      .brand svg { width: 34px; height: 34px; }
      .brand span {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 22px;
        letter-spacing: 0.34em;
        font-weight: 600;
      }
      .eyebrow {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 15px;
        letter-spacing: 0.22em;
        text-transform: uppercase;
        color: #b6f24a;
        margin: 0 0 18px;
      }
      h1 {
        font-size: 66px;
        line-height: 0.98;
        letter-spacing: -0.035em;
        font-weight: 800;
        margin: 0 0 24px;
      }
      h1 em { font-style: normal; color: #b6f24a; display: block; }
      .lede { font-size: 21px; line-height: 1.5; color: #b6bec9; margin: 0 0 34px; max-width: 520px; }
      .facts {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 14px;
        letter-spacing: 0.14em;
        text-transform: uppercase;
        color: #8b94a2;
        line-height: 2.1;
        margin: 0;
      }
      .facts b { color: #b6f24a; font-weight: 600; }
      .device {
        position: relative;
        margin-left: 60px;
        padding: 10px;
        border: 1px solid #1e232b;
        background: #05060a;
        box-shadow: 0 40px 120px rgba(0, 0, 0, 0.75);
      }
      .device iframe { display: block; border: 0; background: #08090b; }
      .foot {
        position: absolute;
        left: 88px;
        bottom: 44px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 13px;
        letter-spacing: 0.16em;
        text-transform: uppercase;
        color: #5d6674;
      }
      .foot b { color: #8b94a2; font-weight: 500; }
    </style>
  </head>
  <body data-mode="${mode}">
    <div class="grid"></div>
    <div class="glow"></div>
    <div class="copy">
      <div class="brand">
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <path d="M24 4.5 39.5 10.6v12.7c0 10.3-6.4 17.6-15.5 20.2C14.9 40.9 8.5 33.6 8.5 23.3V10.6L24 4.5Z" fill="none" stroke="#b6f24a" stroke-width="2.6" stroke-linejoin="round" />
          <path d="M24 14.6a4.7 4.7 0 0 1 1.9 8.98L27.1 33.4h-6.2l1.2-9.82A4.7 4.7 0 0 1 24 14.6Z" fill="#b6f24a" />
        </svg>
        <span>BREACHBEAM</span>
      </div>
      <p class="eyebrow">// Chrome extension</p>
      <h1>Random passwords.<em>Zero permissions.</em></h1>
      <p class="lede">
        Passwords and passphrases built with the browser's own crypto source, inside the toolbar
        popup. It cannot read a page, cannot reach the network, and has nowhere to store anything.
      </p>
      <p class="facts">
        8–64 characters · every class<br>
        4–10 word passphrases · EFF list<br>
        <b>No</b> network · <b>no</b> storage · <b>no</b> account
      </p>
    </div>
    <div class="device"><iframe id="popup" src="/popup.html"></iframe></div>
    <p class="foot">breachbeam.com/password-generator · <b>chrome extension</b></p>
    <script>
      const frame = document.getElementById('popup');
      frame.addEventListener('load', () => {
        const doc = frame.contentDocument;
        // Real height of the shipped popup, then scale the panel to fit 800px.
        const height = doc.body.scrollHeight;
        frame.style.width = '360px';
        frame.style.height = height + 'px';
        const scale = Math.min(1.32, 744 / height);
        frame.style.transform = 'scale(' + scale + ')';
        frame.style.transformOrigin = 'top left';
        frame.parentElement.style.width = 380 * scale + 'px';
        frame.parentElement.style.height = height * scale + 20 + 'px';
        if (document.body.dataset.mode === 'passphrase') {
          doc.getElementById('mode-passphrase').click();
        }
      });
    </script>
  </body>
</html>`;
}

/** The 440x280 promo tile: brand only, readable at half size. */
function promoPage() {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>promo</title>
    <style>
      * { box-sizing: border-box; }
      html, body { margin: 0; width: 440px; height: 280px; overflow: hidden; }
      body {
        background: #08090b;
        color: #e7eaee;
        font-family: ui-sans-serif, system-ui, "Segoe UI", Roboto, Arial, sans-serif;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 20px;
        position: relative;
      }
      .glow {
        position: absolute;
        width: 520px;
        height: 520px;
        left: -120px;
        top: -260px;
        background: radial-gradient(circle, rgba(182, 242, 74, 0.18), transparent 60%);
      }
      svg { width: 96px; height: 96px; position: relative; }
      .word {
        position: relative;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 22px;
        letter-spacing: 0.3em;
        font-weight: 600;
        margin: 0;
      }
      .tag {
        position: relative;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 13px;
        letter-spacing: 0.2em;
        text-transform: uppercase;
        color: #b6f24a;
        margin: 0;
      }
    </style>
  </head>
  <body>
    <div class="glow"></div>
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="M24 4.5 39.5 10.6v12.7c0 10.3-6.4 17.6-15.5 20.2C14.9 40.9 8.5 33.6 8.5 23.3V10.6L24 4.5Z" fill="none" stroke="#b6f24a" stroke-width="2.6" stroke-linejoin="round" />
      <path d="M24 14.6a4.7 4.7 0 0 1 1.9 8.98L27.1 33.4h-6.2l1.2-9.82A4.7 4.7 0 0 1 24 14.6Z" fill="#b6f24a" />
    </svg>
    <p class="word">BREACHBEAM</p>
    <p class="tag">zero permissions</p>
  </body>
</html>`;
}

/* ---------------------------------------------------------------- server */

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  if (url.pathname === '/__shot.html') {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(shotPage(url.searchParams.get('mode') || 'password'));
    return;
  }
  if (url.pathname === '/__promo.html') {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(promoPage());
    return;
  }
  const file = join(SOURCE, url.pathname);
  try {
    const body = await readFile(file);
    response.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
    response.end(body);
  } catch {
    response.writeHead(404);
    response.end('not found');
  }
});

await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;

/* --------------------------------------------------------------- capture */

mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--hide-scrollbars', '--force-device-scale-factor=1', '--font-render-hinting=none'],
});

try {
  const shots = [
    { file: 'chrome-password.png', url: `${origin}/__shot.html?mode=password`, width: 1280, height: 800 },
    { file: 'chrome-passphrase.png', url: `${origin}/__shot.html?mode=passphrase`, width: 1280, height: 800 },
    { file: 'chrome-promo.png', url: `${origin}/__promo.html`, width: 440, height: 280 },
  ];

  for (const shot of shots) {
    const page = await browser.newPage();
    await page.setViewport({ width: shot.width, height: shot.height, deviceScaleFactor: 1 });
    await page.goto(shot.url, { waitUntil: 'networkidle0' });
    await new Promise((done) => setTimeout(done, 250));
    await page.screenshot({ path: join(OUT, shot.file) });
    console.log(`wrote extension/screenshots/${shot.file} (${shot.width}x${shot.height})`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
