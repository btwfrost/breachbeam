#!/usr/bin/env node
/**
 * Accessibility gate: axe-core on every page, plus a keyboard-only walk through
 * the scanner and the share flow.
 *
 *   node scripts/check-a11y.mjs              axe + keyboard
 *   node scripts/check-a11y.mjs --axe-only   skip the keyboard walk
 *
 * Needs puppeteer-core and axe-core (devDependencies, installed by CI), and a
 * Chromium binary: CHROME_PATH, or the usual per-OS locations. The site is
 * served from this directory on a loopback port without the CSP header, because
 * axe and the walker both inject a script.
 *
 * Exit code 1 on any axe violation or keyboard failure, so CI can gate on it.
 */

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, extname, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

let puppeteer;
let AXE_SOURCE;
try {
  puppeteer = require('puppeteer-core');
  AXE_SOURCE = require('axe-core').source;
} catch {
  console.error('Missing check tooling. Run: npm install');
  process.exit(1);
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const axeOnly = process.argv.includes('--axe-only');

const PAGES = [
  '/',
  '/blog/',
  '/blog/check-a-password-list-in-bulk',
  '/contact',
  '/password-generator',
  '/privacy',
  '/404.html',
];

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/* ------------------------------------------------------------------ chrome */

const CANDIDATES = {
  win32: [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ],
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ],
  linux: ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'],
};

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  for (const candidate of CANDIDATES[process.platform] || []) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/* ------------------------------------------------------------------ server */

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

function startServer() {
  return new Promise((done) => {
    const server = createServer(async (req, res) => {
      let target = req.url.split('?')[0];
      if (target === '/') target = '/index.html';
      if (target.endsWith('/')) target += 'index.html';
      try {
        const file = join(ROOT, target);
        const body = await readFile(file);
        res.writeHead(200, {
          'content-type': TYPES[extname(file)] || 'application/octet-stream',
          'cache-control': 'no-store',
        });
        res.end(body);
      } catch {
        try {
          const body = await readFile(join(ROOT, `${target}.html`));
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
          res.end(body);
        } catch {
          res.writeHead(404, { 'content-type': 'text/plain' });
          res.end('not found');
        }
      }
    });
    server.listen(0, '127.0.0.1', () => done({ server, port: server.address().port }));
  });
}

/* --------------------------------------------------------------------- run */

const failures = [];
const notes = [];

const { server, port } = await startServer();
const base = `http://127.0.0.1:${port}`;

const chrome = findChrome();
if (!chrome) {
  server.close();
  console.error('No Chromium binary found. Set CHROME_PATH and retry.');
  process.exit(1);
}

const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'],
});

try {
  /* ---------------------------------------------------------------- axe */

  for (const path of PAGES) {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    await page.goto(base + path, { waitUntil: 'load' });
    await page.evaluate(AXE_SOURCE);
    const result = await page.evaluate(async (tags) => {
      const res = await window.axe.run(document, { runOnly: { type: 'tag', values: tags } });
      return res.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.map((n) => ({
          target: (n.target || []).join(' '),
          summary: (n.failureSummary || '').replace(/\s+/g, ' '),
        })),
      }));
    }, TAGS);

    if (result.length) {
      failures.push(`${path}: ${result.length} axe violation(s)`);
      for (const v of result) {
        console.log(`FAIL ${path}  ${v.impact}  ${v.id} — ${v.help}`);
        for (const node of v.nodes.slice(0, 3)) console.log(`       ${node.target} :: ${node.summary}`);
      }
    } else {
      console.log(`ok   ${path.padEnd(46)} axe clean`);
    }
    await page.close();
  }

  /* ----------------------------------------------------------- keyboard */

  if (!axeOnly) {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    await page.goto(`${base}/`, { waitUntil: 'load' });

    // Helpers that run in the page.
    await page.evaluate(() => {
      window.__focusInfo = () => {
        const el = document.activeElement;
        // Focus inside a cross-origin frame (the Turnstile widget) reports as the
        // body or the iframe itself, and its tab order is not ours to fix.
        if (!el || el === document.body || el.tagName === 'IFRAME' || el.closest('.cf-turnstile')) {
          return { tag: el && el.tagName === 'IFRAME' ? 'IFRAME' : 'BODY', name: '', id: '', visible: true, external: true };
        }
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        const label =
          el.getAttribute('aria-label') || (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40)
          || el.getAttribute('name') || '';
        const outline = `${style.outlineStyle} ${style.outlineWidth}`;
        const indicator = outline !== 'none 0px' || style.boxShadow !== 'none';
        return {
          tag: el.tagName,
          id: el.id,
          cls: (el.className || '').toString().slice(0, 40),
          name: label,
          visible: indicator,
          rect: { w: Math.round(rect.width), h: Math.round(rect.height) },
        };
      };
    });

    const tabWalk = async (count, label) => {
      const seen = [];
      const ids = new Set();
      const invisible = [];
      for (let i = 0; i < count; i += 1) {
        await page.keyboard.press('Tab');
        const info = await page.evaluate(() => window.__focusInfo());
        const describe = `${info.tag}${info.id ? '#' + info.id : ''}${info.name ? ' "' + info.name + '"' : ''}`;
        seen.push(info.external ? '[third-party or end of document]' : describe);
        if (info.id) ids.add('#' + info.id);
        if (!info.visible && !info.external) invisible.push(describe);
      }
      notes.push(`${label} focus order: ${seen.join(' → ')}`);
      if (invisible.length) {
        failures.push(`${label}: ${invisible.length} focus stop(s) with no visible indicator: ${invisible.join(', ')}`);
      }
      return ids;
    };

    // 1. The empty state must be reachable and must not leak focus into hidden panels.
    const homeIds = await tabWalk(24, 'Homepage');
    for (const required of ['#tab-upload', '#sample-btn', '#email-input', '#email-submit']) {
      if (!homeIds.has(required)) {
        failures.push(`Keyboard: ${required} is not reachable by tabbing from the top of the homepage`);
      }
    }

    // 2. Keyboard-only scan: activate the sample list, then the scan button.
    const activate = async (selector, key = 'Enter') => {
      await page.evaluate((sel) => {
        const el = document.querySelector(sel);
        el.scrollIntoView({ block: 'center' });
        el.focus();
      }, selector);
      await page.keyboard.press(key);
    };

    const sampleEnabled = await page.evaluate(() => !document.getElementById('sample-btn').disabled);
    if (!sampleEnabled) failures.push('Keyboard: the sample button is disabled, so the scan cannot be started without a pointer');

    // This button starts a scan directly — it does not fill the textarea first.
    await activate('#sample-btn');
    const started = await page
      .waitForFunction(
        () => !document.getElementById('scanning-state').hidden || !document.getElementById('results-state').hidden,
        { timeout: 10000 }
      )
      .then(() => true)
      .catch(() => false);
    if (!started) failures.push('Keyboard: Enter on the sample button did not start a scan');
    const reachedResults = await page
      .waitForFunction(() => !document.getElementById('results-state').hidden, { timeout: 30000 })
      .then(() => true)
      .catch(() => false);
    if (!reachedResults) failures.push('Keyboard: the scan never reached the results state');

    if (reachedResults) {
      // 3. Where did focus land after the state swap?
      const afterScan = await page.evaluate(() => window.__focusInfo());
      notes.push(`focus after scan: ${afterScan.tag}${afterScan.id ? '#' + afterScan.id : ''} "${afterScan.name}"`);
      if (afterScan.tag === 'BODY') {
        failures.push('Keyboard: focus is lost to <body> when the results replace the input panel');
      } else if (afterScan.id !== 'verdict') {
        failures.push(`Keyboard: focus after a scan should land on the results heading, got ${afterScan.tag}#${afterScan.id}`);
      }

      // 4. Results controls must be reachable and operable.
      const stops = await tabWalk(14, 'Results');
      for (const required of ['#export-btn', '#share-btn', '#reset-btn', '#search-input']) {
        if (!stops.has(required)) failures.push(`Keyboard: ${required} is not reachable in the results view`);
      }

      await page.evaluate(() => document.querySelector('[data-reveal]').focus());
      const beforeReveal = await page.evaluate(() => document.querySelector('[data-reveal]').getAttribute('aria-pressed'));
      await page.keyboard.press('Enter');
      const afterReveal = await page.evaluate(() => document.querySelector('[data-reveal]').getAttribute('aria-pressed'));
      if (beforeReveal === afterReveal) failures.push('Keyboard: Enter on a reveal toggle did not change aria-pressed');
      notes.push(`reveal toggle via keyboard: aria-pressed ${beforeReveal} → ${afterReveal}`);

      // 5. Share flow via keyboard.
      await page.evaluate(() => document.getElementById('share-btn').focus());
      await page.keyboard.press('Enter');
      const shareNote = await page
        .waitForFunction(() => {
          const note = document.getElementById('results-note');
          return note && !note.hidden && note.textContent.trim().length > 0;
        }, { timeout: 15000 })
        .then(() => page.evaluate(() => document.getElementById('results-note').textContent.trim()))
        .catch(() => null);
      if (!shareNote) failures.push('Keyboard: Enter on Share result produced no confirmation');
      else notes.push(`share result via keyboard: "${shareNote}"`);

      // 6. Start over returns to the input state with focus somewhere sensible.
      await page.evaluate(() => document.getElementById('reset-btn').focus());
      await page.keyboard.press('Enter');
      await new Promise((r) => setTimeout(r, 300));
      const backToInput = await page
        .waitForFunction(() => !document.getElementById('input-state').hidden, { timeout: 5000 })
        .then(() => true)
        .catch(() => false);
      if (!backToInput) failures.push('Keyboard: Start over did not return to the input state');
      const afterReset = await page.evaluate(() => window.__focusInfo());
      notes.push(`focus after start over: ${afterReset.tag}${afterReset.name ? ' "' + afterReset.name + '"' : ''}`);
      if (afterReset.tag === 'BODY') {
        failures.push('Keyboard: focus is lost to <body> after Start over');
      }

    }

    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}

console.log('');
for (const note of notes) console.log(`note ${note}`);

if (failures.length) {
  console.log('');
  for (const failure of failures) console.log(`FAIL ${failure}`);
  console.log(`\n${failures.length} accessibility problem(s)`);
  process.exit(1);
}

console.log('\naccessibility checks passed');
